import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { getRealTimeSessionStatus, getWeekKey } from "@/lib/schedule";
import { markAbsent, sessionDurationMs } from "@/lib/reservations";

// Fenêtre de scan : 30 min avant le début → 15 min après la fin de la séance
const SCAN_OPENS_BEFORE_MS = 30 * 60 * 1000;
const SCAN_CLOSES_AFTER_MS = 15 * 60 * 1000;

const sessionSelect = {
  id: true,
  title: true,
  coachId: true,
  status: true,
  cancelledWeekKey: true,
  dayOfWeek: true,
  startTime: true,
  endTime: true,
} as const;

function formatSeance(date: Date): string {
  return date.toLocaleString("fr-FR", {
    timeZone: "Africa/Tunis",
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// POST : Émargement par scan QR Code (Pass Séance ou QR Fixe Matricule)
export async function POST(request: Request) {
  try {
    const session = await getSession();
    if (!session || (session.role !== "COACH" && session.role !== "ADMIN")) {
      return NextResponse.json({ error: "Accès réservé aux coachs." }, { status: 403 });
    }

    const body = await request.json();
    const rawQrData = typeof body.qrData === "string" ? body.qrData.trim() : "";
    const sessionId = body.sessionId ? Number(body.sessionId) : null;

    if (!rawQrData) {
      return NextResponse.json({ error: "Code QR vide ou illisible." }, { status: 400 });
    }

    let reservationId: number | null = null;
    let matricule: string | null = null;

    try {
      const parsed = JSON.parse(rawQrData);
      if (parsed.reservationId) reservationId = Number(parsed.reservationId);
      if (parsed.matricule) matricule = String(parsed.matricule).trim().toUpperCase();
    } catch {
      if (/^\d+$/.test(rawQrData)) {
        reservationId = Number(rawQrData);
      } else {
        matricule = rawQrData.toUpperCase();
      }
    }

    const now = new Date();
    let reservation = null;

    if (reservationId) {
      // Pass Séance : la réservation désigne une séance datée précise
      reservation = await prisma.reservation.findUnique({
        where: { id: reservationId },
        include: {
          user: { select: { id: true, name: true, matricule: true } },
          session: { select: sessionSelect },
        },
      });
    } else if (matricule && sessionId) {
      // QR fixe / matricule : on cherche la réservation de la séance d'AUJOURD'HUI de ce cours
      const targetSession = await prisma.session.findUnique({ where: { id: sessionId } });
      if (!targetSession) {
        return NextResponse.json({ error: "Séance introuvable." }, { status: 404 });
      }
      const sched = getRealTimeSessionStatus(
        targetSession.dayOfWeek,
        targetSession.startTime,
        targetSession.endTime,
        now
      );
      if (!sched.isToday) {
        return NextResponse.json(
          { error: `Le cours ${targetSession.title} n'a pas lieu aujourd'hui.` },
          { status: 400 }
        );
      }
      reservation = await prisma.reservation.findFirst({
        where: {
          sessionId,
          sessionDate: sched.currentOccurrenceStart,
          user: { matricule },
        },
        include: {
          user: { select: { id: true, name: true, matricule: true } },
          session: { select: sessionSelect },
        },
      });
    }

    if (!reservation) {
      return NextResponse.json(
        { error: "Aucune réservation trouvée pour ce Pass QR sur cette séance." },
        { status: 404 }
      );
    }

    if (sessionId && reservation.sessionId !== sessionId) {
      return NextResponse.json(
        { error: `Ce pass correspond à un autre cours (${reservation.session.title}).` },
        { status: 400 }
      );
    }

    if (session.role === "COACH" && reservation.session.coachId !== Number(session.userId)) {
      return NextResponse.json({ error: "Ce cours ne vous est pas attribué." }, { status: 403 });
    }

    if (!reservation.sessionDate) {
      return NextResponse.json(
        { error: "Ancienne réservation sans date : l'adhérent doit réserver à nouveau." },
        { status: 400 }
      );
    }

    // Séance annulée ? (annulation rattachée à la semaine de CETTE séance)
    const isSeanceCancelled =
      reservation.status === "CANCELLED" ||
      (reservation.session.status === "CANCELLED" &&
        reservation.session.cancelledWeekKey === getWeekKey(reservation.sessionDate));
    if (isSeanceCancelled) {
      return NextResponse.json({ error: "Cette séance a été annulée." }, { status: 400 });
    }

    // Le pass n'est valable que pendant la fenêtre de scan de SA séance (heure réelle)
    const seanceStart = reservation.sessionDate;
    const seanceEnd = new Date(seanceStart.getTime() + sessionDurationMs(reservation.session));
    if (now.getTime() < seanceStart.getTime() - SCAN_OPENS_BEFORE_MS) {
      return NextResponse.json(
        {
          error: `Pass valable pour la séance du ${formatSeance(seanceStart)} (scan ouvert 30 min avant).`,
        },
        { status: 400 }
      );
    }
    if (now.getTime() > seanceEnd.getTime() + SCAN_CLOSES_AFTER_MS) {
      return NextResponse.json(
        { error: `Pass expiré : la séance du ${formatSeance(seanceStart)} est terminée.` },
        { status: 400 }
      );
    }

    if (reservation.status === "WAITLIST") {
      return NextResponse.json(
        { error: `${reservation.user.name} est encore en file d'attente (non confirmé).` },
        { status: 400 }
      );
    }

    if (reservation.status === "PRESENT") {
      return NextResponse.json({
        message: `${reservation.user.name} (${reservation.user.matricule}) est déjà pointé(e) Présent(e).`,
      });
    }

    await prisma.reservation.update({
      where: { id: reservation.id },
      data: { status: "PRESENT" },
    });

    await prisma.user.update({
      where: { id: reservation.user.id },
      data: { absencesCount: 0 },
    });

    return NextResponse.json({
      message: `Présence validée : ${reservation.user.name} (${reservation.user.matricule || "Membre"})`,
    });
  } catch (error) {
    console.error("Erreur POST /api/coach/attendance :", error);
    return NextResponse.json({ error: "Erreur serveur lors du scan QR." }, { status: 500 });
  }
}

// PATCH : Clôture d'appel -> Bascule automatique des non-scannés en ABSENT + Fair-Play
export async function PATCH(request: Request) {
  try {
    const session = await getSession();
    if (!session || (session.role !== "COACH" && session.role !== "ADMIN")) {
      return NextResponse.json({ error: "Accès réservé aux coachs." }, { status: 403 });
    }

    const body = await request.json();
    const sessionId = Number(body.sessionId);

    if (!sessionId) {
      return NextResponse.json({ error: "Séance invalide." }, { status: 400 });
    }

    const targetSession = await prisma.session.findUnique({
      where: { id: sessionId },
    });

    if (!targetSession) {
      return NextResponse.json({ error: "Séance introuvable." }, { status: 404 });
    }

    if (session.role === "COACH" && targetSession.coachId !== Number(session.userId)) {
      return NextResponse.json({ error: "Cette séance ne vous est pas attribuée." }, { status: 403 });
    }

    // On ne clôture que la séance d'AUJOURD'HUI, et seulement une fois qu'elle a commencé
    const now = new Date();
    const sched = getRealTimeSessionStatus(
      targetSession.dayOfWeek,
      targetSession.startTime,
      targetSession.endTime,
      now
    );
    if (!sched.isToday || now < sched.currentOccurrenceStart) {
      return NextResponse.json(
        { error: "Clôture possible uniquement pour la séance d'aujourd'hui, une fois commencée." },
        { status: 400 }
      );
    }

    const unScanned = await prisma.reservation.findMany({
      where: {
        sessionId,
        sessionDate: sched.currentOccurrenceStart,
        status: "CONFIRMED",
      },
    });
    let blockedCount = 0;

    // Même règle que la clôture automatique (lib/reservations.ts)
    for (const res of unScanned) {
      if (await markAbsent(res.id, res.userId)) blockedCount++;
    }

    return NextResponse.json({
      message: `Clôture effectuée : ${unScanned.length} adhérent(s) non scanné(s) basculé(s) en Absent${
        blockedCount > 0 ? ` (${blockedCount} suspension(s) Fair-Play déclenchée(s))` : ""
      }.`,
    });
  } catch (error) {
    console.error("Erreur PATCH /api/coach/attendance :", error);
    return NextResponse.json({ error: "Erreur lors de la clôture des absences." }, { status: 500 });
  }
}

// PUT : pointage MANUEL par le coach depuis le registre (boutons P / A)
// → même règles que le scan : séance du coach, non annulée, pendant la fenêtre horaire.
export async function PUT(request: Request) {
  try {
    const session = await getSession();
    if (!session || (session.role !== "COACH" && session.role !== "ADMIN")) {
      return NextResponse.json({ error: "Accès réservé aux coachs." }, { status: 403 });
    }

    const body = await request.json();
    const reservationId = Number(body.reservationId);
    const newStatus = body.status;
    if (!reservationId || (newStatus !== "PRESENT" && newStatus !== "ABSENT")) {
      return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
    }

    const reservation = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: {
        user: { select: { id: true, name: true } },
        session: { select: sessionSelect },
      },
    });
    if (!reservation || !reservation.sessionDate) {
      return NextResponse.json({ error: "Réservation introuvable." }, { status: 404 });
    }

    if (session.role === "COACH" && reservation.session.coachId !== Number(session.userId)) {
      return NextResponse.json({ error: "Ce cours ne vous est pas attribué." }, { status: 403 });
    }

    if (!["CONFIRMED", "PRESENT", "ABSENT"].includes(reservation.status)) {
      return NextResponse.json(
        { error: "Seuls les inscrits confirmés peuvent être pointés." },
        { status: 400 }
      );
    }

    const isSeanceCancelled =
      reservation.session.status === "CANCELLED" &&
      reservation.session.cancelledWeekKey === getWeekKey(reservation.sessionDate);
    if (isSeanceCancelled) {
      return NextResponse.json({ error: "Cette séance a été annulée." }, { status: 400 });
    }

    // Même fenêtre que le scan : 30 min avant le début → 15 min après la fin
    const now = new Date();
    const seanceStart = reservation.sessionDate;
    const seanceEnd = new Date(seanceStart.getTime() + sessionDurationMs(reservation.session));
    if (
      now.getTime() < seanceStart.getTime() - SCAN_OPENS_BEFORE_MS ||
      now.getTime() > seanceEnd.getTime() + SCAN_CLOSES_AFTER_MS
    ) {
      return NextResponse.json(
        { error: `Pointage possible uniquement pendant la séance du ${formatSeance(seanceStart)}.` },
        { status: 400 }
      );
    }

    if (reservation.status === newStatus) {
      return NextResponse.json({ message: `${reservation.user.name} est déjà pointé(e).` });
    }

    if (newStatus === "PRESENT") {
      await prisma.reservation.update({
        where: { id: reservation.id },
        data: { status: "PRESENT" },
      });
      // Présence → la série d'absences consécutives repart à 0
      await prisma.user.update({
        where: { id: reservation.user.id },
        data: { absencesCount: 0 },
      });
      return NextResponse.json({ message: `${reservation.user.name} : Présent(e).` });
    }

    // ABSENT : on repasse par CONFIRMED pour appliquer la règle Fair-Play (lib/reservations.ts)
    if (reservation.status === "PRESENT") {
      await prisma.reservation.update({
        where: { id: reservation.id },
        data: { status: "CONFIRMED" },
      });
    }
    const blocked = await markAbsent(reservation.id, reservation.user.id);
    return NextResponse.json({
      message: `${reservation.user.name} : Absent(e)${
        blocked ? " · 3e absence : réservations suspendues 7 jours (Fair-Play)" : ""
      }.`,
    });
  } catch (error) {
    console.error("Erreur PUT /api/coach/attendance :", error);
    return NextResponse.json({ error: "Erreur serveur lors du pointage." }, { status: 500 });
  }
}