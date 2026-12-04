import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { bilanSchema, parseBody } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    const session = await getSession();
    if (!session || session.role !== "MEMBER") {
      return NextResponse.json({ error: "Accès réservé aux adhérents." }, { status: 403 });
    }

    const user = await prisma.user.findUnique({
      where: { id: Number(session.userId) },
    });

    if (!user || !user.subscriptionEnd || new Date(user.subscriptionEnd) < new Date()) {
      return NextResponse.json(
        { error: "Adhésion active requise pour prendre rendez-vous." },
        { status: 403 }
      );
    }

    const parsed = await parseBody(request, bilanSchema);
    if (!parsed.success) return parsed.response;
    const { coachId, notes } = parsed.data;

    // <input type="datetime-local"> envoie "2026-12-01T10:00" SANS fuseau :
    // on l'interprète comme une heure de Tunis (+01:00, pas d'heure d'été en Tunisie)
    const scheduledAt = new Date(`${parsed.data.scheduledAt}:00+01:00`);
    if (isNaN(scheduledAt.getTime())) {
      return NextResponse.json({ error: "Date / heure invalide." }, { status: 400 });
    }

    if (scheduledAt <= new Date()) {
      return NextResponse.json(
        { error: "Le rendez-vous doit être fixé dans le futur." },
        { status: 400 }
      );
    }

    const booking = await prisma.orientationBooking.create({
      data: {
        memberId: user.id,
        coachId,
        scheduledAt,
        notes: notes || null,
        status: "PENDING",
      },
      include: {
        coach: { select: { name: true } },
      },
    });

    return NextResponse.json({ booking }, { status: 201 });
  } catch (error) {
    console.error("Erreur POST /api/member/bilan :", error);
    return NextResponse.json({ error: "Erreur serveur lors de la demande de bilan." }, { status: 500 });
  }
}