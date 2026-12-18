"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { adamsFetch } from "@/lib/adams-harness/client-api";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import ReactMarkdown from "react-markdown";
import { Copy, Eye, EyeOff, FileText, Globe, Loader2, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { useUserProfile } from "@/contexts/user-profile-context";

type Doc = Record<string, unknown> & { id: string };

interface FieldDef {
  key: string;
  label: string;
  kind: "text" | "textarea" | "markdown" | "select" | "json" | "number" | "checkbox" | "csv";
  options?: string[];
  hint?: string;
}

const PAGE_TYPES = ["company", "service", "market", "technology", "safety", "content"];
const MARKETS = ["industrial", "healthcare", "commercial", "institutional", "government", "pharmaceutical", "mission-critical"];
const JOB_TYPES = ["full-time", "internship", "apprenticeship"];

const FIELDS: Record<string, FieldDef[]> = {
  pages: [
    { key: "title", label: "Title", kind: "text" },
    { key: "path", label: "URL Path", kind: "text", hint: "e.g. /services/pre-construction" },
    { key: "slug", label: "Slug", kind: "text" },
    { key: "pageType", label: "Template", kind: "select", options: PAGE_TYPES },
    { key: "market", label: "Market (market pages only)", kind: "select", options: MARKETS },
    { key: "summary", label: "Summary", kind: "textarea" },
    { key: "bodyMd", label: "Body (Markdown)", kind: "markdown" },
    { key: "heroImage", label: "Hero Image URL", kind: "text" },
    { key: "sortOrder", label: "Sort Order", kind: "number" },
    { key: "sections", label: "Sections (JSON blocks)", kind: "json", hint: '[{"type":"stats","props":{"items":[...]}}] — types: hero, richText, stats, cta, faq, gallery, teamGrid, formEmbed, projectsGrid, announcementsFeed, quoteBanner, imageText' },
    { key: "seo", label: "SEO (JSON: {title, description, ogImage})", kind: "json" },
  ],
  projects: [
    { key: "title", label: "Title", kind: "text" },
    { key: "slug", label: "Slug", kind: "text" },
    { key: "market", label: "Market", kind: "select", options: MARKETS },
    { key: "location", label: "Location", kind: "text" },
    { key: "summary", label: "Summary", kind: "textarea" },
    { key: "bodyMd", label: "Description (Markdown)", kind: "markdown" },
    { key: "heroImage", label: "Hero Image URL", kind: "text" },
    { key: "gallery", label: "Gallery (one URL per line)", kind: "csv" },
    { key: "facts", label: "Facts (JSON: {sqft, value, year, gc})", kind: "json" },
    { key: "lat", label: "Latitude", kind: "number" },
    { key: "lng", label: "Longitude", kind: "number" },
    { key: "featured", label: "Featured", kind: "checkbox" },
    { key: "missionCritical", label: "Mission Critical", kind: "checkbox" },
    { key: "seo", label: "SEO (JSON)", kind: "json" },
  ],
  jobs: [
    { key: "title", label: "Title", kind: "text" },
    { key: "slug", label: "Slug", kind: "text" },
    { key: "type", label: "Type", kind: "select", options: JOB_TYPES },
    { key: "location", label: "Location", kind: "text" },
    { key: "department", label: "Department", kind: "text" },
    { key: "bodyMd", label: "Description (Markdown)", kind: "markdown" },
    { key: "applyUrl", label: "Apply URL", kind: "text" },
    { key: "applyEmail", label: "Apply Email", kind: "text" },
    { key: "featured", label: "Featured", kind: "checkbox" },
    { key: "seo", label: "SEO (JSON)", kind: "json" },
  ],
  announcements: [
    { key: "title", label: "Title", kind: "text" },
    { key: "slug", label: "Slug", kind: "text" },
    { key: "date", label: "Date", kind: "text" },
    { key: "summary", label: "Summary", kind: "textarea" },
    { key: "bodyMd", label: "Body (Markdown)", kind: "markdown" },
    { key: "link", label: "External Link", kind: "text" },
    { key: "seo", label: "SEO (JSON)", kind: "json" },
  ],
};

const TABS = [
  { key: "pages", label: "Pages" },
  { key: "projects", label: "Projects" },
  { key: "jobs", label: "Jobs" },
  { key: "announcements", label: "Announcements" },
  { key: "nav", label: "Navigation" },
];

export default function SiteAdminPage() {
  const { profile } = useUserProfile();
  const isAdmin = profile?.role === "admin" || profile?.role === "superadmin";
  const [tab, setTab] = useState("pages");
  const [docs, setDocs] = useState<Doc[]>([]);
  const [navDoc, setNavDoc] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<Doc | null>(null);
  const [saving, setSaving] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      if (tab === "nav") {
        const res = await adamsFetch("/api/admin/site/nav");
        const data = await res.json();
        setNavDoc(JSON.stringify(data.nav ?? { nav: [], footerPartners: [], phone: "", contactLine: "" }, null, 2));
      } else {
        const res = await adamsFetch(`/api/admin/site/${tab}`);
        const data = await res.json();
        setDocs(data.docs ?? []);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Load failed");
    } finally {
      setLoading(false);
    }
  }, [tab, isAdmin]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return docs;
    return docs.filter((d) =>
      [d.title, d.path, d.slug, d.location, d.market].some((v) => String(v ?? "").toLowerCase().includes(q)),
    );
  }, [docs, search]);

  const save = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      // validate JSON fields before sending
      for (const f of FIELDS[tab] ?? []) {
        if (f.kind === "json" && editing[f.key]) {
          try {
            JSON.parse(String(editing[f.key])); // stored as string in form — parse to check
            editing[f.key] = JSON.parse(String(editing[f.key]));
          } catch {
            throw new Error(`Field "${f.label}" is not valid JSON`);
          }
        }
      }
      const isNew = editing.id === "new";
      const res = await adamsFetch(`/api/admin/site/${tab}`, {
        method: isNew ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editing),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Save failed");
      toast.success(isNew ? "Created" : "Saved");
      setEditing(null);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const act = async (method: string, body: Record<string, unknown>, confirmMsg?: string) => {
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    try {
      const res = await adamsFetch(`/api/admin/site/${tab}`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Action failed");
      if (method === "POST" && body.duplicateOf) {
        // open the copy for editing (+ AI revise)
        const list = await (await adamsFetch(`/api/admin/site/${tab}`)).json();
        const copy = (list.docs ?? []).find((d: Doc) => d.id === data.id);
        if (copy) openEdit(copy);
      }
      toast.success("Done");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Action failed");
    }
  };

  const aiRevise = async () => {
    if (!editing?.bodyMd) {
      toast.error("Nothing to revise — add body text first");
      return;
    }
    setAiBusy(true);
    try {
      const res = await adamsFetch("/api/ai/enhance-text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: String(editing.bodyMd),
          context: `site-${tab}`,
          prompt: aiPrompt || "Revise this website content to be clearer and more compelling. Keep markdown formatting.",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "AI revise failed");
      const revised = data.enhancedText ?? data.text ?? data.result;
      if (revised) setEditing({ ...editing, bodyMd: revised });
      toast.success("Content revised — review and save");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "AI revise failed");
    } finally {
      setAiBusy(false);
    }
  };

  const openEdit = (d: Doc | null) => {
    if (!d) {
      setEditing({ id: "new", title: "", slug: "", status: "draft" });
      return;
    }
    const copy: Doc = { ...d };
    for (const f of FIELDS[tab] ?? []) {
      if (f.kind === "json" && copy[f.key] != null && typeof copy[f.key] !== "string") {
        copy[f.key] = JSON.stringify(copy[f.key], null, 2);
      }
      if (f.kind === "csv" && Array.isArray(copy[f.key])) {
        copy[f.key] = (copy[f.key] as string[]).join("\n");
      }
    }
    setEditing(copy);
  };

  const fieldValue = (f: FieldDef) => {
    const v = editing?.[f.key];
    if (f.kind === "csv") return typeof v === "string" ? v : "";
    if (f.kind === "checkbox") return Boolean(v);
    if (f.kind === "number") return v == null ? "" : String(v);
    return v == null ? "" : String(v);
  };

  const setField = (f: FieldDef, raw: string | boolean) => {
    if (!editing) return;
    let v: unknown = raw;
    if (f.kind === "number") v = raw === "" ? undefined : Number(raw);
    if (f.kind === "csv") v = String(raw).split("\n").map((s) => s.trim()).filter(Boolean);
    if (f.kind === "json") v = raw; // kept as string until save-time parse
    setEditing({ ...editing, [f.key]: v });
  };

  const saveNav = async () => {
    setSaving(true);
    try {
      const parsed = JSON.parse(navDoc);
      const res = await adamsFetch("/api/admin/site/nav", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed),
      });
      if (!res.ok) throw new Error("Save failed");
      toast.success("Navigation saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Invalid JSON");
    } finally {
      setSaving(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="p-6">
        <Card>
          <CardContent className="py-8 text-center text-muted-foreground">Admins only.</CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Globe className="h-6 w-6" /> Website Content
        </h1>
        <p className="text-sm text-muted-foreground">
          Manage the corporate site module — pages, portfolio projects, jobs, announcements, and navigation.
          Migrated content stays in <b>draft</b> until you publish it.
        </p>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          {TABS.map((t) => (
            <TabsTrigger key={t.key} value={t.key}>{t.label}</TabsTrigger>
          ))}
        </TabsList>

        {TABS.filter((t) => t.key !== "nav").map((t) => (
          <TabsContent key={t.key} value={t.key} className="space-y-4">
            <div className="flex items-center gap-3">
              <Input
                placeholder="Search title / path / market…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="max-w-sm"
              />
              <Button size="sm" variant="outline" onClick={load} disabled={loading}>
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Refresh"}
              </Button>
              <Button size="sm" onClick={() => openEdit(null)}>
                <Plus className="h-4 w-4 mr-1" /> New {t.label.slice(0, -1)}
              </Button>
            </div>
            <Card>
              <CardContent className="p-0">
                <div className="divide-y">
                  {filtered.map((d) => (
                    <div key={d.id} className="flex items-center gap-3 px-4 py-3">
                      <div className="flex-1 min-w-0">
                        <div className="font-medium truncate">{String(d.title ?? "(untitled)")}</div>
                        <div className="text-xs text-muted-foreground truncate">
                          {String(d.path ?? d.slug ?? "")}
                          {d.market ? ` · ${String(d.market)}` : ""}
                          {d.location ? ` · ${String(d.location)}` : ""}
                          {d.migrationSource ? " · migrated" : ""}
                        </div>
                      </div>
                      <Badge variant={d.status === "published" ? "default" : "secondary"}>
                        {String(d.status ?? "draft")}
                      </Badge>
                      <Button size="sm" variant="ghost" title="Edit" onClick={() => openEdit(d)}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button size="sm" variant="ghost" title="Duplicate" onClick={() => act("POST", { duplicateOf: d.id })}>
                        <Copy className="h-4 w-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        title={d.status === "published" ? "Unpublish" : "Publish"}
                        onClick={() =>
                          act("PATCH", { id: d.id, status: d.status === "published" ? "draft" : "published" })
                        }
                      >
                        {d.status === "published" ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Delete"
                        onClick={() => act("DELETE", { id: d.id }, `Delete "${String(d.title)}"? This cannot be undone.`)}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  ))}
                  {filtered.length === 0 && (
                    <div className="px-4 py-8 text-center text-muted-foreground text-sm">
                      {loading ? "Loading…" : "No items — run the migration seed or create one above."}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        ))}

        <TabsContent value="nav" className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Navigation tree + footer partners (siteNav doc &ldquo;main&rdquo;). JSON shape:{" "}
            <code>{"{nav:[{label,path,children?}], footerPartners:[{name,url,logo}], phone, contactLine}"}</code>
          </p>
          <Textarea value={navDoc} onChange={(e) => setNavDoc(e.target.value)} className="font-mono text-sm min-h-[420px]" />
          <Button onClick={saveNav} disabled={saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null} Save Navigation
          </Button>
        </TabsContent>
      </Tabs>

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editing?.id === "new" ? "New" : "Edit"} {tab.slice(0, -1)}
            </DialogTitle>
            <DialogDescription className="flex items-center gap-2">
              <FileText className="h-4 w-4" />
              {editing?.migrationSource ? `Migrated from ${String(editing.migrationSource)}` : "Structured fields — markdown supported on body fields"}
            </DialogDescription>
          </DialogHeader>
          {editing ? (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <Label className="w-28">Status</Label>
                <Select value={String(editing.status ?? "draft")} onValueChange={(v) => setEditing({ ...editing, status: v })}>
                  <SelectTrigger className="w-40">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="draft">draft</SelectItem>
                    <SelectItem value="published">published</SelectItem>
                  </SelectContent>
                </Select>
                <Button variant="ghost" size="sm" onClick={() => setShowPreview(!showPreview)}>
                  {showPreview ? "Hide" : "Show"} preview
                </Button>
              </div>
              {(FIELDS[tab] ?? []).map((f) => (
                <div key={f.key} className="space-y-1">
                  <div className="flex items-baseline gap-2">
                    <Label>{f.label}</Label>
                    {f.hint ? <span className="text-xs text-muted-foreground">{f.hint}</span> : null}
                  </div>
                  {f.kind === "select" ? (
                    <Select value={fieldValue(f) as string} onValueChange={(v) => setField(f, v)}>
                      <SelectTrigger className="w-64">
                        <SelectValue placeholder="—" />
                      </SelectTrigger>
                      <SelectContent>
                        {(f.options ?? []).map((o) => (
                          <SelectItem key={o} value={o}>{o}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : f.kind === "checkbox" ? (
                    <input type="checkbox" checked={fieldValue(f) as boolean} onChange={(e) => setField(f, e.target.checked)} />
                  ) : f.kind === "markdown" || f.kind === "textarea" || f.kind === "json" || f.kind === "csv" ? (
                    <Textarea
                      value={fieldValue(f) as string}
                      onChange={(e) => setField(f, e.target.value)}
                      className={`min-h-[${f.kind === "markdown" ? "180" : "80"}px] ${f.kind === "json" || f.kind === "csv" ? "font-mono text-sm" : ""}`}
                    />
                  ) : (
                    <Input value={fieldValue(f) as string} onChange={(e) => setField(f, e.target.value)} />
                  )}
                  {f.kind === "markdown" && showPreview ? (
                    <div className="border rounded p-3 prose prose-sm max-w-none bg-muted/30">
                      <ReactMarkdown>{fieldValue(f) as string}</ReactMarkdown>
                    </div>
                  ) : null}
                </div>
              ))}

              <div className="border rounded-md p-3 space-y-2 bg-muted/30">
                <div className="flex items-center gap-2 font-medium text-sm">
                  <Sparkles className="h-4 w-4" /> AI revise body
                </div>
                <Input
                  placeholder="Optional instruction — e.g. 'adapt this for a Winston-Salem location'"
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                />
                <Button size="sm" variant="secondary" onClick={aiRevise} disabled={aiBusy}>
                  {aiBusy ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Sparkles className="h-4 w-4 mr-2" />}
                  Revise with AI
                </Button>
              </div>

              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
                <Button onClick={save} disabled={saving}>
                  {saving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null} Save
                </Button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
