"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Building2,
  Crosshair,
  Loader2,
  MapPin,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  User,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { adamsFetchJson } from "@/lib/adams-harness/client-api";
import { useUserProfile } from "@/contexts/user-profile-context";
import { JobsiteMapView, locationMarkerColor, type MapLocation } from "@/components/portal/jobsite-map-view";

interface LocationRow {
  id: string;
  name: string;
  locationType: string;
  status?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  phone?: string;
  contactName?: string;
  contactPhone?: string;
  notes?: string;
  lat?: number;
  lng?: number;
}

const LOCATION_TYPES = ["jobsite", "office", "warehouse", "prefab", "healthcare", "other"] as const;
const STATUSES = ["active", "planned", "inactive"] as const;

const EMPTY_FORM = {
  name: "",
  locationType: "jobsite",
  status: "active",
  addressLine1: "",
  addressLine2: "",
  city: "",
  state: "NC",
  postalCode: "",
  phone: "",
  contactName: "",
  contactPhone: "",
  notes: "",
  lat: "",
  lng: "",
  geocode: true,
};

type FormState = typeof EMPTY_FORM;

function addressOf(l: LocationRow): string {
  return [l.addressLine1, l.addressLine2, [l.city, l.state].filter(Boolean).join(", "), l.postalCode]
    .filter(Boolean)
    .join(" ");
}

function PopupBody({ loc }: { loc: LocationRow }) {
  return (
    <div className="min-w-[220px] max-w-[280px] text-sm">
      <div className="font-semibold text-base leading-tight">{loc.name}</div>
      <div className="flex items-center gap-1.5 mt-1">
        <span
          className="inline-block w-2.5 h-2.5 rounded-full"
          style={{ background: locationMarkerColor(loc.locationType) }}
        />
        <span className="capitalize text-xs text-muted-foreground">{loc.locationType}</span>
        {loc.status && (
          <span
            className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full capitalize ${
              loc.status === "active"
                ? "bg-green-100 text-green-800"
                : loc.status === "planned"
                  ? "bg-amber-100 text-amber-800"
                  : "bg-zinc-200 text-zinc-600"
            }`}
          >
            {loc.status}
          </span>
        )}
      </div>
      {addressOf(loc) && <div className="mt-2 text-xs leading-snug">{addressOf(loc)}</div>}
      {(loc.contactName || loc.contactPhone) && (
        <div className="mt-2 pt-2 border-t text-xs space-y-0.5">
          {loc.contactName && <div>Contact: {loc.contactName}</div>}
          {loc.contactPhone && <div>{loc.contactPhone}</div>}
        </div>
      )}
      {loc.phone && <div className="text-xs mt-1">Phone: {loc.phone}</div>}
      {loc.notes && <div className="mt-2 pt-2 border-t text-xs text-muted-foreground line-clamp-3">{loc.notes}</div>}
      {loc.lat !== undefined && loc.lng !== undefined && (
        <div className="mt-1 text-[10px] text-muted-foreground">
          {loc.lat.toFixed(5)}, {loc.lng.toFixed(5)}
        </div>
      )}
    </div>
  );
}

export default function JobsiteMapPage() {
  const { profile, isLoading: profileLoading, isAuthenticated } = useUserProfile();
  const isAdmin = profile?.role === "admin" || profile?.role === "superadmin";
  const [locations, setLocations] = useState<LocationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<LocationRow | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adamsFetchJson<{ locations: LocationRow[] }>("/api/locations");
      setLocations(data.locations ?? []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load locations");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!profileLoading && isAuthenticated) void load();
  }, [profileLoading, isAuthenticated, load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return locations.filter((l) => {
      if (typeFilter !== "all" && l.locationType !== typeFilter) return false;
      if (!q) return true;
      return [l.name, l.city, l.state, l.addressLine1, l.contactName]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [locations, typeFilter, query]);

  const mapped = filtered.filter((l) => l.lat !== undefined && l.lng !== undefined);
  const mapLocations: MapLocation[] = mapped.map((l) => ({ ...l, popup: <PopupBody loc={l} /> }));
  const counts = useMemo(() => {
    const byType = new Map<string, number>();
    for (const l of locations) byType.set(l.locationType, (byType.get(l.locationType) ?? 0) + 1);
    return byType;
  }, [locations]);

  function openAdd() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setDialogOpen(true);
  }

  function openEdit(loc: LocationRow) {
    setEditing(loc);
    setForm({
      name: loc.name ?? "",
      locationType: (loc.locationType as FormState["locationType"]) || "jobsite",
      status: (loc.status as FormState["status"]) || "active",
      addressLine1: loc.addressLine1 ?? "",
      addressLine2: loc.addressLine2 ?? "",
      city: loc.city ?? "",
      state: loc.state ?? "",
      postalCode: loc.postalCode ?? "",
      phone: loc.phone ?? "",
      contactName: loc.contactName ?? "",
      contactPhone: loc.contactPhone ?? "",
      notes: loc.notes ?? "",
      lat: loc.lat !== undefined ? String(loc.lat) : "",
      lng: loc.lng !== undefined ? String(loc.lng) : "",
      geocode: false,
    });
    setDialogOpen(true);
  }

  async function save() {
    if (!form.name.trim()) {
      toast.error("Name is required");
      return;
    }
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        name: form.name.trim(),
        locationType: form.locationType,
        status: form.status,
        addressLine1: form.addressLine1.trim(),
        addressLine2: form.addressLine2.trim(),
        city: form.city.trim(),
        state: form.state.trim(),
        postalCode: form.postalCode.trim(),
        phone: form.phone.trim(),
        contactName: form.contactName.trim(),
        contactPhone: form.contactPhone.trim(),
        notes: form.notes.trim(),
      };
      const lat = form.lat.trim() ? Number(form.lat) : undefined;
      const lng = form.lng.trim() ? Number(form.lng) : undefined;
      if (lat !== undefined && Number.isFinite(lat)) body.lat = lat;
      if (lng !== undefined && Number.isFinite(lng)) body.lng = lng;
      if (editing) {
        if (form.geocode) body.geocode = true;
        const res = await adamsFetchJson<{ location: LocationRow }>(`/api/locations/${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        });
        setLocations((prev) => prev.map((l) => (l.id === editing.id ? res.location : l)));
        toast.success("Location updated");
      } else {
        body.geocode = form.geocode;
        const res = await adamsFetchJson<{ location: LocationRow }>("/api/locations", {
          method: "POST",
          body: JSON.stringify(body),
        });
        setLocations((prev) => [...prev, res.location]);
        toast.success(
          res.location.lat !== undefined
            ? "Location added and placed on the map"
            : "Location added — no map position (address not geocoded)",
        );
      }
      setDialogOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function geocodeOne(loc: LocationRow) {
    setBusyId(loc.id);
    try {
      const res = await adamsFetchJson<{ location: LocationRow }>(`/api/locations/${loc.id}`, {
        method: "PATCH",
        body: JSON.stringify({ geocode: true }),
      });
      setLocations((prev) => prev.map((l) => (l.id === loc.id ? res.location : l)));
      setFocusId(loc.id);
      toast.success(`Mapped ${loc.name}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Geocode failed");
    } finally {
      setBusyId(null);
    }
  }

  async function remove(loc: LocationRow) {
    if (!window.confirm(`Delete "${loc.name}"? This cannot be undone.`)) return;
    setBusyId(loc.id);
    try {
      await adamsFetchJson(`/api/locations/${loc.id}`, { method: "DELETE" });
      setLocations((prev) => prev.filter((l) => l.id !== loc.id));
      toast.success("Location deleted");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Delete failed");
    } finally {
      setBusyId(null);
    }
  }

  if (profileLoading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-4 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <MapPin className="h-6 w-6 text-primary" />
            Jobsite Map
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {locations.length} locations · {locations.filter((l) => l.lat !== undefined).length} mapped
            {counts.get("jobsite") ? ` · ${counts.get("jobsite")} jobsites` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          {isAdmin && (
            <Button size="sm" onClick={openAdd}>
              <Plus className="h-4 w-4 mr-1.5" />
              Add location
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            <JobsiteMapView locations={mapLocations} focusId={focusId} />
          </CardContent>
          <div className="flex flex-wrap items-center gap-3 px-4 py-2 border-t text-xs text-muted-foreground">
            {LOCATION_TYPES.filter((t) => counts.has(t)).map((t) => (
              <span key={t} className="flex items-center gap-1.5 capitalize">
                <span className="w-2.5 h-2.5 rounded-full" style={{ background: locationMarkerColor(t) }} />
                {t} ({counts.get(t)})
              </span>
            ))}
          </div>
        </Card>

        <Card className="flex flex-col max-h-[640px]">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Locations</CardTitle>
            <CardDescription>Click a row to fly to it on the map</CardDescription>
            <div className="flex gap-2 pt-1">
              <div className="relative flex-1">
                <Search className="absolute left-2 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  placeholder="Search…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="pl-7 h-8 text-sm"
                />
              </div>
              <Select value={typeFilter} onValueChange={setTypeFilter}>
                <SelectTrigger className="w-[110px] h-8 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All types</SelectItem>
                  {LOCATION_TYPES.map((t) => (
                    <SelectItem key={t} value={t} className="capitalize">
                      {t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </CardHeader>
          <CardContent className="flex-1 overflow-y-auto pt-0 space-y-1.5">
            {loading ? (
              <div className="flex items-center justify-center py-10 text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            ) : filtered.length === 0 ? (
              <div className="py-10 text-center text-sm text-muted-foreground">No locations match.</div>
            ) : (
              filtered.map((loc) => {
                const hasCoords = loc.lat !== undefined && loc.lng !== undefined;
                return (
                  <button
                    key={loc.id}
                    type="button"
                    onClick={() => hasCoords && setFocusId(loc.id)}
                    className={`w-full text-left rounded-md border p-2.5 transition-colors ${
                      focusId === loc.id ? "border-primary bg-primary/5" : "hover:bg-muted/50"
                    } ${hasCoords ? "" : "opacity-75"}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ background: locationMarkerColor(loc.locationType) }}
                          />
                          <span className="font-medium text-sm truncate">{loc.name}</span>
                        </div>
                        <div className="text-xs text-muted-foreground mt-0.5 truncate">
                          {[loc.city, loc.state].filter(Boolean).join(", ") || addressOf(loc) || "No address"}
                        </div>
                        <div className="flex items-center gap-1.5 mt-1">
                          <Badge variant="outline" className="text-[10px] capitalize px-1.5 py-0">
                            {loc.locationType}
                          </Badge>
                          {loc.status && loc.status !== "active" && (
                            <Badge variant="secondary" className="text-[10px] capitalize px-1.5 py-0">
                              {loc.status}
                            </Badge>
                          )}
                          {!hasCoords && (
                            <span className="text-[10px] text-amber-600 font-medium">not mapped</span>
                          )}
                        </div>
                      </div>
                      {isAdmin && (
                        <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                          {!hasCoords && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              title="Geocode address"
                              disabled={busyId === loc.id}
                              onClick={() => void geocodeOne(loc)}
                            >
                              {busyId === loc.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Crosshair className="h-3.5 w-3.5" />
                              )}
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            title="Edit"
                            onClick={() => openEdit(loc)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-destructive"
                            title="Delete"
                            disabled={busyId === loc.id}
                            onClick={() => void remove(loc)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5" />
              {editing ? `Edit ${editing.name}` : "Add location"}
            </DialogTitle>
            <DialogDescription>
              Addresses are geocoded automatically so the site appears on the map.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="grid gap-1.5">
              <Label htmlFor="jm-name">Name</Label>
              <Input
                id="jm-name"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Duke Energy Jobsite"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>Type</Label>
                <Select
                  value={form.locationType}
                  onValueChange={(v) => setForm((f) => ({ ...f, locationType: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LOCATION_TYPES.map((t) => (
                      <SelectItem key={t} value={t} className="capitalize">
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label>Status</Label>
                <Select value={form.status} onValueChange={(v) => setForm((f) => ({ ...f, status: v }))}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUSES.map((s) => (
                      <SelectItem key={s} value={s} className="capitalize">
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="jm-addr">Address</Label>
              <Input
                id="jm-addr"
                value={form.addressLine1}
                onChange={(e) => setForm((f) => ({ ...f, addressLine1: e.target.value }))}
                placeholder="4906 US 70"
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="jm-city">City</Label>
                <Input
                  id="jm-city"
                  value={form.city}
                  onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="jm-state">State</Label>
                <Input
                  id="jm-state"
                  value={form.state}
                  onChange={(e) => setForm((f) => ({ ...f, state: e.target.value }))}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="jm-zip">ZIP</Label>
                <Input
                  id="jm-zip"
                  value={form.postalCode}
                  onChange={(e) => setForm((f) => ({ ...f, postalCode: e.target.value }))}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="jm-contact" className="flex items-center gap-1">
                  <User className="h-3.5 w-3.5" /> Site contact
                </Label>
                <Input
                  id="jm-contact"
                  value={form.contactName}
                  onChange={(e) => setForm((f) => ({ ...f, contactName: e.target.value }))}
                  placeholder="Foreman name"
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="jm-cphone" className="flex items-center gap-1">
                  <Phone className="h-3.5 w-3.5" /> Contact phone
                </Label>
                <Input
                  id="jm-cphone"
                  value={form.contactPhone}
                  onChange={(e) => setForm((f) => ({ ...f, contactPhone: e.target.value }))}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="jm-lat">Latitude (optional)</Label>
                <Input
                  id="jm-lat"
                  value={form.lat}
                  onChange={(e) => setForm((f) => ({ ...f, lat: e.target.value }))}
                  placeholder="auto"
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="jm-lng">Longitude (optional)</Label>
                <Input
                  id="jm-lng"
                  value={form.lng}
                  onChange={(e) => setForm((f) => ({ ...f, lng: e.target.value }))}
                  placeholder="auto"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.geocode}
                onChange={(e) => setForm((f) => ({ ...f, geocode: e.target.checked }))}
                className="h-4 w-4 rounded border"
              />
              Geocode the address to place it on the map
            </label>
            <div className="grid gap-1.5">
              <Label htmlFor="jm-notes">Notes</Label>
              <Textarea
                id="jm-notes"
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                rows={2}
                placeholder="Gate code, site rules, delivery notes…"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={() => void save()} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
              {editing ? "Save changes" : "Add location"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
