import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { getRealTimeSessionStatus } from "@/lib/schedule";
import { createCancellationAlert } from "@/lib/alerts";
import { freeReservations } from "@/lib/reservations";

export async function PATCH(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session || session.role !== "COACH") {
      return NextResponse.json({ error: "Accès réservé aux coachs." }, { status: 403 });
    }

    const { id } = await context.params;
    const sessionId = Number(id);

    const targetSession = await prisma.session.findUnique({
      where: { id: sessionId },
    });

    if (!targetSession || targetSession.coachId !== Number(session.userId)) {
      return NextResponse.json({ error: "Séance introuvable ou non autorisée." }, { status: 404 });
    }

    const now = new Date();
    const scheduleStatus = getRealTimeSessionStatus(
      targetSession.dayOfWeek,
      targetSession.startTime,
      targetSession.endTime,
      now,
      targetSession.status,
      targetSession.cancelledWeekKey
    );

    if (scheduleStatus.isCancelledThisWeek) {
      return NextResponse.json({ error: "Cette séance est déjà annulée cette semaine." }, { status: 400 });
    }

    const hoursRemaining =
      (scheduleStatus.nextOccurrenceStart.getTime() - now.getTime()) / (1000 * 60 * 60);

    if (scheduleStatus.isOngoing || hoursRemaining <= 24) {
      return NextResponse.json(
        {
          error:
            "Délai inférieur à 24h (ou séance en cours) : annulation autonome verrouillée. Contactez l'administrateur.",
        },
        { status: 403 }
      );
    }

    await prisma.session.update({
      where: { id: sessionId },
      data: {
        status: "CANCELLED",
        cancelledWeekKey: scheduleStatus.weekKey,
      },
    });

    // Les inscrits de cette séance sont libérés immédiatement
    const freed = await freeReservations(sessionId, scheduleStatus.nextOccurrenceStart);

    // Alerte automatique pour les adhérents (disparaît à la fin de la séance annulée)
    await createCancellationAlert(targetSession, scheduleStatus.nextOccurrenceStart);

    return NextResponse.json({
      message: `Séance annulée (> 24h) : ${freed} adhérent(s) libéré(s) et prévenu(s) par une alerte.`,
    });
  } catch (error) {
    console.error("Erreur PATCH /api/coach/sessions/[id] :", error);
    return NextResponse.json({ error: "Erreur serveur lors de l'annulation." }, { status: 500 });
  }
}