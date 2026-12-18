/**
 * Server-side fetch helpers for the site CMS module. Pages are server
 * components — they call these directly instead of round-tripping /api/site/*
 * (the API exists for external consumers + the admin UI).
 */
import { adminDb } from "@/lib/firebase-admin";
import {
  COLLECTIONS,
  type SiteAnnouncementDoc,
  type SiteJobDoc,
  type SiteMarket,
  type SiteNavDoc,
  type SitePageDoc,
  type SiteProjectDoc,
} from "@/lib/schema";

const clean = <T extends { id: string }>(d: T): T => {
  // strip undefined props so docs stay JSON-serializable for client handoff
  return JSON.parse(JSON.stringify(d)) as T;
};

export async function getSitePage(path: string): Promise<SitePageDoc | null> {
  if (!adminDb) return null;
  try {
    const snap = await adminDb
      .collection(COLLECTIONS.SITE_PAGES)
      .where("path", "==", path)
      .where("status", "==", "published")
      .limit(2)
      .get();
    const doc = snap.docs[0];
    return doc ? clean({ ...(doc.data() as SitePageDoc), id: doc.id }) : null;
  } catch {
    return null;
  }
}

export async function getSitePages(pageType?: string): Promise<SitePageDoc[]> {
  if (!adminDb) return [];
  try {
    const snap = await adminDb.collection(COLLECTIONS.SITE_PAGES).where("status", "==", "published").get();
  const rows = snap.docs.map((d) => clean({ ...(d.data() as SitePageDoc), id: d.id }));
    const filtered = pageType ? rows.filter((r) => r.pageType === pageType) : rows;
    return filtered.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title));
  } catch {
    return [];
  }
}

export async function getSiteProjects(market?: SiteMarket): Promise<SiteProjectDoc[]> {
  if (!adminDb) return [];
  try {
    const snap = await adminDb.collection(COLLECTIONS.SITE_PROJECTS).where("status", "==", "published").get();
  const rows = snap.docs.map((d) => clean({ ...(d.data() as SiteProjectDoc), id: d.id }));
    const filtered = market ? rows.filter((r) => r.market === market || (market === "mission-critical" && r.missionCritical)) : rows;
    return filtered.sort((a, b) => Number(b.featured ?? 0) - Number(a.featured ?? 0) || a.title.localeCompare(b.title));
  } catch {
    return [];
  }
}

export async function getSiteProject(slug: string): Promise<SiteProjectDoc | null> {
  if (!adminDb) return null;
  try {
    const snap = await adminDb
      .collection(COLLECTIONS.SITE_PROJECTS)
      .where("slug", "==", slug)
      .where("status", "==", "published")
      .limit(2)
      .get();
    const doc = snap.docs[0];
    return doc ? clean({ ...(doc.data() as SiteProjectDoc), id: doc.id }) : null;
  } catch {
    return null;
  }
}

export async function getSiteJobs(type?: string): Promise<SiteJobDoc[]> {
  if (!adminDb) return [];
  try {
    const snap = await adminDb.collection(COLLECTIONS.SITE_JOBS).where("status", "==", "published").get();
  const rows = snap.docs.map((d) => clean({ ...(d.data() as SiteJobDoc), id: d.id }));
    const filtered = type ? rows.filter((r) => r.type === type) : rows;
    return filtered.sort((a, b) => Number(b.featured ?? 0) - Number(a.featured ?? 0) || a.title.localeCompare(b.title));
  } catch {
    return [];
  }
}

export async function getSiteAnnouncements(limit = 20): Promise<SiteAnnouncementDoc[]> {
  if (!adminDb) return [];
  try {
    const snap = await adminDb.collection(COLLECTIONS.SITE_ANNOUNCEMENTS).where("status", "==", "published").get();
    return snap.docs
      .map((d) => clean({ ...(d.data() as SiteAnnouncementDoc), id: d.id }))
      .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))
      .slice(0, limit);
  } catch {
    return [];
  }
}

export async function getSiteNav(): Promise<SiteNavDoc | null> {
  if (!adminDb) return null;
  try {
    const doc = await adminDb.collection(COLLECTIONS.SITE_NAV).doc("main").get();
    return doc.exists ? clean({ ...(doc.data() as SiteNavDoc), id: doc.id }) : null;
  } catch {
    return null;
  }
}

/** What datasets a sections[] array needs — pages prefetch once. */
export function siteDataNeeds(blocks: { type: string }[] | undefined): Set<string> {
  const needs = new Set<string>();
  for (const b of blocks ?? []) {
    if (b.type === "teamGrid") needs.add("members");
    if (b.type === "projectsGrid") needs.add("projects");
    if (b.type === "announcementsFeed") needs.add("announcements");
  }
  return needs;
}

export interface SiteCtx {
  members?: { id: string; firstName: string; lastName: string; title?: string; avatar?: string }[];
  projects?: SiteProjectDoc[];
  announcements?: SiteAnnouncementDoc[];
}

export async function loadSiteCtx(needs: Set<string>): Promise<SiteCtx> {
  const ctx: SiteCtx = {};
  if (!adminDb) return ctx;
  if (needs.has("members")) {
    try {
      const snap = await adminDb.collection(COLLECTIONS.TEAM_MEMBERS).where("status", "==", "active").get();
      ctx.members = snap.docs.map((d) => {
        const m = d.data() as { firstName?: string; lastName?: string; title?: string; avatar?: string };
        return { id: d.id, firstName: m.firstName ?? "", lastName: m.lastName ?? "", title: m.title, avatar: m.avatar };
      });
    } catch {
      ctx.members = [];
    }
  }
  if (needs.has("projects")) ctx.projects = await getSiteProjects();
  if (needs.has("announcements")) ctx.announcements = await getSiteAnnouncements(6);
  return ctx;
}
