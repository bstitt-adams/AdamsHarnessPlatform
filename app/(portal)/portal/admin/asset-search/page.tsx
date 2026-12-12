"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { auth, db } from "@/lib/firebase";
import { collection, getDocs } from "@/lib/db/client-shim";
import { COLLECTIONS, type TeamMemberDoc } from "@/lib/schema";
import { getEntraIdToken } from "@/lib/auth/entra-session";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { Link2, Loader2, Monitor, Search, Smartphone, Sparkles, Unlink } from "lucide-react";

type Provider = "jamf" | "ninjaOne";

interface RemoteRow {
  remoteType: string;
  remoteId: string;
  displayName: string;
  serialNumber?: string;
  assetTag?: string;
  manufacturer?: string;
  model?: string;
  status?: string;
  approvalStatus?: string;
  ownerUid?: string;
  ownerName?: string;
  ownerEmail?: string;
  lastContact?: string;
}
interface MemberStatus {
  status: "linked" | "matched" | "suggested" | "unmatched";
  memberId?: string;
  name?: string;
  email?: string;
  candidates?: { memberId: string; name: string; email: string; score: number; confidence: string; reason: string }[];
}
interface SearchResult {
  remote: RemoteRow;
  assetLink: { assetId: string; assetName: string; status: string } | null;
  member: MemberStatus;
}
interface Recommendation {
  memberId: string;
  name: string;
  email: string;
  confidence: "high" | "medium" | "low";
  reason: string;
  heuristicScore: number;
}

const CONF_COLOR: Record<string, string> = {
  high: "text-green-600",
  medium: "text-amber-600",
  low: "text-muted-foreground",
};

export default function AssetSearchPage() {
  const [provider, setProvider] = useState<Provider>("jamf");
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [matchDialog, setMatchDialog] = useState<{ row: SearchResult; recs: Recommendation[] | null; aiPowered: boolean; error?: string } | null>(null);
  const [members, setMembers] = useState<(TeamMemberDoc & { id: string })[]>([]);
  const [memberPick, setMemberPick] = useState("");
  const [linking, setLinking] = useState(false);

  const authedFetch = useCallback(async (url: string, init?: RequestInit) => {
    let token = await auth?.currentUser?.getIdToken();
    if (!token) token = (await getEntraIdToken()) ?? undefined;
    if (!token) throw new Error("Not signed in");
    return fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  }, []);

  const search = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authedFetch(`/api/admin/asset-integrations/search?provider=${provider}&q=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Search failed");
      setResults(data.results);
      setTotal(data.total);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Search failed");
      setResults(null);
    } finally {
      setLoading(false);
    }
  }, [authedFetch, provider, q]);

  useEffect(() => {
    search();
    getDocs(collection(db, COLLECTIONS.TEAM_MEMBERS)).then((snap) =>
      setMembers(snap.docs.map((d) => ({ ...(d.data() as TeamMemberDoc), id: d.id }))),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider]);

  const openMatch = useCallback(
    async (row: SearchResult) => {
      setMatchDialog({ row, recs: null, aiPowered: false });
      setMemberPick("");
      try {
        const res = await authedFetch("/api/admin/asset-integrations/match", {
          method: "POST",
          body: JSON.stringify({ action: "recommend", provider, remoteType: row.remote.remoteType, remoteId: row.remote.remoteId }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Recommendations failed");
        setMatchDialog({ row, recs: data.recommendations, aiPowered: data.aiPowered });
      } catch (e) {
        setMatchDialog({ row, recs: [], aiPowered: false, error: e instanceof Error ? e.message : "Failed" });
      }
    },
    [authedFetch, provider],
  );

  const link = useCallback(
    async (memberId: string) => {
      if (!matchDialog) return;
      setLinking(true);
      try {
        const res = await authedFetch("/api/admin/asset-integrations/match", {
          method: "POST",
          body: JSON.stringify({ action: "link", provider, remoteType: matchDialog.row.remote.remoteType, remoteId: matchDialog.row.remote.remoteId, teamMemberId: memberId }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Link failed");
        toast.success(`Linked ${data.linked.name}${data.assetsAssigned ? ` — assigned ${data.assetsAssigned} asset(s)` : ""}`);
        setMatchDialog(null);
        await search();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Link failed");
      } finally {
        setLinking(false);
      }
    },
    [authedFetch, provider, matchDialog, search],
  );

  const memberLabel = useCallback((m: TeamMemberDoc & { id: string }) => {
    return `${m.firstName} ${m.lastName}`.trim() + (m.emailPrimary ? ` — ${m.emailPrimary}` : "");
  }, []);

  const sortedMembers = useMemo(
    () => [...members].sort((a, b) => `${a.lastName}${a.firstName}`.localeCompare(`${b.lastName}${b.firstName}`)),
    [members],
  );

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Monitor className="h-6 w-6" /> MDM Asset Search
        </h1>
        <p className="text-sm text-muted-foreground">
          Search live Jamf Pro and NinjaOne inventory, and link device owners to Team Members.
        </p>
      </div>

      <Tabs value={provider} onValueChange={(v) => { setProvider(v as Provider); setResults(null); }}>
        <TabsList>
          <TabsTrigger value="jamf">Jamf Pro</TabsTrigger>
          <TabsTrigger value="ninjaOne">NinjaOne</TabsTrigger>
        </TabsList>
      </Tabs>

      <div className="flex gap-2">
        <Input
          placeholder="Search name, serial, model, owner…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && search()}
          className="max-w-md"
        />
        <Button onClick={search} disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Search className="h-4 w-4 mr-1" />}
          Search
        </Button>
      </div>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Device</TableHead>
                <TableHead>Serial / Tag</TableHead>
                <TableHead>Model</TableHead>
                <TableHead>Owner</TableHead>
                <TableHead>Asset</TableHead>
                <TableHead>Team Member</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {results === null ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                    {loading ? <><Loader2 className="h-5 w-5 animate-spin inline mr-2" />Searching {provider === "jamf" ? "Jamf" : "NinjaOne"}…</> : "Run a search to load remote inventory."}
                  </TableCell>
                </TableRow>
              ) : results.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                    No records match{q ? ` "${q}"` : ""} ({total} remote records scanned).
                  </TableCell>
                </TableRow>
              ) : (
                results.map((r) => (
                  <TableRow key={`${r.remote.remoteType}:${r.remote.remoteId}`}>
                    <TableCell className="font-medium">
                      <div className="flex items-center gap-2">
                        {r.remote.remoteType === "jamfMobile" ? <Smartphone className="h-4 w-4 text-muted-foreground" /> : <Monitor className="h-4 w-4 text-muted-foreground" />}
                        <div>
                          {r.remote.displayName}
                          <div className="text-xs text-muted-foreground">{r.remote.remoteType}</div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>{r.remote.serialNumber || r.remote.assetTag || "—"}</TableCell>
                    <TableCell>{[r.remote.manufacturer, r.remote.model].filter(Boolean).join(" ") || "—"}</TableCell>
                    <TableCell>
                      {r.remote.ownerName || r.remote.ownerEmail ? (
                        <div>
                          <div>{r.remote.ownerName || "—"}</div>
                          <div className="text-xs text-muted-foreground">{r.remote.ownerEmail}</div>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">Unassigned</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {r.assetLink ? (
                        <Badge variant="outline">{r.assetLink.assetName}</Badge>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {r.member.status === "linked" || r.member.status === "matched" ? (
                        <Badge variant={r.member.status === "linked" ? "default" : "secondary"}>{r.member.name}</Badge>
                      ) : r.member.status === "suggested" ? (
                        <Badge variant="outline" className="border-amber-500 text-amber-600">
                          {r.member.candidates?.[0]?.name ?? "suggested"}?
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Button size="sm" variant="ghost" onClick={() => openMatch(r)} title="AI member match">
                        <Sparkles className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={matchDialog !== null} onOpenChange={(o) => !o && setMatchDialog(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="h-5 w-5" /> Link Owner → Team Member
            </DialogTitle>
            <DialogDescription>
              {matchDialog?.row.remote.displayName} — owner:{" "}
              {matchDialog?.row.remote.ownerName || matchDialog?.row.remote.ownerEmail || "none recorded"}
            </DialogDescription>
          </DialogHeader>

          {matchDialog && !matchDialog.recs && !matchDialog.error && (
            <div className="py-6 text-center text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin inline mr-2" /> Generating recommendations…
            </div>
          )}
          {matchDialog?.error && <div className="py-4 text-sm text-destructive">{matchDialog.error}</div>}

          {matchDialog?.recs && (
            <div className="space-y-4">
              <div>
                <Label className="text-xs text-muted-foreground uppercase tracking-wide">
                  {matchDialog.aiPowered ? "AI Recommendations" : "Suggested Matches (name similarity)"}
                </Label>
                {matchDialog.recs.length === 0 ? (
                  <p className="text-sm text-muted-foreground mt-2">No plausible matches found — pick a member manually below.</p>
                ) : (
                  <div className="mt-2 space-y-2">
                    {matchDialog.recs.map((r) => (
                      <div key={r.memberId} className="flex items-center justify-between gap-3 border rounded-md p-3">
                        <div>
                          <div className="font-medium flex items-center gap-2">
                            {r.name}
                            <span className={`text-xs font-semibold uppercase ${CONF_COLOR[r.confidence]}`}>{r.confidence}</span>
                          </div>
                          <div className="text-xs text-muted-foreground">{r.email}</div>
                          <div className="text-xs text-muted-foreground mt-1">{r.reason}</div>
                        </div>
                        <Button size="sm" onClick={() => link(r.memberId)} disabled={linking}>
                          {linking ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4 mr-1" />}
                          Link
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <Label className="text-xs text-muted-foreground uppercase tracking-wide">Or choose manually</Label>
                <div className="flex gap-2 mt-2">
                  <select
                    className="flex-1 h-9 rounded-md border bg-background px-3 text-sm"
                    value={memberPick}
                    onChange={(e) => setMemberPick(e.target.value)}
                  >
                    <option value="">Select a team member…</option>
                    {sortedMembers.map((m) => (
                      <option key={m.id} value={m.id}>{memberLabel(m)}</option>
                    ))}
                  </select>
                  <Button size="sm" disabled={!memberPick || linking} onClick={() => link(memberPick)}>
                    Link
                  </Button>
                </div>
              </div>

              {(matchDialog.row.member.status === "linked" || matchDialog.row.member.status === "matched") && matchDialog.row.member.memberId && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    setLinking(true);
                    try {
                      const res = await authedFetch("/api/admin/asset-integrations/match", {
                        method: "POST",
                        body: JSON.stringify({ action: "unlink", provider, teamMemberId: matchDialog.row.member.memberId }),
                      });
                      const data = await res.json();
                      if (!res.ok) throw new Error(data.error || "Unlink failed");
                      toast.success("Unlinked");
                      setMatchDialog(null);
                      await search();
                    } catch (e) {
                      toast.error(e instanceof Error ? e.message : "Unlink failed");
                    } finally {
                      setLinking(false);
                    }
                  }}
                  disabled={linking}
                >
                  <Unlink className="h-4 w-4 mr-1" /> Remove link ({matchDialog.row.member.name})
                </Button>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
