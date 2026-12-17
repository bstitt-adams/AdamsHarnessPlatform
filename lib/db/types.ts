/**
 * Firestore-compatible document store types.
 *
 * The platform was built on Firestore; this layer preserves its call shape
 * (collection/doc/getDocs/where/onSnapshot/Timestamp/…) so call sites don't
 * change — only the import source. Server code hits Postgres JSONB directly;
 * client code routes through /api/data/*.
 */

export type DocData = Record<string, unknown>;

/** Firestore Timestamp lookalike. Stored as ISO string marker in Postgres. */
export class Timestamp {
  constructor(
    public seconds: number,
    public nanoseconds: number,
  ) {}
  static now(): Timestamp {
    return Timestamp.fromMillis(Date.now());
  }
  static fromDate(d: Date): Timestamp {
    return Timestamp.fromMillis(d.getTime());
  }
  static fromMillis(ms: number): Timestamp {
    return new Timestamp(Math.floor(ms / 1000), (ms % 1000) * 1e6);
  }
  toDate(): Date {
    return new Date(this.seconds * 1000 + this.nanoseconds / 1e6);
  }
  toMillis(): number {
    return this.seconds * 1000 + this.nanoseconds / 1e6;
  }
  isEqual(other: Timestamp): boolean {
    return this.seconds === other.seconds && this.nanoseconds === other.nanoseconds;
  }
  /** Wire form crossing the /api/data boundary — decodeValue revives it. */
  toJSON() {
    return { __ts: this.toMillis() };
  }
  /** Revive a Timestamp from its stored representation. */
  static revive(value: unknown): Timestamp | null {
    if (value instanceof Timestamp) return value;
    if (
      value && typeof value === "object" &&
      typeof (value as { seconds?: unknown }).seconds === "number" &&
      typeof (value as { nanoseconds?: unknown }).nanoseconds === "number"
    ) {
      return new Timestamp(
        (value as { seconds: number }).seconds,
        (value as { nanoseconds: number }).nanoseconds,
      );
    }
    return null;
  }
}

/** Field-value sentinels, resolved at write time by the backend. */
export const SERVER_TIMESTAMP = Symbol.for("adams.db.serverTimestamp");
export interface IncrementField { __op: "increment"; by: number }
export interface ArrayUnionField { __op: "arrayUnion"; values: unknown[] }
export interface ArrayRemoveField { __op: "arrayRemove"; values: unknown[] }
export interface DeleteField { __op: "delete" }

export type FieldValueSentinel =
  | typeof SERVER_TIMESTAMP
  | IncrementField
  | ArrayUnionField
  | ArrayRemoveField
  | DeleteField;

export const serverTimestamp = (): typeof SERVER_TIMESTAMP => SERVER_TIMESTAMP;
export const increment = (n: number): IncrementField => ({ __op: "increment", by: n });
export const arrayUnion = (...values: unknown[]): ArrayUnionField => ({ __op: "arrayUnion", values });
export const arrayRemove = (...values: unknown[]): ArrayRemoveField => ({ __op: "arrayRemove", values });
export const deleteField = (): DeleteField => ({ __op: "delete" });

export type WhereOp =
  | "==" | "!=" | "<" | "<=" | ">" | ">="
  | "array-contains" | "array-contains-any"
  | "in" | "not-in";

export interface WhereClause {
  field: string;
  op: WhereOp;
  value: unknown;
}
export interface OrderByClause { field: string; dir: "asc" | "desc" }
export interface QuerySpec {
  collection: string;
  wheres: WhereClause[];
  orderBys: OrderByClause[];
  limitCount?: number;
  startAfterValues?: unknown[];
  /** OR-groups: each inner array is ANDed, the groups are OR'd (Filter.or). */
  ors?: WhereClause[][];
}

export interface DocSnapshot {
  id: string;
  exists: boolean;
  data(): DocData | undefined;
}

export interface DocumentStore {
  getDoc(collection: string, id: string): Promise<DocSnapshot>;
  getDocs(query: QuerySpec): Promise<DocSnapshot[]>;
  countDocs(query: QuerySpec): Promise<number>;
  setDoc(collection: string, id: string, data: DocData, merge?: boolean): Promise<void>;
  addDoc(collection: string, data: DocData): Promise<string>;
  updateDoc(collection: string, id: string, data: DocData): Promise<void>;
  deleteDoc(collection: string, id: string): Promise<void>;
  newDocId(): string;
  runTransaction<T>(fn: (tx: Transaction) => Promise<T>): Promise<T>;
}

export interface Transaction {
  getDoc(collection: string, id: string): Promise<DocSnapshot>;
  getDocs(query: QuerySpec): Promise<DocSnapshot[]>;
  set(collection: string, id: string, data: DocData, merge?: boolean): void;
  update(collection: string, id: string, data: DocData): void;
  delete(collection: string, id: string): void;
}
