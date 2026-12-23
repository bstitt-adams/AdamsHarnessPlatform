"use client";

import { useEffect, useState } from "react";
import "leaflet/dist/leaflet.css";

export interface MapLocation {
  id: string;
  name: string;
  locationType: string;
  status?: string;
  lat?: number;
  lng?: number;
  /** Pre-rendered popup body (plain text/HTML-safe React rendered into a div). */
  popup?: React.ReactNode;
}

const TYPE_COLORS: Record<string, string> = {
  jobsite: "#d97706",
  office: "#2563eb",
  warehouse: "#7c3aed",
  prefab: "#0d9488",
  healthcare: "#16a34a",
  other: "#52525b",
};

export function locationMarkerColor(type: string): string {
  return TYPE_COLORS[type] ?? TYPE_COLORS.other;
}

/**
 * Jobsite/locations map — client-only leaflet render (no SSR; tiles from OSM).
 * `focusId` flies the map to that marker and opens its popup.
 */
export function JobsiteMapView({
  locations,
  focusId,
  heightClass = "h-[560px]",
}: {
  locations: MapLocation[];
  focusId?: string | null;
  heightClass?: string;
}) {
  const [MapInner, setMapInner] = useState<React.ComponentType<{
    locations: MapLocation[];
    focusId?: string | null;
  }> | null>(null);

  useEffect(() => {
    Promise.all([import("react-leaflet"), import("leaflet")]).then(([rl, L]) => {
      const { MapContainer, TileLayer, Marker, Popup, useMap } = rl;

      const icons = new Map<string, InstanceType<typeof L.DivIcon>>();
      const iconFor = (type: string) => {
        const color = locationMarkerColor(type);
        let icon = icons.get(color);
        if (!icon) {
          icon = new L.DivIcon({
            className: "",
            html: `<div style="width:22px;height:22px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.45)"></div>`,
            iconSize: [22, 22],
            iconAnchor: [11, 11],
            popupAnchor: [0, -12],
          });
          icons.set(color, icon);
        }
        return icon;
      };

      function FocusController({ target }: { target?: MapLocation | null }) {
        const map = useMap();
        useEffect(() => {
          if (target?.lat !== undefined && target?.lng !== undefined) {
            map.flyTo([target.lat, target.lng], Math.max(map.getZoom(), 13), { duration: 0.8 });
          }
        }, [map, target]);
        return null;
      }

      function Inner({ locations, focusId }: { locations: MapLocation[]; focusId?: string | null }) {
        const pts = locations.filter((l) => typeof l.lat === "number" && typeof l.lng === "number");
        const focus = pts.find((l) => l.id === focusId) ?? null;
        const center: [number, number] = pts.length ? [pts[0].lat!, pts[0].lng!] : [35.7, -81.0];
        return (
          <MapContainer center={center} zoom={pts.length > 1 ? 7 : 10} className="h-full w-full" scrollWheelZoom>
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            <FocusController target={focus} />
            {pts.map((loc) => (
              <Marker key={loc.id} position={[loc.lat!, loc.lng!]} icon={iconFor(loc.locationType)}>
                <Popup autoPan>{loc.popup}</Popup>
              </Marker>
            ))}
          </MapContainer>
        );
      }
      setMapInner(() => Inner);
    });
  }, []);

  if (!MapInner) {
    return (
      <div className={`${heightClass} w-full rounded-lg bg-muted flex items-center justify-center text-muted-foreground`}>
        Loading map…
      </div>
    );
  }
  return (
    <div className={`${heightClass} w-full rounded-lg overflow-hidden relative z-0`}>
      <MapInner locations={locations} focusId={focusId} />
    </div>
  );
}
