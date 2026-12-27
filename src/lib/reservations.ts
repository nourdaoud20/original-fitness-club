import { prisma } from "@/lib/prisma";
import { heureTunis, jourTunis, notifier, notifierPlusieurs } from "@/lib/notifications";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Durée d'un cours en ms (gère un cours qui finit après minuit). */
export function sessionDurationMs(session: { startTime: Date; endTime: Date }): number {
  return ((session.endTime.getTime() - session.startTime.getTime()) % DAY_MS + DAY_MS) % DAY_MS || DAY_MS;
}

/**
 * Séance annulée → les inscrits de CETTE séance sont libérés immédiatement
 * (statut CANCELLED : la place ne compte plus et le Pass QR devient invalide).
 */
export async function freeReservations(sessionId: number, sessionDate: Date): Promise<number> {
  const where = { sessionId, sessionDate, status: { in: ["CONFIRMED", "WAITLIST"] } };
  const concernees = await prisma.reservation.findMany({ where, select: { userId: true } });
  const result = await prisma.reservation.updateMany({
    where,
    data: { status: "CANCELLED" },
  });

  // Notification : chaque inscrit est prévenu que sa séance est annulée
  const cours = await prisma.session.findUnique({ where: { id: sessionId }, select: { title: true } });
  await notifierPlusieurs(
    concernees.map((r) => r.userId),
    "COURS_ANNULE",
    `Le cours ${cours?.title ?? ""} du ${jourTunis(sessionDate)} à ${heureTunis(sessionDate)} est annulé. Ta réservation a été libérée.`
  );
  return result.count;
}

/**
 * Séance réactivée → on restaure les réservations libérées, dans l'ordre d'inscription,
 * en respectant la capacité (le surplus repasse en file d'attente).
 */
export async function restoreReservations(
  sessionId: number,
  sessionDate: Date,
  capacity: number
): Promise<number> {
  const toRestore = await prisma.reservation.findMany({
    where: { sessionId, sessionDate, status: "CANCELLED" },
    orderBy: { createdAt: "asc" },
  });
  let seats = await prisma.reservation.count({
    where: { sessionId, sessionDate, status: { in: ["CONFIRMED", "PRESENT"] } },
  });
  const cours = await prisma.session.findUnique({ where: { id: sessionId }, select: { title: true } });
  const quand = `${jourTunis(sessionDate)} à ${heureTunis(sessionDate)}`;
  for (const r of toRestore) {
    const status = seats < capacity ? "CONFIRMED" : "WAITLIST";
    if (status === "CONFIRMED") seats++;
    await prisma.reservation.update({ where: { id: r.id }, data: { status } });
    // Notification : la séance est finalement maintenue
    await notifier(
      r.userId,
      "COURS_MODIFIE",
      status === "CONFIRMED"
        ? `Le cours ${cours?.title ?? ""} du ${quand} est finalement maintenu : ta réservation est rétablie.`
        : `Le cours ${cours?.title ?? ""} du ${quand} est finalement maintenu : tu es de nouveau en file d'attente.`
    );
  }
  return toRestore.length;
}

const FAIR_PLAY_LIMIT = 3; // absences consécutives
const FAIR_PLAY_BLOCK_MS = 7 * 24 * 60 * 60 * 1000; // suspension de 7 jours

/**
 * Passe UNE réservation en ABSENT et applique la règle Fair-Play.
 * Sans effet si la réservation n'est plus CONFIRMED (déjà traitée) :
 * on ne compte jamais deux fois la même absence.
 * Retourne true si l'adhérent vient d'être suspendu.
 */
export async function markAbsent(reservationId: number, userId: number): Promise<boolean> {
  const updated = await prisma.reservation.updateMany({
    where: { id: reservationId, status: "CONFIRMED" },
    data: { status: "ABSENT" },
  });
  if (updated.count === 0) return false;

  const user = await prisma.user.update({
    where: { id: userId },
    data: { absencesCount: { increment: 1 } },
  });

  if (user.absencesCount >= FAIR_PLAY_LIMIT) {
    const jusquA = new Date(Date.now() + FAIR_PLAY_BLOCK_MS);
    await prisma.user.update({
      where: { id: userId },
      data: {
        absencesCount: 0, // la sanction purge le compteur
        fairPlayBlockedUntil: jusquA,
      },
    });
    // Notification : l'adhérent sait pourquoi il ne peut plus réserver, et jusqu'à quand
    await notifier(
      userId,
      "FAIR_PLAY",
      `Fair-Play : 3 absences sans scan d'affilée. Tes réservations sont suspendues jusqu'au ${jourTunis(jusquA)}.`
    );
    return true;
  }
  return false;
}

/**
 * CLÔTURE AUTOMATIQUE de toutes les séances terminées (heure réelle) :
 * - inscrits non scannés → ABSENT (+ Fair-Play)
 * - file d'attente jamais promue → EXPIRED
 * Appelée à l'ouverture des espaces (adhérent, coach, réception, admin) et avant
 * chaque réservation : pas besoin de tâche planifiée, la base se met à jour
 * dès que quelqu'un utilise l'application.
 */
export async function closeEndedSeances(now: Date = new Date()): Promise<void> {
  const pending = await prisma.reservation.findMany({
    where: {
      status: { in: ["CONFIRMED", "WAITLIST"] },
      sessionDate: { not: null, lte: now },
    },
    include: { session: { select: { startTime: true, endTime: true } } },
    orderBy: { sessionDate: "asc" },
  });

  for (const r of pending) {
    if (!r.sessionDate) continue;
    const end = r.sessionDate.getTime() + sessionDurationMs(r.session);
    if (end > now.getTime()) continue; // séance encore en cours

    if (r.status === "CONFIRMED") {
      await markAbsent(r.id, r.userId);
    } else {
      await prisma.reservation.updateMany({
        where: { id: r.id, status: "WAITLIST" },
        data: { status: "EXPIRED" },
      });
    }
  }
}