"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { auth, db } from "@/lib/firebase";
import { collection, getDocs } from "@/lib/db/client-shim";
import { COLLECTIONS, type NewHireDoc } from "@/lib/schema";
import { getEntraIdToken } from "@/lib/auth/entra-session";
import { useUserProfile } from "@/contexts/user-profile-context";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  CheckCircle2,
  Circle,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  Upload,
  UserPlus,
} from "lucide-react";

type Stage = "pre-hire" | "onboarding" | "post-hire" | "complete";
const STAGE_ORDER: Stage[] = ["pre-hire", "onboarding", "post-hire", "complete"];
const STAGE_LABEL: Record<Stage, string> = {
  "pre-hire": "Pre-Hire",
  onboarding: "Onboarding",
  "post-hire": "Post-Hire",
  complete: "Complete",
};
const STAGE_VARIANT: Record<Stage, "destructive" | "default" | "secondary" | "outline"> = {
  "pre-hire": "destructive",
  onboarding: "default",
  "post-hire": "secondary",
  complete: "outline",
};

interface SyncRun {
  finishedAt?: { __ts?: number; seconds?: number };
  status?: string;
  summary?: string;
}

const ts = (v: unknown): Date | null => {
  const o = v as { __ts?: number; seconds?: number } | null | undefined;
  const ms = o?.__ts ?? (o?.seconds ? o.seconds * 1000 : null);
  return ms ? new Date(ms) : null;
};

const prettyStep = (k: string) =>
  k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());

export default function NewHiresPage() {
  const { profile } = useUserProfile();
  const isAdmin = profile?.role === "admin" || profile?.role === "superadmin";

  const [hires, setHires] = useState<(NewHireDoc & { id: string })[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState<Stage | "all" | "inflight">("inflight");
  const [showArchived, setShowArchived] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [lastRun, setLastRun] = useState<SyncRun | null>(null);
  const [detail, setDetail] = useState<{ name: string; doc: NewHireDoc } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const authedFetch = useCallback(async (url: string, init?: RequestInit) => {
    let token = await auth?.currentUser?.getIdToken();
    if (!token) token = (await getEntraIdToken()) ?? undefined;
    if (!token) throw new Error("Not signed in");
    return fetch(url, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, ...(init?.headers ?? {}) },
    });
  }, []);

  const load = useCallback(async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const snap = await getDocs(collection(db, COLLECTIONS.NEW_HIRES));
      const rows = snap.docs.map((d) => ({ ...(d.data() as NewHireDoc), id: d.id }));
      rows.sort((a, b) => {
        const sa = STAGE_ORDER.indexOf((a.stage as Stage) ?? "complete");
        const sb = STAGE_ORDER.indexOf((b.stage as Stage) ?? "complete");
        if (sa !== sb) return sa - sb;
        return (a.dates?.hire ?? "").localeCompare(b.dates?.hire ?? "");
      });
      setHires(rows);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load new hires");
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  const loadLastRun = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const res = await authedFetch("/api/admin/new-hires/sync");
      const data = await res.json();
      if (res.ok) setLastRun(data.lastRun ?? null);
    } catch { /* last-run display is best-effort */ }
  }, [isAdmin, authedFetch]);

  useEffect(() => {
    load();
    loadLastRun();
  }, [load, loadLastRun]);

  const openDetail = useCallback((m: NewHireDoc & { id: string }) => {
    setDetail({ name: `${m.firstName} ${m.lastName}`, doc: m });
  }, []);

  const upload = useCallback(
    async (file?: File) => {
      setUploading(true);
      try {
        let body: BodyInit | undefined;
        if (file) {
          const form = new FormData();
          form.append("file", file);
          body = form;
        }
        const res = await authedFetch("/api/admin/new-hires/sync", { method: "POST", body });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Sync failed");
        const s = data.stats;
        toast.success(
          `Synced ${s.parsed} hires — ${s.created} created, ${s.updated} updated, ${s.unchanged} unchanged` +
            (s.archived ? `, ${s.archived} archived` : "") +
            (s.confirmed != null ? `, ${s.confirmed} confirmed in Entra` : "") +
            (s.duplicates?.length ? `, ${s.duplicates.length} duplicate rows` : "") +
            (s.errors?.length ? `, ${s.errors.length} errors` : ""),
        );
        await Promise.all([load(), loadLastRun()]);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Upload failed");
      } finally {
        setUploading(false);
        if (fileRef.current) fileRef.current.value = "";
      }
    },
    [authedFetch, load, loadLastRun],
  );

  const counts = useMemo(() => {
    const c: Record<Stage, number> = { "pre-hire": 0, onboarding: 0, "post-hire": 0, complete: 0 };
    for (const m of hires) {
      if (m.archived && !showArchived) continue;
      c[(m.stage as Stage) ?? "complete"]++;
    }
    return c;
  }, [hires, showArchived]);

  const entraCounts = useMemo(() => {
    let confirmed = 0, awaiting = 0, none = 0;
    for (const m of hires) {
      if (m.archived && !showArchived) continue;
      if (m.entraStatus === "confirmed") confirmed++;
      else if (m.entraStatus === "awaiting-entra") awaiting++;
      else none++;
    }
    return { confirmed, awaiting, none };
  }, [hires, showArchived]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return hires.filter((m) => {
      if (m.archived && !showArchived) return false;
      if (stageFilter === "inflight" ? m.stage === "complete" : stageFilter !== "all" && m.stage !== stageFilter)
        return false;
      if (!q) return true;
      return [m.firstName, m.lastName, m.position, m.location, m.jobsite, m.supervisor, m.eeCode, m.memberName]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [hires, search, stageFilter, showArchived]);

  const missingTotal = (m: NewHireDoc) =>
    (m.missing?.preHire ?? 0) + (m.missing?.onboarding ?? 0) + (m.missing?.postHire ?? 0);

  const phases: { key: "preHire" | "onboarding" | "postHire"; label: string }[] = [
    { key: "preHire", label: "Pre-Hire" },
    { key: "onboarding", label: "Onboarding" },
    { key: "postHire", label: "Post-Hire" },
  ];

  if (!isAdmin) {
    return (
      <div className="p-6">
        <Card>
          <CardContent className="py-8 text-center text-muted-foreground">
            The new-hire pipeline is admin-only (it contains HR-sensitive checklist data).
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <UserPlus className="h-6 w-6" /> New-Hire Pipeline
          </h1>
          <p className="text-sm text-muted-foreground">
            Workbook checklist — Entra accounts are created via the team-members Entra sync
            {lastRun?.finishedAt && ` — last sync ${ts(lastRun.finishedAt)?.toLocaleString()} (${lastRun.status})`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RefreshCw className={`h-4 w-4 mr-1 ${loading ? "animate-spin" : ""}`} /> Refresh
          </Button>
          {isAdmin && (
            <>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
              />
              <Button
                size="sm"
                variant="secondary"
                onClick={() => upload()}
                disabled={uploading}
                title="Pull the latest workbook from OneDrive via Microsoft Graph (requires Files.Read.All consent)"
              >
                {uploading ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-1" />}
                Sync Now
              </Button>
              <Button size="sm" onClick={() => fileRef.current?.click()} disabled={uploading}>
                {uploading ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Upload className="h-4 w-4 mr-1" />}
                {uploading ? "Syncing…" : "Upload Workbook"}
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {STAGE_ORDER.map((s) => (
          <Card
            key={s}
            className={`cursor-pointer transition-colors ${stageFilter === s ? "ring-2 ring-primary" : ""}`}
            onClick={() => setStageFilter(stageFilter === s ? "inflight" : s)}
          >
            <CardHeader className="pb-1 pt-3">
              <CardTitle className="text-sm font-medium text-muted-foreground">{STAGE_LABEL[s]}</CardTitle>
            </CardHeader>
            <CardContent className="pb-3">
              <span className="text-2xl font-bold">{counts[s]}</span>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Input
          placeholder="Search name, position, location, eeCode…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-sm"
        />
        <Label className="flex items-center gap-2 text-sm font-normal">
          <input
            type="checkbox"
            checked={stageFilter === "all"}
            onChange={(e) => setStageFilter(e.target.checked ? "all" : "inflight")}
          />
          Include completed
        </Label>
        <Label className="flex items-center gap-2 text-sm font-normal">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
          />
          Include archived
        </Label>
        <span className="text-sm text-muted-foreground ml-auto">
          Entra accounts: <b>{entraCounts.confirmed}</b> confirmed ·{" "}
          <b>{entraCounts.awaiting}</b> awaiting · <b>{entraCounts.none}</b> not synced
        </span>
      </div>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Position</TableHead>
                <TableHead>Location</TableHead>
                <TableHead>Hire Date</TableHead>
                <TableHead>Stage</TableHead>
                <TableHead>Open Items</TableHead>
                <TableHead>Entra</TableHead>
                <TableHead>EE Code</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                    <Loader2 className="h-5 w-5 animate-spin inline mr-2" /> Loading…
                  </TableCell>
                </TableRow>
              ) : filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                    <FileSpreadsheet className="h-5 w-5 inline mr-2" />
                    No new hires found{hires.length === 0 && " — upload the workbook to seed the pipeline"}.
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((m) => {
                  const stage = (m.stage as Stage) ?? "complete";
                  const gaps = missingTotal(m);
                  return (
                    <TableRow key={m.id} className="cursor-pointer" onClick={() => openDetail(m)}>
                      <TableCell className="font-medium">
                        {m.firstName} {m.lastName}
                        {m.archived && <Badge variant="outline" className="ml-2">archived</Badge>}
                      </TableCell>
                      <TableCell>{m.position || "—"}</TableCell>
                      <TableCell>{m.location || "—"}</TableCell>
                      <TableCell>{m.dates?.hire || "—"}</TableCell>
                      <TableCell>
                        <Badge variant={STAGE_VARIANT[stage]}>{STAGE_LABEL[stage]}</Badge>
                      </TableCell>
                      <TableCell>
                        {gaps === 0 ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <span className="text-destructive font-medium">
                            {[
                              m.missing?.preHire ? `${m.missing.preHire} pre-hire` : "",
                              m.missing?.onboarding ? `${m.missing.onboarding} onboarding` : "",
                              m.missing?.postHire ? `${m.missing.postHire} post-hire` : "",
                            ].filter(Boolean).join(", ")}
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        {m.entraStatus === "confirmed" ? (
                          <Badge variant="default" title={m.memberName ? `Linked to ${m.memberName}` : "Linked"}>
                            In Entra
                          </Badge>
                        ) : m.entraStatus === "awaiting-entra" ? (
                          <Badge variant="secondary" title={m.memberName ? `Linked to ${m.memberName}` : "Member exists"}>
                            Awaiting
                          </Badge>
                        ) : (
                          <Badge variant="outline">Not synced</Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{m.eeCode || "—"}</TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={detail !== null} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{detail?.name}</DialogTitle>
            <DialogDescription>
              Onboarding checklist
              {detail?.doc?.sheet && ` — ${detail.doc.sheet} row ${detail.doc.rowIndex}`}
            </DialogDescription>
          </DialogHeader>
          {detail?.doc && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm border rounded-md p-3 bg-muted/40">
                <span>
                  Entra:{" "}
                  {detail.doc.entraStatus === "confirmed" ? (
                    <b>confirmed</b>
                  ) : detail.doc.entraStatus === "awaiting-entra" ? (
                    <b>awaiting account</b>
                  ) : (
                    <b>not synced</b>
                  )}
                </span>
                {detail.doc.memberName && (
                  <span>
                    Member: <b>{detail.doc.memberName}</b>
                    {detail.doc.linkMatchedBy && (
                      <span className="text-muted-foreground"> (matched by {detail.doc.linkMatchedBy})</span>
                    )}
                  </span>
                )}
                {detail.doc.email && <span>Email: <b>{detail.doc.email}</b></span>}
                {detail.doc.phone && <span>Phone: <b>{detail.doc.phone}</b></span>}
              </div>
              <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
                {Object.entries(detail.doc.dates ?? {})
                  .filter(([, v]) => v)
                  .map(([k, v]) => (
                    <span key={k}>
                      <span className="text-muted-foreground capitalize">{k.replace(/([A-Z])/g, " $1")}:</span>{" "}
                      <span className="font-medium">{v}</span>
                    </span>
                  ))}
              </div>
              {(detail.doc.itNeeds || detail.doc.vehicleNeeds || detail.doc.tshirtSize || detail.doc.gloveSize || detail.doc.translator) && (
                <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm border rounded-md p-3 bg-muted/40">
                  {detail.doc.tshirtSize && <span>T-Shirt: <b>{detail.doc.tshirtSize}</b></span>}
                  {detail.doc.gloveSize && <span>Gloves: <b>{detail.doc.gloveSize}</b></span>}
                  {detail.doc.translator && <span>Translator: <b>{detail.doc.translator}</b></span>}
                  {detail.doc.itNeeds && <span>IT: <b>{detail.doc.itNeeds}</b></span>}
                  {detail.doc.vehicleNeeds && <span>Vehicle: <b>{detail.doc.vehicleNeeds}</b></span>}
                </div>
              )}
              {phases.map((p) => {
                const steps = Object.entries(detail.doc!.checklist).filter(([, s]) => s.phase === p.key);
                if (!steps.length) return null;
                return (
                  <div key={p.key}>
                    <h3 className="text-sm font-semibold mb-2">{p.label}</h3>
                    <div className="grid sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
                      {steps.map(([k, s]) => (
                        <div key={k} className="flex items-center gap-2">
                          {s.done ? (
                            <CheckCircle2 className="h-4 w-4 text-green-600 shrink-0" />
                          ) : (
                            <Circle className={`h-4 w-4 shrink-0 ${s.gate ? "text-destructive" : "text-muted-foreground"}`} />
                          )}
                          <span className={s.done ? "text-muted-foreground" : ""}>
                            {prettyStep(k)}
                            {s.value && s.value.toLowerCase() !== "y" && (
                              <span className="text-muted-foreground"> ({s.value})</span>
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
