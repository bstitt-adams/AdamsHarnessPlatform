/**
 * firebase/firestore-compatible client shim.
 *
 * When NEXT_PUBLIC_DATA_BACKEND === "postgres", all document ops route
 * through /api/data/* (Postgres JSONB). Otherwise every call delegates to
 * the real Firebase SDK — so during the dual-run window both backends work
 * through identical call sites. All exports declare the real firebase
 * types; Postgres internals are cast `as unknown as fs.*` so call sites
 * typecheck identically under either backend.
 *
 * localStorage override for testing: adams_data_backend = "postgres"|"firestore"
 */
import * as fs from "firebase/firestore";
import { auth } from "@/lib/firebase";
import {
  Timestamp as PgTimestamp, SERVER_TIMESTAMP,
  increment as pgIncrement, arrayUnion as pgArrayUnion, arrayRemove as pgArrayRemove,
  deleteField as pgDeleteField, serverTimestamp as pgServerTimestamp,
  type QuerySpec, type WhereOp, type DocData,
} from "./types";
import { encodeValue, decodeValue } from "./serialize";
import { getEntraIdToken } from "@/lib/auth/entra-session";
import { hasSessionFlag, redirectToSignIn } from "@/lib/auth/session-guard";

export interface PgDb { __pgDb: true }
export const PG_DB: PgDb = { __pgDb: true };

function usePg(): boolean {
  if (typeof window !== "undefined") {
    const ov = window.localStorage.getItem("adams_data_backend");
    if (ov === "postgres" || ov === "firestore") return ov === "postgres";
  }
  return process.env.NEXT_PUBLIC_DATA_BACKEND === "postgres";
}
const isPgRef = (r: unknown): r is PgRef =>
  !!r && typeof r === "object" && (r as PgRef).__pg === true;
const isPgDb = (d: unknown): d is PgDb =>
  !!d && typeof d === "object" && (d as PgDb).__pgDb === true;
const isPgConstraint = (c: unknown): c is Record<string, unknown> =>
  !!c && typeof c === "object" && (
    (c as Record<string, unknown>).__pgWhere === true ||
    (c as Record<string, unknown>).__pgOrderBy === true ||
    (c as Record<string, unknown>).__pgLimit === true ||
    (c as Record<string, unknown>).__pgStartAfter === true);

// ---------- refs --------------------------------------------------------------

interface PgRef {
  __pg: true;
  type: string; // "collection" | "doc" | "query" — kept as string so narrowing vs fs refs doesn't collapse to never
  path: string;
  spec?: Omit<QuerySpec, "collection">;
}
const docId = (path: string) => path.split("/").pop() ?? "";

function mkRef(path: string): PgRef {
  const segs = path.split("/").filter(Boolean).length;
  return { __pg: true, type: segs % 2 === 0 ? "doc" : "collection", path };
}
function toRef(first: unknown, rest: string[]): PgRef {
  if (isPgRef(first)) {
    const base = first.path;
    return mkRef(rest.length ? `${base}/${rest.join("/")}` : base);
  }
  return mkRef(rest.join("/"));
}

export function collection(first: unknown, ...rest: string[]): fs.CollectionReference {
  if (usePg() || isPgRef(first)) {
    const r = toRef(first, rest);
    if (r.type !== "collection") throw new Error("collection() requires an odd number of path segments");
    return r as unknown as fs.CollectionReference;
  }
  return fs.collection(first as fs.Firestore, rest[0], ...rest.slice(1));
}

const ID_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const newDocId = () =>
  Array.from({ length: 20 }, () => ID_CHARS[Math.floor(Math.random() * ID_CHARS.length)]).join("");

export function doc(first: unknown, ...rest: string[]): fs.DocumentReference {
  if (usePg() || isPgRef(first)) {
    // doc(collectionRef) with no id → auto-generate one (Firestore idiom)
    if (isPgRef(first) && first.type === "collection" && rest.length === 0)
      return toRef(first, [newDocId()]) as unknown as fs.DocumentReference;
    const r = toRef(first, rest);
    if (r.type !== "doc") throw new Error("doc() requires an even number of path segments");
    return r as unknown as fs.DocumentReference;
  }
  return fs.doc(first as fs.Firestore, ...rest as [string, ...string[]]);
}

// ---------- constraints ---------------------------------------------------------

export function where(field: string, op: string, value: unknown): fs.QueryConstraint {
  if (usePg()) return { __pgWhere: true, field, op, value: encodeValue(value) } as unknown as fs.QueryConstraint;
  return fs.where(field, op as fs.WhereFilterOp, value);
}
export function orderBy(field: string, dir: "asc" | "desc" = "asc"): fs.QueryConstraint {
  if (usePg()) return { __pgOrderBy: true, field, dir } as unknown as fs.QueryConstraint;
  return fs.orderBy(field, dir);
}
export function limit(n: number): fs.QueryConstraint {
  if (usePg()) return { __pgLimit: true, n } as unknown as fs.QueryConstraint;
  return fs.limit(n);
}
export function limitToLast(n: number): fs.QueryConstraint {
  if (usePg()) return { __pgLimitToLast: true, n } as unknown as fs.QueryConstraint;
  return fs.limitToLast(n);
}
export function startAfter(...values: unknown[]): fs.QueryConstraint {
  if (usePg()) return { __pgStartAfter: true, values: values.map(encodeValue) } as unknown as fs.QueryConstraint;
  return fs.startAfter(...(values as never[]));
}

export function query(ref: unknown, ...constraints: fs.QueryConstraint[]): fs.Query {
  if (isPgRef(ref) || usePg() || constraints.some(isPgConstraint)) {
    const spec: Omit<QuerySpec, "collection"> = { ...(isPgRef(ref) ? ref.spec : undefined), wheres: [], orderBys: [] };
    for (const c of constraints as unknown as Record<string, unknown>[]) {
      if (!c || typeof c !== "object") continue;
      if (c.__pgWhere) spec.wheres.push({ field: c.field as string, op: c.op as WhereOp, value: c.value });
      else if (c.__pgOrderBy) spec.orderBys.push({ field: c.field as string, dir: c.dir as "asc" | "desc" });
      else if (c.__pgLimit) spec.limitCount = c.n as number;
      else if (c.__pgStartAfter) spec.startAfterValues = c.values as unknown[];
    }
    const base = isPgRef(ref) ? ref.path : (ref as { path?: string }).path ?? "";
    return { __pg: true, type: "query", path: base, spec } as unknown as fs.Query;
  }
  return fs.query(ref as fs.CollectionReference, ...constraints);
}

// ---------- http ------------------------------------------------------------------

async function authHeaders(): Promise<HeadersInit> {
  // Wait for Firebase to restore a persisted session before reading currentUser
  // — without this, direct loads race and send unauthenticated requests.
  await auth?.authStateReady();
  let token: string | undefined;
  try {
    token = await auth?.currentUser?.getIdToken?.();
  } catch {
    token = undefined;
  }
  if (!token) {
    // Entra session (MSAL) — used when Firebase auth is absent/disabled
    token = (await getEntraIdToken()) ?? undefined;
  }
  if (!token && hasSessionFlag()) {
    // The UI thinks a session exists but no token is retrievable — surface it
    // once instead of issuing a stream of unauthenticated 403/401s.
    redirectToSignIn();
    throw new Error("Your session has expired — please sign in again.");
  }
  const h: Record<string, string> = { "Content-Type": "application/json" };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}
async function apiGet(path: string) {
  const r = await fetch(`/api/data/${path}`, { headers: await authHeaders() });
  // A missing doc is a valid result, not an error — callers rely on
  // snap.exists() === false (Firestore getDoc semantics).
  if (r.status === 404) return { __missing: true };
  if (!r.ok) throw new Error(`data GET ${path}: ${r.status} ${await r.text()}`);
  return r.json();
}
async function apiSend(path: string, method: string, body: unknown) {
  const r = await fetch(`/api/data/${path}`, { method, headers: await authHeaders(), body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`data ${method} ${path}: ${r.status} ${await r.text()}`);
  return r.status === 204 ? undefined : r.json();
}

// ---------- snapshots ---------------------------------------------------------------

class DocSnap {
  constructor(
    public readonly id: string,
    private readonly _data: DocData | undefined,
    private readonly _ref: PgRef,
  ) {}
  exists(): boolean { return this._data !== undefined; }
  data() { return this._data; }
  get(field: string) { return this._data?.[field]; }
  get ref() { return this._ref; }
}
class QuerySnap {
  constructor(private readonly _docs: DocSnap[]) {}
  get docs() { return this._docs; }
  get empty() { return this._docs.length === 0; }
  get size() { return this._docs.length; }
  forEach(fn: (d: DocSnap) => void) { this._docs.forEach(fn); }
  get metadata() { return { hasPendingWrites: false, fromCache: false }; }
}

const reviveDoc = (d: DocData | undefined) => (d === undefined ? undefined : (decodeValue(d) as DocData));

// ---------- reads -------------------------------------------------------------------

export async function getDoc(ref: fs.DocumentReference): Promise<fs.DocumentSnapshot> {
  if (isPgRef(ref)) {
    const j = await apiGet(ref.path);
    const data = (j as { __missing?: boolean }).__missing ? undefined : reviveDoc(j.data);
    return new DocSnap(docId(ref.path), data, ref) as unknown as fs.DocumentSnapshot;
  }
  return fs.getDoc(ref);
}

export async function getDocs(q: fs.Query): Promise<fs.QuerySnapshot> {
  if (isPgRef(q)) {
    const spec: QuerySpec = { collection: q.path, ...(q.spec ?? { wheres: [], orderBys: [] }) };
    const j = await apiSend("query", "POST", { spec });
    return new QuerySnap(
      (j.docs as { id: string; data: DocData }[]).map(
        (d) => new DocSnap(d.id, reviveDoc(d.data), { __pg: true, type: "doc", path: `${q.path}/${d.id}` }),
      ),
    ) as unknown as fs.QuerySnapshot;
  }
  return fs.getDocs(q);
}

export function onSnapshot(
  ref: fs.Query,
  onNext: (s: fs.QuerySnapshot) => void,
  onError?: (e: Error) => void,
): fs.Unsubscribe;
export function onSnapshot(
  ref: fs.DocumentReference,
  onNext: (s: fs.DocumentSnapshot) => void,
  onError?: (e: Error) => void,
): fs.Unsubscribe;
export function onSnapshot(
  ref: fs.DocumentReference | fs.Query,
  onNext: (s: never) => void,
  onError?: (e: Error) => void,
): () => void {
  if (isPgRef(ref)) {
    let stopped = false;
    const tick = async () => {
      try {
        if ((ref as PgRef).type === "doc") onNext((await getDoc(ref as unknown as fs.DocumentReference)) as never);
        else onNext((await getDocs(ref as unknown as fs.Query)) as never);
      } catch (e) {
        onError?.(e as Error);
      }
    };
    void tick();
    const timer = setInterval(() => { if (!stopped) void tick(); }, 8000);
    return () => { stopped = true; clearInterval(timer); };
  }
  return fs.onSnapshot(ref as fs.Query, onNext as never, onError);
}

// ---------- writes ------------------------------------------------------------------

export async function setDoc(ref: fs.DocumentReference, data: unknown, opts?: fs.SetOptions): Promise<void> {
  if (isPgRef(ref)) return apiSend(ref.path, "PUT", { data: encodeValue(data), merge: (opts as { merge?: boolean })?.merge ?? false });
  return fs.setDoc(ref, data as fs.DocumentData, opts ?? {});
}
export async function addDoc(ref: fs.CollectionReference, data: unknown): Promise<fs.DocumentReference> {
  if (isPgRef(ref)) {
    const j = (await apiSend(ref.path, "POST", { data: encodeValue(data) })) as { id: string };
    return { __pg: true, type: "doc", path: `${ref.path}/${j.id}` } as unknown as fs.DocumentReference;
  }
  return fs.addDoc(ref, data as fs.DocumentData);
}
export async function updateDoc(ref: fs.DocumentReference, data: unknown): Promise<void> {
  if (isPgRef(ref)) return apiSend(ref.path, "PATCH", { data: encodeValue(data) });
  return fs.updateDoc(ref, data as fs.DocumentData);
}
export async function deleteDoc(ref: fs.DocumentReference): Promise<void> {
  if (isPgRef(ref)) return apiSend(ref.path, "DELETE", {});
  return fs.deleteDoc(ref);
}

export function writeBatch(_db: fs.Firestore): fs.WriteBatch {
  const pg = usePg() || isPgDb(_db);
  if (!pg) return fs.writeBatch(_db);
  const ops: { op: string; path: string; data?: unknown; merge?: boolean }[] = [];
  return {
    set(ref: PgRef, data: unknown, opts?: { merge?: boolean }) {
      ops.push({ op: "set", path: ref.path, data: encodeValue(data), merge: opts?.merge });
    },
    update(ref: PgRef, data: unknown) {
      ops.push({ op: "update", path: ref.path, data: encodeValue(data) });
    },
    delete(ref: PgRef) { ops.push({ op: "delete", path: ref.path }); },
    async commit() { return apiSend("batch", "POST", { ops }); },
  } as unknown as fs.WriteBatch;
}

export function runTransaction<T>(_db: fs.Firestore, fn: (tx: fs.Transaction) => Promise<T>): Promise<T> {
  if (usePg() || isPgDb(_db)) {
    throw new Error("Client-side runTransaction is not supported on the Postgres backend — use an API route");
  }
  return fs.runTransaction(_db, fn);
}

// ---------- field values + types ------------------------------------------------------

export const Timestamp: typeof fs.Timestamp = new Proxy(PgTimestamp, {
  get(_t, prop) {
    if (!usePg() && prop in fs.Timestamp) return (fs.Timestamp as unknown as Record<string | symbol, unknown>)[prop];
    return (PgTimestamp as unknown as Record<string | symbol, unknown>)[prop];
  },
  construct(_t, args) {
    if (!usePg()) return new fs.Timestamp(args[0], args[1]);
    return new PgTimestamp(args[0], args[1]);
  },
}) as unknown as typeof fs.Timestamp;

export function serverTimestamp(): fs.FieldValue { return (usePg() ? pgServerTimestamp() : fs.serverTimestamp()) as fs.FieldValue; }
export function increment(n: number): fs.FieldValue { return (usePg() ? pgIncrement(n) : fs.increment(n)) as fs.FieldValue; }
export function arrayUnion(...v: unknown[]): fs.FieldValue { return (usePg() ? pgArrayUnion(...v) : fs.arrayUnion(...v)) as fs.FieldValue; }
export function arrayRemove(...v: unknown[]): fs.FieldValue { return (usePg() ? pgArrayRemove(...v) : fs.arrayRemove(...v)) as fs.FieldValue; }
export function deleteField(): fs.FieldValue { return (usePg() ? pgDeleteField() : fs.deleteField()) as fs.FieldValue; }

export async function getCountFromServer(q: fs.Query): Promise<fs.AggregateQuerySnapshot<{ count: fs.AggregateField<number> }>> {
  if (isPgRef(q)) {
    const snaps = (await apiSend("query", "POST", { spec: { collection: q.path, ...(q.spec ?? { wheres: [], orderBys: [] }) } })) as { docs: unknown[] };
    return { data: () => ({ count: snaps.docs.length }) } as never;
  }
  return fs.getCountFromServer(q) as never;
}

// ---------- lifecycle -----------------------------------------------------------------

export function getFirestore(): fs.Firestore {
  return usePg() ? (PG_DB as unknown as fs.Firestore) : fs.getFirestore();
}
export function enableNetwork(d: fs.Firestore) { return isPgRef(d) || isPgDb(d) ? Promise.resolve() : fs.enableNetwork(d); }
export function disableNetwork(d: fs.Firestore) { return isPgRef(d) || isPgDb(d) ? Promise.resolve() : fs.disableNetwork(d); }
export function terminate(d: fs.Firestore) { return isPgRef(d) || isPgDb(d) ? Promise.resolve() : fs.terminate(d); }
export function clearIndexedDbPersistence(d: fs.Firestore) { return isPgRef(d) || isPgDb(d) ? Promise.resolve() : fs.clearIndexedDbPersistence(d); }

export { SERVER_TIMESTAMP };

// ---------- type aliases (same names as firebase/firestore) ------------------------------

export type DocumentData = fs.DocumentData;
export type DocumentReference<T = fs.DocumentData> = fs.DocumentReference<T>;
export type CollectionReference<T = fs.DocumentData> = fs.CollectionReference<T>;
export type Query<T = fs.DocumentData> = fs.Query<T>;
export type QueryConstraint = fs.QueryConstraint;
export type DocumentSnapshot<T = fs.DocumentData> = fs.DocumentSnapshot<T>;
export type QuerySnapshot<T = fs.DocumentData> = fs.QuerySnapshot<T>;
export type QueryDocumentSnapshot<T = fs.DocumentData> = fs.QueryDocumentSnapshot<T>;
export type Transaction = fs.Transaction;
export type WriteBatch = fs.WriteBatch;
export type FieldValue = fs.FieldValue;
export type SetOptions = fs.SetOptions;
export type Unsubscribe = fs.Unsubscribe;
export type SnapshotListenOptions = fs.SnapshotListenOptions;
export type Firestore = fs.Firestore;
export type WhereFilterOp = fs.WhereFilterOp;
export type Timestamp = fs.Timestamp;
