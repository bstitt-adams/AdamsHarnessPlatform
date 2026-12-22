import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ApiAuthError, authErrorResponse, requireAdmin } from "@/lib/auth/server-auth";
import { adminDb } from "@/lib/firebase-admin";
import { Timestamp } from "@/lib/db/admin-shim";
import { httpErrorResponse, serializeDoc } from "@/lib/adams-harness/server-store";
import { COLLECTIONS } from "@/lib/schema";
import { addressForGeocode, geocodeAddress } from "@/lib/geocode";

type RouteContext = { params: Promise<{ id: string }> };

const patchInput = z.strictObject({
  name: z.string().trim().min(1).max(200).optional(),
  locationType: z.enum(["office", "warehouse", "jobsite", "prefab", "healthcare", "other"]).optional(),
  addressLine1: z.string().trim().max(200).optional(),
  addressLine2: z.string().trim().max(200).optional(),
  city: z.string().trim().max(120).optional(),
  state: z.string().trim().max(60).optional(),
  postalCode: z.string().trim().max(20).optional(),
  phone: z.string().trim().max(60).optional(),
  contactName: z.string().trim().max(160).optional(),
  contactPhone: z.string().trim().max(60).optional(),
  status: z.enum(["active", "planned", "inactive"]).optional(),
  notes: z.string().trim().max(2000).optional(),
  lat: z.number().finite().min(-90).max(90).optional(),
  lng: z.number().finite().min(-180).max(180).optional(),
  geocode: z.boolean().optional(),
});

async function loadLocation(id: string) {
  const ref = adminDb!.collection(COLLECTIONS.OFFICE_LOCATIONS).doc(id);
  const snap = await ref.get();
  if (!snap.exists) return null;
  return { ref, data: snap.data() as Record<string, unknown> };
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    await requireAdmin(request);
    if (!adminDb) return NextResponse.json({ error: "Database service unavailable" }, { status: 503 });
    const { id } = await context.params;
    const existing = await loadLocation(id);
    if (!existing) return NextResponse.json({ error: "Location not found" }, { status: 404 });
    const parsed = patchInput.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid location data" }, { status: 400 });
    }
    const input = parsed.data;
    const { geocode: wantGeocode, ...fields } = input;
    const update: Record<string, unknown> = { ...fields, updatedAt: Timestamp.now() };

    let geocodedAddress: string | undefined;
    const merged = { ...existing.data, ...fields } as {
      addressLine1?: string; city?: string; state?: string; postalCode?: string;
    };
    if (wantGeocode) {
      const result = await geocodeAddress(addressForGeocode(merged));
      if (!result) {
        return NextResponse.json({ error: "No geocode match for this address" }, { status: 422 });
      }
      update.lat = result.lat;
      update.lng = result.lng;
      update.geocodedAt = Timestamp.now();
      geocodedAddress = result.displayName;
    }

    await existing.ref.update(update);
    const fresh = await existing.ref.get();
    return NextResponse.json({ location: serializeDoc({ id, ...fresh.data() }), geocodedAddress });
  } catch (error) {
    if (error instanceof ApiAuthError) return authErrorResponse(error);
    const http = httpErrorResponse(error);
    if (http) return http;
    console.error("Location update error:", error);
    return NextResponse.json({ error: "Unable to update location" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    await requireAdmin(request);
    if (!adminDb) return NextResponse.json({ error: "Database service unavailable" }, { status: 503 });
    const { id } = await context.params;
    const existing = await loadLocation(id);
    if (!existing) return NextResponse.json({ error: "Location not found" }, { status: 404 });
    await existing.ref.delete();
    return NextResponse.json({ deleted: true });
  } catch (error) {
    if (error instanceof ApiAuthError) return authErrorResponse(error);
    const http = httpErrorResponse(error);
    if (http) return http;
    console.error("Location delete error:", error);
    return NextResponse.json({ error: "Unable to delete location" }, { status: 500 });
  }
}
