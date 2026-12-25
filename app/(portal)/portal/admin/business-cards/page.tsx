"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ExternalLink, IdCard, Loader2, RefreshCw, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { adamsFetchJson } from "@/lib/adams-harness/client-api";
import type { BusinessCard } from "@/lib/business-cards/card-rules";

type Row = Omit<BusinessCard, "photo"> & { hasPhoto: boolean };
type SyncStats = {
  rows: number;
  created: number;
  updated: number;
  unchanged: number;
  reactivated: number;
  deactivated: number;
  skipped: { row: number; reason: string }[];
};

export default function BusinessCardsAdminPage() {
  const [cards, setCards] = useState<Row[] | null>(null);
  const [origin, setOrigin] = useState("");
  const [search, setSearch] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [stats, setStats] = useState<SyncStats | null>(null);

  const load = useCallback(
    () =>
      adamsFetchJson<{ cards: Row[]; origin: string }>("/api/admin/business-cards")
        .then((data) => {
          setCards(data.cards);
          setOrigin(data.origin);
        })
        .catch((error) => {
          toast.error(error instanceof Error ? error.message : "Could not load business cards");
        }),
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const sync = async () => {
    setSyncing(true);
    try {
      const { stats: next } = await adamsFetchJson<{ stats: SyncStats }>("/api/admin/business-cards", { method: "POST" });
      setStats(next);
      toast.success(`Synced ${next.rows} rows from the BC tab`);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Sync failed");
    } finally {
      setSyncing(false);
    }
  };

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (cards ?? []).filter((c) => !q || `${c.firstName} ${c.lastName} ${c.title} ${c.email} ${c.city}`.toLowerCase().includes(q));
  }, [cards, search]);

  const active = (cards ?? []).filter((c) => c.status === "active");
  const total = (key: "views" | "saves" | "leads") => active.reduce((sum, c) => sum + (c[key] || 0), 0);

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <IdCard className="h-6 w-6" /> Business Cards
          </h1>
          <p className="text-sm text-muted-foreground">
            One digital card per row on the BC tab of the 2026 NEW HIRES workbook. The scheduled new-hire sync keeps them current.
          </p>
        </div>
        <Button onClick={() => void sync()} disabled={syncing}>
          {syncing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />} Sync from BC tab now
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ["Active cards", active.length],
          ["Views", total("views")],
          ["Contact saves", total("saves")],
          ["Contacts received", total("leads")],
        ].map(([label, value]) => (
          <Card key={label}>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="text-2xl font-bold">{value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {stats && (
        <Card>
          <CardHeader>
            <CardTitle>Last sync</CardTitle>
            <CardDescription>
              {stats.created} created, {stats.updated} updated, {stats.reactivated} switched back on, {stats.deactivated} switched off,{" "}
              {stats.unchanged} unchanged.
            </CardDescription>
          </CardHeader>
          {stats.skipped.length > 0 && (
            <CardContent>
              <p className="mb-2 text-sm font-medium">Rows that did not make a card</p>
              <ul className="space-y-1 text-sm text-muted-foreground">
                {stats.skipped.map((s) => (
                  <li key={s.row}>
                    Row {s.row}: {s.reason}
                  </li>
                ))}
              </ul>
            </CardContent>
          )}
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Cards</CardTitle>
          <CardDescription>
            Company details come from the sheet. Employees add their own photo, LinkedIn and links. Contacts a card collects are private to
            its owner; only the count shows here.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="relative max-w-sm">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input aria-label="Search cards" placeholder="Search name, title, email or city" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {cards === null ? (
            <p className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading…
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Title</TableHead>
                  <TableHead>Office</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Photo</TableHead>
                  <TableHead className="text-right">Views</TableHead>
                  <TableHead className="text-right">Saves</TableHead>
                  <TableHead className="text-right">Contacts</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={9} className="text-muted-foreground">
                      {cards.length === 0 ? "No cards yet. Run a sync to create them from the BC tab." : "No cards match that search."}
                    </TableCell>
                  </TableRow>
                )}
                {shown.map((card) => (
                  <TableRow key={card.id}>
                    <TableCell>
                      <div className="font-medium">
                        {card.firstName} {card.lastName}
                      </div>
                      <div className="text-xs text-muted-foreground">{card.email}</div>
                    </TableCell>
                    <TableCell>{card.title}</TableCell>
                    <TableCell>{[card.city, card.state].filter(Boolean).join(", ")}</TableCell>
                    <TableCell>
                      <Badge variant={card.status === "active" ? "default" : "secondary"}>{card.status}</Badge>
                    </TableCell>
                    <TableCell>{card.hasPhoto ? "Yes" : "—"}</TableCell>
                    <TableCell className="text-right">{card.views || 0}</TableCell>
                    <TableCell className="text-right">{card.saves || 0}</TableCell>
                    <TableCell className="text-right">{card.leads || 0}</TableCell>
                    <TableCell className="text-right">
                      {card.status === "active" && (
                        <Button variant="ghost" size="sm" asChild>
                          <a href={`${origin}/card/${card.id}`} target="_blank" rel="noopener noreferrer">
                            <ExternalLink className="mr-2 h-4 w-4" /> Open
                          </a>
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
