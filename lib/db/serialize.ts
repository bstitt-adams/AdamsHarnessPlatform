/**
 * Wire format for the Postgres document store.
 *
 * - Timestamp  → { "__ts": <epochMillis> }   (single-key object keeps jsonb
 *   ordering correct for comparisons and orderBy)
 * - Sentinels  → plain objects with __op so they can cross the /api/data
 *   boundary (serverTimestamp, increment, arrayUnion, arrayRemove, deleteField)
 */
import {
  Timestamp, SERVER_TIMESTAMP,
  type FieldValueSentinel,
} from "./types";

const TS_KEY = "__ts";

export function encodeValue(value: unknown): unknown {
  if (value === SERVER_TIMESTAMP) return { __op: "serverTimestamp" };
  if (value instanceof Timestamp) return { [TS_KEY]: value.toMillis() };
  if (value instanceof Date) return { [TS_KEY]: value.getTime() };
  if (value && typeof value === "object") {
    const v = value as Record<string, unknown>;
    if (v.__op === "increment" || v.__op === "arrayUnion" || v.__op === "arrayRemove" || v.__op === "delete") {
      return v;
    }
    // Real Firestore admin Timestamp has {seconds, nanoseconds}
    const ts = Timestamp.revive(value);
    if (ts && typeof (value as { toJSON?: unknown }).toJSON !== "function") {
      return { [TS_KEY]: ts.toMillis() };
    }
    if (ts) return { [TS_KEY]: ts.toMillis() };
    if (Array.isArray(value)) return value.map(encodeValue);
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) out[k] = encodeValue(val);
    return out;
  }
  return value;
}

/** Decode wire representation back into live values (Timestamp, sentinels). */
export function decodeValue(value: unknown): unknown {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const v = value as Record<string, unknown>;
    const keys = Object.keys(v);
    if (keys.length === 1 && typeof v[TS_KEY] === "number") {
      return Timestamp.fromMillis(v[TS_KEY]);
    }
    if (keys.length === 1 && typeof v.__op === "string") {
      switch (v.__op) {
        case "serverTimestamp": return SERVER_TIMESTAMP;
        case "increment": return { __op: "increment", by: 0 };
        case "delete": return { __op: "delete" };
      }
    }
    if (v.__op === "increment") return { __op: "increment", by: v.by as number };
    if (v.__op === "arrayUnion") return { __op: "arrayUnion", values: v.values };
    if (v.__op === "arrayRemove") return { __op: "arrayRemove", values: v.values };
    if (v.__op === "delete") return { __op: "delete" };
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) out[k] = decodeValue(val);
    return out;
  }
  if (Array.isArray(value)) return value.map(decodeValue);
  return value;
}

/** Serialize a document body for storage (encode sentinels + timestamps). */
export const encodeDoc = (data: Record<string, unknown>): Record<string, unknown> =>
  encodeValue(data) as Record<string, unknown>;

export const decodeDoc = (data: Record<string, unknown>): Record<string, unknown> =>
  decodeValue(data) as Record<string, unknown>;

export type SentinelOp = Exclude<FieldValueSentinel, symbol> | { __op: string };
