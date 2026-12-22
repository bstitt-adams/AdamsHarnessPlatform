/**
 * Address → coordinates via OpenStreetMap Nominatim (same provider family as
 * the platform's Leaflet/OSM maps). Polite single-request usage only.
 */
export interface GeocodeResult {
  lat: number;
  lng: number;
  displayName: string;
}

export async function geocodeAddress(query: string): Promise<GeocodeResult | null> {
  const q = query.trim();
  if (!q) return null;
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=us&q=${encodeURIComponent(q)}`;
  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": "adams-platform/1.0 (admin@adams-electric.com)",
        "Accept-Language": "en",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (!response.ok) return null;
    const rows = (await response.json()) as { lat?: string; lon?: string; display_name?: string }[];
    const hit = rows?.[0];
    const lat = Number(hit?.lat);
    const lng = Number(hit?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return { lat, lng, displayName: String(hit?.display_name || "") };
  } catch {
    return null;
  }
}

export function addressForGeocode(parts: {
  addressLine1?: string;
  city?: string;
  state?: string;
  postalCode?: string;
}) {
  return [parts.addressLine1, parts.city, parts.state, parts.postalCode]
    .map((p) => String(p || "").trim())
    .filter(Boolean)
    .join(", ");
}
