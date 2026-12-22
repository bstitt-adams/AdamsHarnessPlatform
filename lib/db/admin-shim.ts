/**
 * firebase-admin-compatible facade over the Postgres document store.
 * Drop-in for `adminDb` usage: .collection().doc().get()/.set()/.update()/
 * .delete(), .where()/.orderBy()/.limit(), batch(), runTransaction().
 * FieldValue/Timestamp/Filter/FieldPath/getFirestore mirror the admin SDK —
 * when DATA_BACKEND=firestore they delegate to the real SDK, so files can
 * point at this module in both modes.
 */
import { pgStore, applyUpdate, deepMerge } from "./server";
import {
  Timestamp as PgTimestamp, serverTimestamp as pgServerTimestamp,
  increment as pgIncrement, arrayUnion as pgArrayUnion, arrayRemove as pgArrayRemove,
  deleteField as pgDeleteField,
  type DocData, type QuerySpec, type WhereClause, type WhereOp, type Transaction as StoreTransaction,
} from "./types";
import { dataBackend } from "./backend";

const isPg = () => dataBackend() === "postgres";

// Lazy real-SDK access — only touched in firestore mode
// eslint-disable-next-line @typescript-eslint/no-require-imports
const real = () => require("firebase-admin/firestore") as typeof import("firebase-admin/firestore");

// ----- Filter / FieldPath ----------------------------------------------------

export interface PgFilter { __pgFilter: true; wheres: WhereClause[]; or?: WhereClause[][] }

export const Filter = {
  where(field: string, op: string, value: unknown) {
    if (!isPg()) return real().Filter.where(field, op as never, value) as never;
    return { __pgFilter: true, wheres: [{ field, op: op as WhereOp, value }] } as never;
  },
  or(...filters: PgFilter[]) {
    if (!isPg()) return real().Filter.or(...(filters as never[])) as never;
    return { __pgFilter: true, wheres: [], or: filters.map((f) => f.wheres) } as never;
  },
  and(...filters: PgFilter[]) {
    if (!isPg()) return real().Filter.and(...(filters as never[])) as never;
    return { __pgFilter: true, wheres: filters.flatMap((f) => f.wheres) } as never;
  },
} as unknown as typeof import("firebase-admin/firestore").Filter;

export const FieldPath = {
  documentId: () => (isPg() ? "__documentId__" : real().FieldPath.documentId()),
} as unknown as typeof import("firebase-admin/firestore").FieldPath;

// ----- FieldValue / Timestamp --------------------------------------------------

export const FieldValue = {
  serverTimestamp: () => (isPg() ? pgServerTimestamp() : real().FieldValue.serverTimestamp()),
  increment: (n: number) => (isPg() ? pgIncrement(n) : real().FieldValue.increment(n)),
  arrayUnion: (...v: unknown[]) => (isPg() ? pgArrayUnion(...v) : real().FieldValue.arrayUnion(...v)),
  arrayRemove: (...v: unknown[]) => (isPg() ? pgArrayRemove(...v) : real().FieldValue.arrayRemove(...v)),
  delete: () => (isPg() ? pgDeleteField() : real().FieldValue.delete()),
} as unknown as typeof import("firebase-admin/firestore").FieldValue;

/** Timestamp — real admin Timestamp in firestore mode, PgTimestamp in pg mode. */
export const Timestamp = new Proxy(PgTimestamp, {
  get(_t, prop) {
    if (!isPg()) {
      const Rt = real().Timestamp as unknown as Record<string | symbol, unknown>;
      if (prop in Rt) return Rt[prop];
    }
    return (PgTimestamp as unknown as Record<string | symbol, unknown>)[prop];
  },
  construct(_t, args) {
    if (!isPg()) return new (real().Timestamp)(args[0], args[1]);
    return new PgTimestamp(args[0], args[1]);
  },
}) as unknown as typeof import("firebase-admin/firestore").Timestamp;
export type Timestamp = import("firebase-admin/firestore").Timestamp;

// ----- snapshots -----------------------------------------------------------------

class DocSnapshot {
  constructor(
    public readonly id: string,
    private readonly _data: DocData | undefined,
    public readonly ref?: DocRef,
  ) {}
  get exists() { return this._data !== undefined; }
  data() { return this._data; }
  get(field: string) { return this._data?.[field]; }
}
class PgQuerySnap {
  constructor(private readonly _docs: DocSnapshot[]) {}
  get docs() { return this._docs; }
  get empty() { return this._docs.length === 0; }
  get size() { return this._docs.length; }
  forEach(fn: (d: DocSnapshot) => void) { this._docs.forEach(fn); }
}

// ----- refs ------------------------------------------------------------------------

class DocRef {
  constructor(public readonly collectionPath: string, public readonly id: string) {}
  get path() { return `${this.collectionPath}/${this.id}`; }
  collection(name: string) { return new CollectionRef(`${this.collectionPath}/${this.id}/${name}`); }
  async get() {
    const s = await pgStore.getDoc(this.collectionPath, this.id);
    return new DocSnapshot(s.id, s.exists ? s.data() : undefined, this);
  }
  async set(data: DocData, opts?: { merge?: boolean }) {
    return pgStore.setDoc(this.collectionPath, this.id, data, opts?.merge ?? false);
  }
  async create(data: DocData) {
    const existing = await pgStore.getDoc(this.collectionPath, this.id);
    if (existing.exists) throw new Error(`Document already exists: ${this.collectionPath}/${this.id}`);
    return pgStore.setDoc(this.collectionPath, this.id, data);
  }
  async update(data: DocData) { return pgStore.updateDoc(this.collectionPath, this.id, data); }
  async delete() { return pgStore.deleteDoc(this.collectionPath, this.id); }
}

type Spec = Omit<QuerySpec, "collection"> & { ors?: WhereClause[][]; selectFields?: string[] };

class PgQuery {
  constructor(public readonly collectionPath: string, public readonly spec: Spec) {}
  where(fieldOrFilter: string | PgFilter, op?: WhereOp | string, value?: unknown): PgQuery {
    if (typeof fieldOrFilter === "object" && fieldOrFilter.__pgFilter) {
      return new PgQuery(this.collectionPath, {
        ...this.spec,
        wheres: [...this.spec.wheres, ...fieldOrFilter.wheres],
        ors: [...(this.spec.ors ?? []), ...(fieldOrFilter.or ?? [])],
      });
    }
    return new PgQuery(this.collectionPath, {
      ...this.spec,
      wheres: [...this.spec.wheres, { field: fieldOrFilter as string, op: op as WhereOp, value }],
    });
  }
  orderBy(field: string | { toString(): string }, dir: "asc" | "desc" = "asc"): PgQuery {
    const f = field === (FieldPath.documentId() as unknown) || String(field) === "__documentId__" || String(field).includes("documentId")
      ? "__name__"
      : String(field);
    return new PgQuery(this.collectionPath, { ...this.spec, orderBys: [...this.spec.orderBys, { field: f, dir }] });
  }
  limit(n: number): PgQuery { return new PgQuery(this.collectionPath, { ...this.spec, limitCount: n }); }
  select(...fields: string[]): PgQuery { return new PgQuery(this.collectionPath, { ...this.spec, selectFields: fields }); }
  offset(_n: number): PgQuery { return this; } // rare — ignore for now
  startAfter(...values: unknown[]): PgQuery {
    return new PgQuery(this.collectionPath, { ...this.spec, startAfterValues: values });
  }
  async get() {
    const snaps = await pgStore.getDocs({ collection: this.collectionPath, ...this.spec });
    const fields = this.spec.selectFields;
    return new PgQuerySnap(snaps.map((s) => {
      const d = s.data();
      const projected = fields && d
        ? Object.fromEntries(fields.filter((f) => f in d).map((f) => [f, d[f]]))
        : d;
      return new DocSnapshot(s.id, projected, new DocRef(this.collectionPath, s.id));
    }));
  }
  /** Mirrors Firestore's query.count().get() -> snapshot.data().count */
  count() {
    const spec = { collection: this.collectionPath, ...this.spec };
    return {
      get: async () => {
        const n = await pgStore.countDocs(spec);
        return { data: () => ({ count: n }) };
      },
    };
  }
}

class CollectionRef extends PgQuery {
  constructor(public readonly collectionPath: string) {
    super(collectionPath, { wheres: [], orderBys: [] });
  }
  get id() { return this.collectionPath; }
  doc(id?: string) { return new DocRef(this.collectionPath, id ?? pgStore.newDocId()); }
  async add(data: DocData) {
    const id = await pgStore.addDoc(this.collectionPath, data);
    return new DocRef(this.collectionPath, id);
  }
}

// ----- batch + transaction -----------------------------------------------------------

class PgWriteBatch {
  private ops: (() => Promise<void>)[] = [];
  set(ref: DocRef, data: DocData, opts?: { merge?: boolean }) {
    this.ops.push(() => pgStore.setDoc(ref.collectionPath, ref.id, data, opts?.merge ?? false));
  }
  update(ref: DocRef, data: DocData) {
    this.ops.push(() => pgStore.updateDoc(ref.collectionPath, ref.id, data));
  }
  delete(ref: DocRef) { this.ops.push(() => pgStore.deleteDoc(ref.collectionPath, ref.id)); }
  create(ref: DocRef, data: DocData) {
    this.ops.push(() => ref.create(data).then(() => undefined));
  }
  async commit() { for (const op of this.ops) await op(); }
}

class TxAdapter {
  constructor(private readonly tx: StoreTransaction) {}
  async get(refOrQuery: DocRef | PgQuery) {
    if (refOrQuery instanceof DocRef) {
      const s = await this.tx.getDoc(refOrQuery.collectionPath, refOrQuery.id);
      return new DocSnapshot(s.id, s.exists ? s.data() : undefined, refOrQuery);
    }
    const snaps = await this.tx.getDocs({ collection: refOrQuery.collectionPath, ...refOrQuery.spec });
    return new PgQuerySnap(snaps.map((s) => new DocSnapshot(s.id, s.data(), new DocRef(refOrQuery.collectionPath, s.id))));
  }
  set(ref: DocRef, data: DocData, opts?: { merge?: boolean }) {
    this.tx.set(ref.collectionPath, ref.id, data, opts?.merge ?? false);
  }
  update(ref: DocRef, data: DocData) { this.tx.update(ref.collectionPath, ref.id, data); }
  delete(ref: DocRef) { this.tx.delete(ref.collectionPath, ref.id); }
  create(ref: DocRef, data: DocData) { this.tx.set(ref.collectionPath, ref.id, data); }
}

// ----- adminDb ------------------------------------------------------------------------

export interface AdminDbLike {
  collection(name: string): CollectionRef;
  doc(path: string): DocRef;
  getAll(...refs: DocRef[]): Promise<DocSnapshot[]>;
  batch(): PgWriteBatch;
  runTransaction<T>(fn: (tx: TxAdapter) => Promise<T>): Promise<T>;
  listCollections?(): Promise<CollectionRef[]>;
}

export const pgAdminDb: AdminDbLike = {
  collection(name: string) { return new CollectionRef(name); },
  doc(path: string) {
    const idx = path.lastIndexOf("/");
    return new DocRef(path.slice(0, idx), path.slice(idx + 1));
  },
  getAll(...refs: DocRef[]) {
    // Firestore getAll(...refs) → one DocumentSnapshot per ref (exists=false
    // for missing docs). Parallel single-doc reads keep the shim honest.
    return Promise.all(refs.map((r) => r.get()));
  },
  batch() { return new PgWriteBatch(); },
  runTransaction<T>(fn: (tx: TxAdapter) => Promise<T>) {
    return pgStore.runTransaction((tx) => fn(new TxAdapter(tx)));
  },
};

// `import { getFirestore } from "firebase-admin/firestore"` shim
export const getFirestore = (): Firestore => (isPg() ? (pgAdminDb as unknown as Firestore) : real().getFirestore());
export type Firestore = import("firebase-admin/firestore").Firestore;
export type FieldValue = import("firebase-admin/firestore").FieldValue;
export type Transaction = import("firebase-admin/firestore").Transaction;
export type WriteBatch = import("firebase-admin/firestore").WriteBatch;
export type DocumentSnapshot<T = import("firebase-admin/firestore").DocumentData> = import("firebase-admin/firestore").DocumentSnapshot<T>;
export type QuerySnapshot<T = import("firebase-admin/firestore").DocumentData> = import("firebase-admin/firestore").QuerySnapshot<T>;
export type QueryDocumentSnapshot<T = import("firebase-admin/firestore").DocumentData> = import("firebase-admin/firestore").QueryDocumentSnapshot<T>;
export type DocumentReference<T = import("firebase-admin/firestore").DocumentData> = import("firebase-admin/firestore").DocumentReference<T>;
export type CollectionReference<T = import("firebase-admin/firestore").DocumentData> = import("firebase-admin/firestore").CollectionReference<T>;
export type Query<T = import("firebase-admin/firestore").DocumentData> = import("firebase-admin/firestore").Query<T>;
export type DocumentData = import("firebase-admin/firestore").DocumentData;
