"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import "leaflet/dist/leaflet.css";

interface MapProject {
  id: string;
  slug: string;
  title: string;
  market: string;
  location?: string;
  lat?: number;
  lng?: number;
}

/** Projects map — client-only leaflet render (no SSR; tiles from OSM). */
export function ProjectsMap({ projects }: { projects: MapProject[] }) {
  const [MapInner, setMapInner] = useState<React.ComponentType<{ projects: MapProject[] }> | null>(null);

  useEffect(() => {
    // dynamic import so leaflet only loads client-side (it touches window)
    Promise.all([import("react-leaflet"), import("leaflet")]).then(([rl, L]) => {
      const { MapContainer, TileLayer, Marker, Popup } = rl;
      const icon = new L.Icon({
        iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
        iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
        shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
        iconSize: [25, 41],
        iconAnchor: [12, 41],
        popupAnchor: [1, -34],
        shadowSize: [41, 41],
      });
      function Inner({ projects }: { projects: MapProject[] }) {
        const pts = projects.filter((p) => typeof p.lat === "number" && typeof p.lng === "number");
        const center: [number, number] = pts.length ? [pts[0].lat!, pts[0].lng!] : [35.7, -81.0]; // SE US fallback
        return (
          <MapContainer center={center} zoom={pts.length > 1 ? 6 : 8} className="h-[520px] w-full rounded z-0" scrollWheelZoom>
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            {pts.map((p) => (
              <Marker key={p.id} position={[p.lat!, p.lng!]} icon={icon}>
                <Popup>
                  <div className="font-semibold">{p.title}</div>
                  <div className="text-xs capitalize">{p.market.replace("-", " ")}{p.location ? ` · ${p.location}` : ""}</div>
                  <Link href={`/project-portfolio/${p.slug}`} className="text-red-700 text-xs font-medium">
                    View project →
                  </Link>
                </Popup>
              </Marker>
            ))}
          </MapContainer>
        );
      }
      setMapInner(() => Inner);
    });
  }, []);

  if (!MapInner) {
    return <div className="h-[520px] w-full rounded bg-zinc-100 flex items-center justify-center text-zinc-500">Loading map…</div>;
  }
  return <MapInner projects={projects} />;
}
