import { NextRequest, NextResponse } from "next/server";
import { ApiAuthError, authErrorResponse, requireAdmin } from "@/lib/auth/server-auth";
import { adminDb } from "@/lib/firebase-admin";
import { COLLECTIONS } from "@/lib/schema";
import { Timestamp } from "@/lib/db/admin-shim";

const COLLECTION_MAP: Record<string, string> = {
  pages: COLLECTIONS.SITE_PAGES,
  projects: COLLECTIONS.SITE_PROJECTS,
  jobs: COLLECTIONS.SITE_JOBS,
  announcements: COLLECTIONS.SITE_ANNOUNCEMENTS,
};

const WRITE_FIELDS: Record<string, string[]> = {
  pages: ["slug", "path", "pageType", "title", "summary", "bodyMd", "sections", "heroImage", "market", "seo", "sortOrder", "status"],
  projects: ["slug", "title", "market", "location", "summary", "bodyMd", "heroImage", "gallery", "facts", "lat", "lng", "featured", "missionCritical", "seo", "status"],
  jobs: ["slug", "title", "location", "department", "type", "bodyMd", "applyUrl", "applyEmail", "featured", "seo", "status"],
  announcements: ["slug", "title", "date", "summary", "bodyMd", "link", "seo", "status"],
};

function pick(body: Record<string, unknown>, fields: string[]) {
  const out: Record<string, unknown> = {};
  for (const f of fields) if (f in body) out[f] = body[f];
  return out;
}

/**
 * /api/admin/site/<collection> — admin CRUD for the site CMS.
 * GET    list all docs (drafts + published)
 * POST   create (or "duplicate" via {duplicateOf: id})
 * PATCH  update via {id, ...fields}
 * DELETE via {id} body or ?id=
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ collection: string }> }) {
  try {
    await requireAdmin(request);
    const { collection } = await params;
    if (collection === "nav") {
      const doc = await adminDb!.collection(COLLECTIONS.SITE_NAV).doc("main").get();
      return NextResponse.json({ nav: doc.exists ? { ...doc.data(), id: doc.id } : null });
    }
    const coll = COLLECTION_MAP[collection];
    if (!coll || !adminDb) return NextResponse.json({ error: "Unknown collection" }, { status: 404 });
    const snap = await adminDb.collection(coll).get();
    const docs = snap.docs.map((d) => ({ ...d.data(), id: d.id }) as Record<string, unknown> & { id: string });
    docs.sort((a, b) =>
      String(a.path ?? a.slug ?? "").localeCompare(String(b.path ?? b.slug ?? "")) ||
      String(a.title ?? "").localeCompare(String(b.title ?? "")));
    return NextResponse.json({ docs });
  } catch (e) {
    if (e instanceof ApiAuthError) return authErrorResponse(e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 500 });
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ collection: string }> }) {
  try {
    await requireAdmin(request);
    const { collection } = await params;
    const coll = COLLECTION_MAP[collection];
    if (!coll || !adminDb) return NextResponse.json({ error: "Unknown collection" }, { status: 404 });
    const body = await request.json();

    if (body.duplicateOf) {
      const src = await adminDb.collection(coll).doc(String(body.duplicateOf)).get();
      if (!src.exists) return NextResponse.json({ error: "Source not found" }, { status: 404 });
      const data = src.data() as Record<string, unknown>;
      const ref = adminDb.collection(coll).doc();
      await ref.set({
        ...data,
        id: ref.id,
        title: `${data.title ?? "Untitled"} (copy)`,
        slug: `${data.slug ?? "page"}-copy`,
        path: data.path ? `${data.path}-copy` : undefined,
        status: "draft",
        migrationSource: undefined,
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });
      return NextResponse.json({ ok: true, id: ref.id });
    }

    const fields = pick(body, WRITE_FIELDS[collection]);
    if (!fields.title || !fields.slug) {
      return NextResponse.json({ error: "title and slug are required" }, { status: 400 });
    }
    if (collection === "pages" && !fields.path) {
      fields.path = `/${String(fields.pageType ?? "content") === "content" ? "" : `${fields.pageType}s/`}${fields.slug}`;
    }
    const ref = adminDb.collection(coll).doc();
    await ref.set({
      ...fields,
      id: ref.id,
      status: fields.status === "published" ? "published" : "draft",
      publishedAt: fields.status === "published" ? Timestamp.now() : undefined,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });
    return NextResponse.json({ ok: true, id: ref.id });
  } catch (e) {
    if (e instanceof ApiAuthError) return authErrorResponse(e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ collection: string }> }) {
  try {
    await requireAdmin(request);
    const { collection } = await params;
    const body = await request.json();

    if (collection === "nav") {
      if (!adminDb) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
      const patch: Record<string, unknown> = { updatedAt: Timestamp.now() };
      for (const f of ["nav", "footerPartners", "phone", "contactLine"]) if (f in body) patch[f] = body[f];
      await adminDb.collection(COLLECTIONS.SITE_NAV).doc("main").set(patch, { merge: true });
      return NextResponse.json({ ok: true });
    }

    const coll = COLLECTION_MAP[collection];
    if (!coll || !adminDb) return NextResponse.json({ error: "Unknown collection" }, { status: 404 });
    const id = String(body.id ?? "");
    if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

    const fields = pick(body, WRITE_FIELDS[collection]);
    if (fields.status === "published") fields.publishedAt = Timestamp.now();
    fields.updatedAt = Timestamp.now();
    await adminDb.collection(coll).doc(id).set(fields, { merge: true });
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof ApiAuthError) return authErrorResponse(e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ collection: string }> }) {
  try {
    await requireAdmin(request);
    const { collection } = await params;
    const coll = COLLECTION_MAP[collection];
    if (!coll || !adminDb) return NextResponse.json({ error: "Unknown collection" }, { status: 404 });
    const id = request.nextUrl.searchParams.get("id") ?? (await request.json().catch(() => ({}))).id;
    if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
    await adminDb.collection(coll).doc(String(id)).delete();
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof ApiAuthError) return authErrorResponse(e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 500 });
  }
}
