/** Runtime backend selector — server reads DATA_BACKEND, client reads NEXT_PUBLIC_DATA_BACKEND. */
export type DataBackend = "firestore" | "postgres";

export function dataBackend(): DataBackend {
  const v =
    (typeof window === "undefined" ? process.env.DATA_BACKEND : undefined) ??
    process.env.NEXT_PUBLIC_DATA_BACKEND;
  return v === "postgres" ? "postgres" : "firestore";
}
