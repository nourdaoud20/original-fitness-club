import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { getBookableOccurrence } from "@/lib/schedule";
import { closeEndedSeances } from "@/lib/reservations";
import { notifierPlaceConfirmee } from "@/lib/notifications";
import { parseBody, reservationSchema } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    const session = await getSession();
    if (!session || session.role !== "MEMBER") {
      return NextResponse.json({ error: "Accès réservé aux adhérents." }, { status: 403 });
    }

    const parsed = await parseBody(request, reservationSchema);
    if (!parsed.success) return parsed.response;
    const { sessionId } = parsed.data;

    // Absences et Fair-Play à jour avant de décider
    await closeEndedSeances();

    const user = await prisma.user.findUnique({
      where: { id: Number(session.userId) },
    });

    if (!user) {
      return NextResponse.json({ error: "Utilisateur introuvable." }, { status: 404 });
    }

    const now = new Date();

    // 1. Conditionnement des réservations : validité de l'adhésion (zéro délai de régularisation)
    if (!user.subscriptionEnd || new Date(user.subscriptionEnd) < now) {
      return NextResponse.json(
        { error: "Votre adhésion est expirée. Renouvelez votre abonnement à la réception pour réserver." },
        { status: 403 }
      );
    }

    // 2. Régulation Fair-Play automatisée
    if (user.fairPlayBlockedUntil && new Date(user.fairPlayBlockedUntil) > now) {
      const unlockDate = new Date(user.fairPlayBlockedUntil).toLocaleDateString("fr-FR", { timeZone: "Africa/Tunis" });
      return NextResponse.json(
        { error: `Réservations suspendues (Fair-Play après 3 absences non scannées) jusqu'au ${unlockDate}.` },
        { status: 403 }
      );
    }

    // 3. Vérification de la séance
    const targetSession = await prisma.session.findUnique({
      where: { id: sessionId },
    });

    if (!targetSession) {
      return NextResponse.json({ error: "Séance introuvable." }, { status: 404 });
    }

    // 4. Séance visée, calculée à l'heure de Tunis :
    //    - cours déjà commencé ou fini aujourd'hui → séance de la semaine prochaine
    //    - séance annulée cette semaine → séance de la semaine suivante
    const sessionDate = getBookableOccurrence(
      targetSession.dayOfWeek,
      targetSession.startTime,
      targetSession.endTime,
      now,
      targetSession.status,
      targetSession.cancelledWeekKey
    );

    const dateLabel = sessionDate.toLocaleDateString("fr-FR", {
      timeZone: "Africa/Tunis",
      weekday: "long",
      day: "numeric",
      month: "long",
    });

    // L'adhésion doit encore être valide le jour de la séance
    if (new Date(user.subscriptionEnd) < sessionDate) {
      return NextResponse.json(
        { error: `Votre adhésion expire avant la séance du ${dateLabel}. Renouvelez-la à la réception.` },
        { status: 403 }
      );
    }

    // 5. Déjà inscrit à CETTE séance (même cours, même date) ?
    const existingReservation = await prisma.reservation.findFirst({
      where: {
        userId: user.id,
        sessionId: targetSession.id,
        sessionDate,
        status: { in: ["CONFIRMED", "WAITLIST", "PRESENT"] },
      },
    });

    if (existingReservation) {
      return NextResponse.json(
        { error: `Vous êtes déjà inscrit(e) pour la séance du ${dateLabel}.` },
        { status: 400 }
      );
    }

    // 6. File d'attente intelligente : jauge comptée uniquement sur CETTE séance
    const confirmedCount = await prisma.reservation.count({
      where: {
        sessionId: targetSession.id,
        sessionDate,
        status: { in: ["CONFIRMED", "PRESENT"] },
      },
    });
    const assignedStatus = confirmedCount < targetSession.capacity ? "CONFIRMED" : "WAITLIST";

    const reservation = await prisma.reservation.create({
      data: {
        userId: user.id,
        sessionId: targetSession.id,
        sessionDate,
        status: assignedStatus,
      },
    });

    return NextResponse.json(
      {
        reservation,
        message:
          assignedStatus === "CONFIRMED"
            ? `Réservation confirmée pour le ${dateLabel} ! Votre Pass QR est prêt.`
            : `Séance du ${dateLabel} complète : vous êtes en file d'attente automatique.`,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Erreur POST /api/member/reservations :", error);
    return NextResponse.json({ error: "Erreur serveur lors de la réservation." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const session = await getSession();
    if (!session || session.role !== "MEMBER") {
      return NextResponse.json({ error: "Accès non autorisé." }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const reservationId = Number(searchParams.get("id"));
    if (!reservationId) {
      return NextResponse.json({ error: "ID de réservation manquant." }, { status: 400 });
    }

    const reservation = await prisma.reservation.findUnique({
      where: { id: reservationId },
    });

    if (!reservation || reservation.userId !== Number(session.userId)) {
      return NextResponse.json({ error: "Réservation introuvable." }, { status: 404 });
    }

    if (reservation.status === "PRESENT") {
      return NextResponse.json(
        { error: "Impossible d'annuler une séance déjà pointée." },
        { status: 400 }
      );
    }

    // On ne peut plus annuler une fois la séance commencée
    if (reservation.sessionDate && reservation.sessionDate <= new Date()) {
      return NextResponse.json(
        { error: "La séance a déjà commencé : annulation impossible." },
        { status: 400 }
      );
    }

    const wasConfirmed = reservation.status === "CONFIRMED";
    const sessionId = reservation.sessionId;
    const sessionDate = reservation.sessionDate;

    await prisma.reservation.delete({
      where: { id: reservationId },
    });

    // Promotion automatique du premier membre en file d'attente (FIFO)
    if (wasConfirmed) {
      // Promotion uniquement dans la file d'attente de la MÊME séance (même date)
      const nextInWaitlist = await prisma.reservation.findFirst({
        where: {
          sessionId,
          sessionDate,
          status: "WAITLIST",
        },
        orderBy: { createdAt: "asc" },
      });

      if (nextInWaitlist) {
        await prisma.reservation.update({
          where: { id: nextInWaitlist.id },
          data: { status: "CONFIRMED" },
        });
        // Notification : l'adhérent sorti de la file d'attente est prévenu
        await notifierPlaceConfirmee(nextInWaitlist.id);
      }
    }

    return NextResponse.json({ message: "Réservation annulée." });
  } catch (error) {
    console.error("Erreur DELETE /api/member/reservations :", error);
    return NextResponse.json({ error: "Erreur serveur lors de l'annulation." }, { status: 500 });
  }
}