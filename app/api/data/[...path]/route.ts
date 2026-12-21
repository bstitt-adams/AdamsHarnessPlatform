import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { ownerFields, ruleFor } from "@/lib/db/access-rules";
import { decodeValue } from "@/lib/db/serialize";
import type { QuerySpec } from "@/lib/db/types";
import type { AuthenticatedActor } from "@/lib/auth/server-auth";
import { ApiAuthError, authErrorResponse, requireUser } from "@/lib/auth/server-auth";

/**
 * Universal document gateway — Postgres mode only.
 * GET  /api/data/{coll}/{id}     → doc read
 * POST /api/data/query           → { spec: QuerySpec }   (query read)
 * PUT  /api/data/{coll}/{id}     → { data, merge }       (setDoc)
 * POST /api/data/{coll}          → { data }              (addDoc)
 * PATCH /api/data/{coll}/{id}    → { data }              (updateDoc)
 * DELETE /api/data/{coll}/{id}
 * POST /api/data/batch           → { ops: [{op,path,data,merge}] }
 */

type RouteCtx = { params: Promise<{ path?: string[] }> };

async function actor(request: NextRequest): Promise<AuthenticatedActor | null> {
  if (!request.headers.get("authorization")?.startsWith("Bearer ")) return null;
  try {
    return await requireUser(request);
  } catch (e) {
    // A Bearer token was sent but rejected — log the reason so expired/invalid
    // tokens are diagnosable in container logs (missing headers stay silent).
    console.warn("[api/data] bearer token rejected:", e instanceof Error ? e.message : e);
    return null;
  }
}

const isAdminRole = (a: AuthenticatedActor | null) =>
  !!a && (a.role === "admin" || a.role === "superadmin");

function ownsDoc(fields: string[], docData: Record<string, unknown> | undefined, docId: string | undefined, a: AuthenticatedActor) {
  return fields.some((f) => {
    const owner = f === "__id" ? docId : docData?.[f];
    return owner === a.uid || owner === a.email || owner === a.teamMemberId;
  });
}

function checkRead(collection: string, actor: AuthenticatedActor | null, docData?: Record<string, unknown>, docId?: string) {
  const rule = ruleFor(collection);
  if (rule.read === "admin" && rule.readIds?.length && docId && rule.readIds.includes(docId)) {
    return actor != null;
  }
  switch (rule.read) {
    case "public": return true;
    case "publishedOnly": return actor != null || docData?.[rule.publicField ?? "isPublished"] === true;
    case "auth": return actor != null;
    case "owner": {
      if (isAdminRole(actor)) return true;
      if (!actor) return false;
      if (!docData && !docId) return true; // collection-level reads filtered below
      return ownsDoc(ownerFields(rule), docData, docId, actor);
    }
    default: return isAdminRole(actor);
  }
}

function checkWrite(collection: string, actor: AuthenticatedActor | null, docData?: Record<string, unknown>, docId?: string) {
  const rule = ruleFor(collection);
  if (isAdminRole(actor)) return true;
  switch (rule.write) {
    case "admin": return false;
    case "public": return true;
    case "self": return actor != null;
    case "owner": {
      if (!actor) return false;
      const fields = ownerFields(rule);
      // creating a doc you own is allowed; updating requires ownership
      const hasOwner = fields.some((f) => (f === "__id" ? docId !== undefined : docData?.[f] !== undefined));
      return !hasOwner || ownsDoc(fields, docData, docId, actor);
    }
    default: return false;
  }
}

/** Fields non-admins may not change on their own users/{uid} doc (privilege escalation). */
const USER_LOCK_FIELDS = ["role", "isSuperAdmin", "teamMemberId", "departmentIds", "featureFlags"];

async function applyUserLock(actor: AuthenticatedActor | null, docId: string, data: Record<string, unknown>, merge: boolean) {
  if (isAdminRole(actor) || docId !== actor?.uid) return;
  const snap = await adminDb!.collection("users").doc(docId).get();
  const existing = (snap.data() ?? {}) as Record<string, unknown>;
  for (const f of USER_LOCK_FIELDS) {
    if (merge || !(f in data)) data[f] = existing[f] ?? null;
  }
}

const splitPath = (segments: string[]) => ({
  collection: segments.slice(0, -1).join("/"),
  id: segments[segments.length - 1],
});

export async function GET(request: NextRequest, { params }: RouteCtx) {
  try {
    const { path = [] } = await params;
    if (path.length === 0) return NextResponse.json({ error: "Missing path" }, { status: 400 });
    const a = await actor(request);
    const { collection, id } = splitPath(path);
    if (!checkRead(collection, a, undefined, id)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const snap = await adminDb!.collection(collection).doc(id).get();
    if (!snap.exists) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const data = snap.data() as Record<string, unknown>;
    if (!checkRead(collection, a, data, id)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ id: snap.id, data });
  } catch (e) {
    if (e instanceof ApiAuthError) return authErrorResponse(e);
    return NextResponse.json({ error: "Read failed" }, { status: 500 });
  }
}

export async function POST(request: NextRequest, { params }: RouteCtx) {
  try {
    const { path = [] } = await params;
    const body = await request.json();
    const a = await actor(request);

    if (path[0] === "query") {
      const spec = body.spec as QuerySpec;
      const rule = ruleFor(spec.collection);
      if (rule.read === "admin" && !isAdminRole(a) && !rule.readIds?.length)
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      if (rule.read === "admin" && !isAdminRole(a) && rule.readIds?.length && !a)
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      if ((rule.read === "auth" || rule.read === "owner") && !a) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let q: any = adminDb!.collection(spec.collection);
      for (const w of spec.wheres ?? []) q = q.where(w.field, w.op, decodeValue(w.value));
      for (const o of spec.orderBys ?? []) q = q.orderBy(o.field, o.dir);
      if (spec.startAfterValues?.length) q = q.startAfter(...spec.startAfterValues.map(decodeValue));
      if (spec.limitCount) q = q.limit(spec.limitCount);
      const snap = await q.get();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let docs = (snap as any).docs.map((d: any) => ({ id: d.id, data: d.data() }));
      if (rule.read === "publishedOnly" && !a)
        docs = docs.filter((d: { data: Record<string, unknown> }) => d.data[rule.publicField ?? "isPublished"] === true);
      if (rule.read === "admin" && !isAdminRole(a) && rule.readIds?.length)
        docs = docs.filter((d: { id: string }) => rule.readIds!.includes(d.id));
      if (rule.read === "owner" && !isAdminRole(a)) {
        const fields = ownerFields(rule);
        docs = docs.filter((d: { id: string; data: Record<string, unknown> }) => ownsDoc(fields, d.data, d.id, a!));
      }
      return NextResponse.json({ docs });
    }

    if (path[0] === "batch") {
      if (!a) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      const results: unknown[] = [];
      for (const op of body.ops as { op: string; path: string; data?: Record<string, unknown>; merge?: boolean }[]) {
        const segs = op.path.split("/");
        const coll = segs.slice(0, -1).join("/");
        const id = segs[segs.length - 1];
        if (!checkWrite(coll, a, op.data, id)) return NextResponse.json({ error: `Forbidden: ${op.path}` }, { status: 403 });
        const ref = adminDb!.collection(coll).doc(id);
        if (op.op === "set") {
          if (coll === "users") await applyUserLock(a, id, op.data!, op.merge ?? false);
          await ref.set(op.data!, { merge: op.merge ?? false });
        } else if (op.op === "update") {
          if (coll === "users") await applyUserLock(a, id, op.data!, true);
          await ref.update(op.data!);
        } else if (op.op === "delete") await ref.delete();
        results.push(id);
      }
      return NextResponse.json({ ok: true, results });
    }

    // POST /{collection} → addDoc
    if (!a && ruleFor(path.join("/")).write !== "public")
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const collection = path.join("/");
    if (!checkWrite(collection, a, body.data)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const ref = await adminDb!.collection(collection).add(body.data);
    return NextResponse.json({ id: ref.id });
  } catch (e) {
    if (e instanceof ApiAuthError) return authErrorResponse(e);
    return NextResponse.json({ error: "Write failed" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest, { params }: RouteCtx) {
  try {
    const { path = [] } = await params;
    const a = await actor(request);
    const body = await request.json();
    const { collection, id } = splitPath(path);
    if (!a && ruleFor(collection).write !== "public")
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!checkWrite(collection, a, body.data, id)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (collection === "users") await applyUserLock(a, id, body.data, body.merge ?? false);
    await adminDb!.collection(collection).doc(id).set(body.data, { merge: body.merge ?? false });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Write failed" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest, { params }: RouteCtx) {
  try {
    const { path = [] } = await params;
    const a = await actor(request);
    const body = await request.json();
    const { collection, id } = splitPath(path);
    if (!a && ruleFor(collection).write !== "public")
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!checkWrite(collection, a, body.data, id)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (collection === "users") await applyUserLock(a, id, body.data, true);
    await adminDb!.collection(collection).doc(id).update(body.data);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Write failed" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, { params }: RouteCtx) {
  try {
    const { path = [] } = await params;
    const a = await actor(request);
    const { collection, id } = splitPath(path);
    if (!a && ruleFor(collection).write !== "public")
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!checkWrite(collection, a, undefined, id)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    await adminDb!.collection(collection).doc(id).delete();
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Delete failed" }, { status: 500 });
  }
}
