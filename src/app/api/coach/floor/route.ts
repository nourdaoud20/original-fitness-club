import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { FLOOR_DURATIONS, computeFloorEnd } from "@/lib/floor";

export async function POST(request: Request) {
  try {
    const session = await getSession();
    if (!session || session.role !== "COACH") {
      return NextResponse.json({ error: "Accès réservé aux coachs." }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    const action = body?.action;
    const coachId = Number(session.userId);
    const now = new Date();

    const coach = await prisma.user.findUnique({
      where: { id: coachId },
      select: { onFloorUntil: true },
    });
    if (!coach) {
      return NextResponse.json({ error: "Coach introuvable." }, { status: 404 });
    }

    let onFloorUntil: Date | null;

    if (action === "start") {
      // Prise de poste pour 1h, 2h, 3h ou 4h
      const hours = Number(body?.hours);
      if (!FLOOR_DURATIONS.includes(hours)) {
        return NextResponse.json({ error: "Durée invalide (1 à 4 heures)." }, { status: 400 });
      }
      onFloorUntil = computeFloorEnd(now, hours, now);
    } else if (action === "extend") {
      // +1h à partir de la fin actuelle (ou de maintenant si la permanence est déjà finie)
      const base = coach.onFloorUntil && coach.onFloorUntil > now ? coach.onFloorUntil : now;
      onFloorUntil = computeFloorEnd(base, 1, now);
    } else if (action === "stop") {
      onFloorUntil = null;
    } else {
      return NextResponse.json({ error: "Action invalide." }, { status: 400 });
    }

    await prisma.user.update({
      where: { id: coachId },
      data: { onFloorUntil, isOnFloor: onFloorUntil !== null },
    });

    const until = onFloorUntil?.toLocaleTimeString("fr-FR", {
      timeZone: "Africa/Tunis",
      hour: "2-digit",
      minute: "2-digit",
    });

    return NextResponse.json({
      onFloorUntil: onFloorUntil ? onFloorUntil.toISOString() : null,
      message: onFloorUntil
        ? `Vous êtes « En salle » jusqu'à ${until} (fin automatique).`
        : "Fin de permanence plateau enregistrée.",
    });
  } catch (error) {
    console.error("Erreur POST /api/coach/floor :", error);
    return NextResponse.json({ error: "Erreur serveur." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await getSession();
    if (!session || session.role !== "COACH") {
      return NextResponse.json({ error: "Accès réservé aux coachs." }, { status: 403 });
    }

    const body = await request.json();
    const bookingId = Number(body.bookingId);
    const status = String(body.status);

    if (!bookingId || !["CONFIRMED", "DONE", "CANCELLED"].includes(status)) {
      return NextResponse.json({ error: "Paramètres invalides." }, { status: 400 });
    }

    const booking = await prisma.orientationBooking.findUnique({
      where: { id: bookingId },
    });

    if (!booking || booking.coachId !== Number(session.userId)) {
      return NextResponse.json({ error: "Rendez-vous introuvable." }, { status: 404 });
    }

    await prisma.orientationBooking.update({
      where: { id: bookingId },
      data: { status },
    });

    return NextResponse.json({ message: "Statut du bilan d'orientation mis à jour." });
  } catch (error) {
    console.error("Erreur PATCH /api/coach/floor :", error);
    return NextResponse.json({ error: "Erreur serveur." }, { status: 500 });
  }
}