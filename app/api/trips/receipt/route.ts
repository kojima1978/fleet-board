import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { fuelLevelEighths } from "@/lib/fuel-level";
import { isSameOriginRequest, readJsonBody } from "@/lib/request-security";
import type { ReturnReceipt } from "@/lib/return-receipt";

const schema = z.object({ tripId: z.string().min(1).max(100) });

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ message: "許可されていない送信元です" }, { status: 403 });
  const parsed = schema.safeParse(await readJsonBody(request, 1024).catch(() => null));
  if (!parsed.success) return NextResponse.json({ message: "利用記録を確認できません" }, { status: 400 });

  const trip = await prisma.trip.findUnique({
    where: { id: parsed.data.tripId },
    select: {
      status: true, actualStart: true, plannedEnd: true, returnQrToken: true,
      vehicleCodeAtStart: true, vehicleNameAtStart: true, plateNumberAtStart: true,
      vehicle: { select: { fuelLevel: true } },
    },
  });
  if (!trip || trip.status !== "IN_USE" || !trip.actualStart || !trip.returnQrToken) {
    return NextResponse.json({ message: "この利用記録のレシートは発行できません" }, { status: 409 });
  }
  const receipt: ReturnReceipt = {
    token: trip.returnQrToken,
    actualStart: trip.actualStart.toISOString(),
    plannedEnd: trip.plannedEnd.toISOString(),
    vehicleCode: trip.vehicleCodeAtStart ?? "",
    vehicleName: trip.vehicleNameAtStart ?? "",
    plateNumber: trip.plateNumberAtStart ?? "",
    suggestRefuel: trip.vehicle.fuelLevel !== null && fuelLevelEighths(trip.vehicle.fuelLevel) < 4,
  };
  return NextResponse.json(receipt, { headers: { "Cache-Control": "no-store" } });
}
