/**
 * Postgres JSONB implementation of the document store (server-side only).
 * One `documents(collection, id, data jsonb)` table emulates Firestore.
 */
import { Pool, type PoolClient } from "pg";
import {
  Timestamp, SERVER_TIMESTAMP,
  type DocData, type DocSnapshot, type DocumentStore, type QuerySpec,
  type Transaction, type WhereClause,
} from "./types";
import { encodeDoc, decodeDoc, encodeValue } from "./serialize";

let pool: Pool | null = null;
function getPool(): Pool {
  if (!pool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL not configured");
    pool = new Pool({ connectionString: url, ssl: { rejectUnauthorized: false }, max: 10 });
  }
  return pool;
}

const ID_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
export const newDocId = () =>
  Array.from({ length: 20 }, () => ID_CHARS[Math.floor(Math.random() * ID_CHARS.length)]).join("");

function fieldPath(field: string): string {
  if (field === "__name__" || field === "__documentId__") return "id";
  const segs = field.split(".");
  return segs.reduce((acc, s) => `${acc}->'${s.replace(/'/g, "''")}'`, "data");
}
const fieldExists = (field: string) =>
  field.split(".").reduce((acc, s) => `${acc} ? '${s.replace(/'/g, "''")}'`, "data");

/** {a.b: v} -> {"a":{"b":v}} — top-level containment on `data`, which the
 *  documents_data_gin index can serve (the ->'path' expressions cannot). */
function containmentObj(field: string, value: unknown): unknown {
  const segs = field.split(".");
  let obj: unknown = value;
  for (let i = segs.length - 1; i >= 0; i--) obj = { [segs[i]]: obj };
  return obj;
}
function containSql(field: string, value: unknown, params: unknown[]): string {
  params.push(JSON.stringify(containmentObj(field, value)));
  return `data @> $${params.length}::jsonb`;
}

function whereSql(w: WhereClause, params: unknown[]): string {
  const fp = fieldPath(w.field);
  if (w.field === "__name__" || w.field === "__documentId__") {
    switch (w.op) {
      case "==": params.push(w.value); return `id = $${params.length}`;
      case "in": params.push(w.value); return `id = ANY($${params.length}::text[])`;
      default: throw new Error(`documentId() ${w.op} not supported`);
    }
  }
  const v = JSON.stringify(encodeValue(w.value));
  switch (w.op) {
    // Containment is a superset filter (index-servable via documents_data_gin);
    // the exact = keeps semantics identical for object-valued fields.
    case "==": {
      const hint = containSql(w.field, encodeValue(w.value), params);
      params.push(v);
      return `(${hint} AND ${fp} = $${params.length}::jsonb)`;
    }
    case "!=": params.push(v); return `${fp} <> $${params.length}::jsonb`;
    case "<": params.push(v); return `${fp} < $${params.length}::jsonb`;
    case "<=": params.push(v); return `${fp} <= $${params.length}::jsonb`;
    case ">": params.push(v); return `${fp} > $${params.length}::jsonb`;
    case ">=": params.push(v); return `${fp} >= $${params.length}::jsonb`;
    case "array-contains": return containSql(w.field, [encodeValue(w.value)], params);
    case "in": {
      const vals = w.value as unknown[];
      if (!vals.length) return "FALSE";
      const ors = vals.map((item) => containSql(w.field, encodeValue(item), params));
      params.push(JSON.stringify(vals.map(encodeValue)));
      return `((${ors.join(" OR ")}) AND ${fp} IN (SELECT value FROM jsonb_array_elements($${params.length}::jsonb)))`;
    }
    case "not-in": params.push(JSON.stringify((w.value as unknown[]).map(encodeValue)));
      return `(${fieldExists(w.field)} AND ${fp} NOT IN (SELECT value FROM jsonb_array_elements($${params.length}::jsonb)))`;
    case "array-contains-any": {
      const vals = w.value as unknown[];
      if (!vals.length) return "FALSE";
      return `(${vals.map((item) => containSql(w.field, [encodeValue(item)], params)).join(" OR ")})`;
    }
    default: throw new Error(`where op ${w.op} not supported`);
  }
}

/** ors: groups are OR'd; each group's clauses are ANDed (matches Filter.or
 *  whose arguments may themselves be Filter.and clauses). */
function orsSql(q: QuerySpec, params: unknown[]): string[] {
  const groups = (q.ors ?? []).filter((g) => g.length);
  if (!groups.length) return [];
  return [`(${groups.map((g) => `(${g.map((w) => whereSql(w, params)).join(" AND ")})`).join(" OR ")})`];
}

export function countSql(q: QuerySpec): { sql: string; params: unknown[] } {
  const params: unknown[] = [q.collection];
  const where = [...q.wheres.map((w) => whereSql(w, params)), ...orsSql(q, params)];
  let sql = `SELECT COUNT(*)::int AS count FROM documents WHERE collection = $1`;
  if (where.length) sql += ` AND ${where.join(" AND ")}`;
  return { sql, params };
}

export function queryToSql(q: QuerySpec): { sql: string; params: unknown[] } {
  const params: unknown[] = [q.collection];
  const where = [...q.wheres.map((w) => whereSql(w, params)), ...orsSql(q, params)];
  const order = q.orderBys.length
    ? q.orderBys.map((o) => `${fieldPath(o.field)} ${o.dir === "desc" ? "DESC" : "ASC"}`).join(", ") + ", id"
    : "id";
  // keyset pagination across orderBy fields
  if (q.startAfterValues?.length) {
    const conds = q.orderBys.map((o, i) => {
      const ors: string[] = [];
      for (let j = 0; j <= i; j++) {
        const op = j === i ? (o.dir === "desc" ? "<" : ">") : "=";
        params.push(JSON.stringify(encodeValue(q.startAfterValues![j])));
        ors.push(`${fieldPath(q.orderBys[j].field)} ${op} $${params.length}::jsonb`);
      }
      return `(${ors.join(" AND ")})`;
    });
    if (conds.length) where.push(`(${conds.join(" OR ")})`);
  }
  let sql = `SELECT id, data FROM documents WHERE collection = $1`;
  if (where.length) sql += ` AND ${where.join(" AND ")}`;
  sql += ` ORDER BY ${order}`;
  if (q.limitCount) { params.push(q.limitCount); sql += ` LIMIT $${params.length}`; }
  return { sql, params };
}

const snap = (id: string, data?: DocData): DocSnapshot => ({
  id,
  exists: data !== undefined,
  data: () => (data !== undefined ? decodeDoc(data) : undefined),
});

// --- sentinel application -------------------------------------------------

function setAtPath(obj: DocData, path: string, value: unknown) {
  const segs = path.split(".");
  let cur: Record<string, unknown> = obj;
  for (let i = 0; i < segs.length - 1; i++) {
    const k = segs[i];
    if (typeof cur[k] !== "object" || cur[k] === null || Array.isArray(cur[k])) cur[k] = {};
    cur = cur[k] as Record<string, unknown>;
  }
  cur[segs[segs.length - 1]] = value;
}
function getAtPath(obj: DocData, path: string): unknown {
  return path.split(".").reduce<unknown>((c, s) => (c && typeof c === "object" ? (c as DocData)[s] : undefined), obj);
}
function delAtPath(obj: DocData, path: string) {
  const segs = path.split(".");
  let cur: Record<string, unknown> = obj;
  for (let i = 0; i < segs.length - 1; i++) {
    if (typeof cur[segs[i]] !== "object" || cur[segs[i]] === null) return;
    cur = cur[segs[i]] as Record<string, unknown>;
  }
  delete cur[segs[segs.length - 1]];
}

const DEL = Symbol("fieldDelete");

/** Resolve a (possibly nested) encoded field value against the current stored value. */
function resolveFieldValue(raw: unknown, cur: unknown): unknown {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const v = raw as Record<string, unknown>;
    if (typeof v.__op === "string") {
      switch (v.__op) {
        case "serverTimestamp": return { __ts: Date.now() };
        case "increment": return (typeof cur === "number" ? cur : 0) + (v.by as number);
        case "arrayUnion": {
          const arr = Array.isArray(cur) ? [...cur] : [];
          for (const item of (v.values as unknown[]) ?? [])
            if (!arr.some((x) => JSON.stringify(x) === JSON.stringify(item))) arr.push(item);
          return arr;
        }
        case "arrayRemove":
          return (Array.isArray(cur) ? cur : []).filter(
            (x) => !(v.values as unknown[])?.some((r) => JSON.stringify(x) === JSON.stringify(r)));
        case "delete": return DEL;
      }
      return v;
    }
    if (typeof v.__ts === "number") return v;
    const base = cur && typeof cur === "object" && !Array.isArray(cur) ? (cur as DocData) : {};
    const out: DocData = {};
    for (const [k, val] of Object.entries(v)) {
      const r = resolveFieldValue(val, base[k]);
      if (r !== DEL) out[k] = r;
    }
    return out;
  }
  if (Array.isArray(raw)) return raw.map((x) => resolveFieldValue(x, undefined));
  return raw;
}

/** Resolve all sentinels in an encoded doc for a full set (base = {}). */
export function resolveDoc(enc: DocData, base: DocData = {}): DocData {
  return resolveFieldValue(enc, base) as DocData;
}

/** Apply encoded update payload (with __op markers) onto existing doc data. */
export function applyUpdate(existing: DocData, patch: DocData): DocData {
  const out = JSON.parse(JSON.stringify(existing));
  for (const [key, raw] of Object.entries(patch)) {
    const resolved = resolveFieldValue(raw, getAtPath(out, key));
    if (resolved === DEL) delAtPath(out, key);
    else setAtPath(out, key, resolved);
  }
  return out;
}

/** Deep-merge for setDoc(merge:true). */
export function deepMerge(base: DocData, patch: DocData): DocData {
  const out = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (
      v && typeof v === "object" && !Array.isArray(v) &&
      typeof out[k] === "object" && out[k] !== null && !Array.isArray(out[k]) &&
      !("__op" in (v as object)) && !("__ts" in (v as object))
    ) {
      out[k] = deepMerge(out[k] as DocData, v as DocData);
    } else {
      const resolved = resolveFieldValue(v, out[k]);
      if (resolved === DEL) delete out[k];
      else out[k] = resolved;
    }
  }
  return out;
}

// --- store -----------------------------------------------------------------

function makeTx(client: PoolClient, writes: (() => Promise<unknown>)[]): Transaction {
  return {
    async getDoc(collection, id) {
      const r = await client.query(
        "SELECT data FROM documents WHERE collection=$1 AND id=$2 FOR UPDATE", [collection, id]);
      return snap(id, r.rows[0]?.data as DocData | undefined);
    },
    async getDocs(q) {
      const { sql, params } = queryToSql(q);
      const r = await client.query(sql, params);
      return r.rows.map((row) => snap(row.id as string, row.data as DocData));
    },
    set(collection, id, data, merge) {
      writes.push(async () => {
        const enc = encodeDoc(data);
        if (merge) {
          await client.query(
           
            `UPDATE documents SET data = $3::jsonb, updated_at = now()
             WHERE collection=$1 AND id=$2`,
            [collection, id, JSON.stringify(deepMerge((await readData(client, collection, id)) ?? {}, enc))]);
          await client.query(
            `INSERT INTO documents (collection, id, data) VALUES ($1,$2,$3::jsonb) ON CONFLICT DO NOTHING`,
            [collection, id, JSON.stringify(deepMerge({}, enc))]);
        } else {
          await client.query(
            `INSERT INTO documents (collection, id, data) VALUES ($1,$2,$3::jsonb)
             ON CONFLICT (collection,id) DO UPDATE SET data=$3::jsonb, updated_at=now()`,
            [collection, id, JSON.stringify(resolveDoc(enc))]);
        }
      });
    },
    update(collection, id, data) {
      writes.push(async () => {
        const merged = applyUpdate((await readData(client, collection, id)) ?? {}, encodeDoc(data));
        await client.query(
          `INSERT INTO documents (collection, id, data) VALUES ($1,$2,$3::jsonb)
           ON CONFLICT (collection,id) DO UPDATE SET data=$3::jsonb, updated_at=now()`,
          [collection, id, JSON.stringify(merged)]);
      });
    },
    delete(collection, id) {
      writes.push(() => client.query("DELETE FROM documents WHERE collection=$1 AND id=$2", [collection, id]));
    },
  };
}

async function readData(client: Pool | PoolClient, collection: string, id: string): Promise<DocData | null> {
  const r = await client.query("SELECT data FROM documents WHERE collection=$1 AND id=$2", [collection, id]);
  return (r.rows[0]?.data as DocData) ?? null;
}

export const pgStore: DocumentStore = {
  newDocId,

  async getDoc(collection, id) {
    return snap(id, (await readData(getPool(), collection, id)) ?? undefined);
  },

  async getDocs(q) {
    const { sql, params } = queryToSql(q);
    const r = await getPool().query(sql, params);
    return r.rows.map((row) => snap(row.id as string, row.data as DocData));
  },

  async countDocs(q) {
    const { sql, params } = countSql(q);
    const r = await getPool().query(sql, params);
    return Number(r.rows[0]?.count ?? 0);
  },

  async setDoc(collection, id, data, merge = false) {
    const enc = encodeDoc(data);
    if (merge) {
      const merged = deepMerge((await readData(getPool(), collection, id)) ?? {}, enc);
      await getPool().query(
        `INSERT INTO documents (collection,id,data) VALUES ($1,$2,$3::jsonb)
         ON CONFLICT (collection,id) DO UPDATE SET data=$3::jsonb, updated_at=now()`,
        [collection, id, JSON.stringify(merged)]);
    } else {
      await getPool().query(
        `INSERT INTO documents (collection,id,data) VALUES ($1,$2,$3::jsonb)
         ON CONFLICT (collection,id) DO UPDATE SET data=$3::jsonb, updated_at=now()`,
        [collection, id, JSON.stringify(resolveDoc(enc))]);
    }
  },

  async addDoc(collection, data) {
    const id = newDocId();
    await this.setDoc(collection, id, data);
    return id;
  },

  async updateDoc(collection, id, data) {
    const merged = applyUpdate((await readData(getPool(), collection, id)) ?? {}, encodeDoc(data));
    await getPool().query(
      `INSERT INTO documents (collection,id,data) VALUES ($1,$2,$3::jsonb)
       ON CONFLICT (collection,id) DO UPDATE SET data=$3::jsonb, updated_at=now()`,
      [collection, id, JSON.stringify(merged)]);
  },

  async deleteDoc(collection, id) {
    await getPool().query("DELETE FROM documents WHERE collection=$1 AND id=$2", [collection, id]);
  },

  async runTransaction<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
    const client = await getPool().connect();
    const writes: (() => Promise<unknown>)[] = [];
    try {
      await client.query("BEGIN");
      const result = await fn(makeTx(client, writes));
      for (const w of writes) await w();
      await client.query("COMMIT");
      return result;
    } catch (e) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  },
};

export { Timestamp };
