"use client";

import { useCallback, useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { CheckCircle2, Glasses, Loader2, RefreshCw, ShieldOff, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { adamsFetchJson } from "@/lib/adams-harness/client-api";

interface Settings {
  enabled: boolean;
  maxAcu: number;
  dailySessionCap: number;
  repo: string;
  devinOrgId: string;
}

interface Device {
  id: string;
  name: string;
  kind: "blade" | "g2";
  ownerEmail: string;
  status: "active" | "revoked";
  createdAtMs: number;
  expiresAtMs: number;
  lastSeenAtMs: number;
}

interface WearableEvent {
  id: string;
  action: string;
  deviceKind?: string;
  agent?: string;
  createdAtMs: number;
}

interface AdminData {
  settings: Settings;
  devices: Device[];
  events: WearableEvent[];
  ready: { devin: boolean; hermes: boolean; speech: boolean };
}

interface Pairing {
  code: string;
  qr: string;
  expiresAtMs: number;
}

const when = (ms: number) => new Date(ms).toLocaleString("en-US");

function post<T>(body: unknown) {
  return adamsFetchJson<T>("/api/admin/wearables", { method: "POST", body: JSON.stringify(body) });
}

function Ready({ ok, label }: { ok: boolean; label: string }) {
  const Icon = ok ? CheckCircle2 : XCircle;
  return (
    <span className="flex items-center gap-1.5 text-sm">
      <Icon className={ok ? "h-4 w-4 text-green-600" : "h-4 w-4 text-destructive"} />
      {label}
    </span>
  );
}

export default function WearablesAdminPage() {
  const [data, setData] = useState<AdminData | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [devinKey, setDevinKey] = useState("");
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(
    () =>
      adamsFetchJson<AdminData>("/api/admin/wearables")
        .then((next) => {
          setData(next);
          setDraft(next.settings);
        })
        .catch((error) => {
          toast.error(error instanceof Error ? error.message : "Failed to load wearables");
        }),
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  // The pairing code is short-lived; tick so it disappears when it expires.
  useEffect(() => {
    if (!pairing) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [pairing]);

  const run = async (key: string, action: () => Promise<void>, done: string) => {
    setBusy(key);
    try {
      await action();
      toast.success(done);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Request failed");
    } finally {
      setBusy(null);
    }
  };

  if (!data || !draft) {
    return (
      <div className="flex items-center gap-2 p-6 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading…
      </div>
    );
  }

  const secondsLeft = pairing ? Math.max(0, Math.round((pairing.expiresAtMs - now) / 1000)) : 0;
  const dirty = JSON.stringify(draft) !== JSON.stringify(data.settings);

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <Glasses className="h-6 w-6" /> Wearables
          </h1>
          <p className="text-sm text-muted-foreground">
            Smart glasses that can read, answer and start Devin and Hermes work.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw className="mr-2 h-4 w-4" /> Refresh
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Access</CardTitle>
          <CardDescription>
            Turning this off blocks every paired device immediately. Paired glasses can start paid agent sessions.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-3">
            <Switch
              id="enabled"
              checked={draft.enabled}
              onCheckedChange={(enabled) => setDraft({ ...draft, enabled })}
            />
            <Label htmlFor="enabled">Wearables enabled</Label>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="maxAcu">ACU limit per Devin session</Label>
              <Input
                id="maxAcu"
                type="number"
                min={1}
                max={50}
                value={draft.maxAcu}
                onChange={(e) => setDraft({ ...draft, maxAcu: Number(e.target.value) })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="cap">Sessions started from glasses per day</Label>
              <Input
                id="cap"
                type="number"
                min={0}
                max={100}
                value={draft.dailySessionCap}
                onChange={(e) => setDraft({ ...draft, dailySessionCap: Number(e.target.value) })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="repo">Repository</Label>
              <Input id="repo" value={draft.repo} onChange={(e) => setDraft({ ...draft, repo: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="org">Devin organization ID</Label>
              <Input
                id="org"
                placeholder="org-…"
                value={draft.devinOrgId}
                onChange={(e) => setDraft({ ...draft, devinOrgId: e.target.value })}
              />
            </div>
          </div>
          <Button
            disabled={!dirty || busy === "settings"}
            onClick={() => run("settings", async () => void (await post({ action: "settings", settings: draft })), "Settings saved")}
          >
            Save settings
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Connections</CardTitle>
          <CardDescription>What the glasses can reach through this platform.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-6">
            <Ready ok={data.ready.devin} label="Devin API" />
            <Ready ok={data.ready.hermes} label="Hermes" />
            <Ready ok={data.ready.speech} label="Speech transcription" />
          </div>
          <div className="flex max-w-xl items-end gap-2">
            <div className="flex-1 space-y-1">
              <Label htmlFor="devinKey">Devin service user key</Label>
              <Input
                id="devinKey"
                type="password"
                autoComplete="off"
                placeholder="cog_…"
                value={devinKey}
                onChange={(e) => setDevinKey(e.target.value)}
              />
            </div>
            <Button
              variant="outline"
              disabled={!devinKey || busy === "key"}
              onClick={() =>
                run(
                  "key",
                  async () => {
                    await post({ action: "devinKey", apiKey: devinKey });
                    setDevinKey("");
                  },
                  "Devin key saved",
                )
              }
            >
              Save key
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Devices</CardTitle>
          <CardDescription>
            One active device of each kind. Pairing a replacement revokes the previous one.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Button
            disabled={!data.settings.enabled || busy === "pair"}
            onClick={() => run("pair", async () => setPairing(await post<Pairing>({ action: "pair" })), "Pairing code created")}
          >
            Pair a device
          </Button>
          {!data.settings.enabled && (
            <p className="text-sm text-muted-foreground">Enable wearables above before pairing.</p>
          )}
          {pairing && secondsLeft > 0 && (
            <div className="flex flex-wrap items-center gap-6 rounded-md border p-4">
              <div className="bg-white p-3">
                <QRCodeSVG value={pairing.qr} size={220} level="M" />
              </div>
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">
                  Blade: open PAIR and scan. G2: type the code in the Even app.
                </p>
                <p className="font-mono text-2xl tracking-widest">
                  {pairing.code.slice(0, 5)}-{pairing.code.slice(5)}
                </p>
                <p className="text-sm">Single use. Expires in {secondsLeft}s.</p>
              </div>
            </div>
          )}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Device</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Paired</TableHead>
                <TableHead>Last seen</TableHead>
                <TableHead>Expires</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.devices.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="text-muted-foreground">
                    No devices paired.
                  </TableCell>
                </TableRow>
              )}
              {data.devices.map((device) => (
                <TableRow key={device.id}>
                  <TableCell>
                    {device.name} <span className="text-muted-foreground">({device.kind})</span>
                  </TableCell>
                  <TableCell>
                    <Badge variant={device.status === "active" ? "default" : "destructive"}>{device.status}</Badge>
                  </TableCell>
                  <TableCell>{when(device.createdAtMs)}</TableCell>
                  <TableCell>{when(device.lastSeenAtMs)}</TableCell>
                  <TableCell>{when(device.expiresAtMs)}</TableCell>
                  <TableCell className="text-right">
                    {device.status === "active" && (
                      <Button
                        variant="destructive"
                        size="sm"
                        disabled={busy === device.id}
                        onClick={() =>
                          run(device.id, async () => void (await post({ action: "revoke", id: device.id })), "Device revoked")
                        }
                      >
                        <ShieldOff className="mr-2 h-4 w-4" /> Revoke
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recent activity</CardTitle>
          <CardDescription>The last 50 actions taken from glasses.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Agent</TableHead>
                <TableHead>Device</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.events.length === 0 && (
                <TableRow>
                  <TableCell colSpan={4} className="text-muted-foreground">
                    Nothing yet.
                  </TableCell>
                </TableRow>
              )}
              {data.events.map((event) => (
                <TableRow key={event.id}>
                  <TableCell>{when(event.createdAtMs)}</TableCell>
                  <TableCell>{event.action}</TableCell>
                  <TableCell>{event.agent ?? "—"}</TableCell>
                  <TableCell>{event.deviceKind ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
