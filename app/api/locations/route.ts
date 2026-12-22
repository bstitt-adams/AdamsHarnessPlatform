import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ApiAuthError, authErrorResponse, requireAdmin, requireUser } from "@/lib/auth/server-auth";
import { adminDb } from "@/lib/firebase-admin";
import { Timestamp } from "@/lib/db/admin-shim";
import { httpErrorResponse, serializeDoc } from "@/lib/adams-harness/server-store";
import { COLLECTIONS, type OfficeLocationDoc } from "@/lib/schema";
import { addressForGeocode, geocodeAddress } from "@/lib/geocode";

const locationInput = z.strictObject({
  name: z.string().trim().min(1).max(200),
  locationType: z.enum(["office", "warehouse", "jobsite", "prefab", "healthcare", "other"]),
  addressLine1: z.string().trim().max(200).default(""),
  addressLine2: z.string().trim().max(200).default(""),
  city: z.string().trim().max(120).default(""),
  state: z.string().trim().max(60).default(""),
  postalCode: z.string().trim().max(20).default(""),
  phone: z.string().trim().max(60).default(""),
  contactName: z.string().trim().max(160).default(""),
  contactPhone: z.string().trim().max(60).default(""),
  status: z.enum(["active", "planned", "inactive"]).default("active"),
  notes: z.string().trim().max(2000).default(""),
  lat: z.number().finite().min(-90).max(90).optional(),
  lng: z.number().finite().min(-180).max(180).optional(),
  geocode: z.boolean().default(false),
});

export async function GET(request: NextRequest) {
  try {
    await requireUser(request);
    if (!adminDb) return NextResponse.json({ error: "Database service unavailable" }, { status: 503 });
    const snap = await adminDb.collection(COLLECTIONS.OFFICE_LOCATIONS).get();
    const locations = snap.docs
      .sort((a, b) => String(a.data().name || "").localeCompare(String(b.data().name || "")))
      .map((d) => serializeDoc({ id: d.id, ...d.data() }));
    return NextResponse.json({ locations });
  } catch (error) {
    if (error instanceof ApiAuthError) return authErrorResponse(error);
    const http = httpErrorResponse(error);
    if (http) return http;
    console.error("Locations list error:", error);
    return NextResponse.json({ error: "Unable to load locations" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAdmin(request);
    if (!adminDb) return NextResponse.json({ error: "Database service unavailable" }, { status: 503 });
    const parsed = locationInput.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid location data" }, { status: 400 });
    }
    const input = parsed.data;
    let lat = input.lat;
    let lng = input.lng;
    let geocodedAt: OfficeLocationDoc["geocodedAt"];
    let geocodedAddress: string | undefined;
    if ((input.geocode || lat === undefined) && (lat === undefined || lng === undefined)) {
      const result = await geocodeAddress(addressForGeocode(input));
      if (result) {
        lat = result.lat;
        lng = result.lng;
        geocodedAt = Timestamp.now() as unknown as OfficeLocationDoc["geocodedAt"];
        geocodedAddress = result.displayName;
      }
    }
    const now = Timestamp.now() as unknown as OfficeLocationDoc["createdAt"];
    const ref = adminDb.collection(COLLECTIONS.OFFICE_LOCATIONS).doc();
    const { geocode: _geocode, ...fields } = input;
    const doc: Omit<OfficeLocationDoc, "id"> = {
      ...fields,
      ...(lat !== undefined && lng !== undefined ? { lat, lng } : {}),
      ...(geocodedAt ? { geocodedAt } : {}),
      createdAt: now,
      updatedAt: now,
    };
    await ref.set(doc);
    return NextResponse.json(
      { location: serializeDoc({ id: ref.id, ...doc }), geocodedAddress },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof ApiAuthError) return authErrorResponse(error);
    const http = httpErrorResponse(error);
    if (http) return http;
    console.error("Location create error:", error);
    return NextResponse.json({ error: "Unable to create location" }, { status: 500 });
  }
}
