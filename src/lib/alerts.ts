import { prisma } from "@/lib/prisma";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Alerte automatique publiée quand un cours est annulé (par le coach ou l'admin).
 * Elle s'affiche dans l'espace adhérent et disparaît toute seule à la fin de la séance annulée.
 */
export async function createCancellationAlert(
  session: { id: number; title: string; startTime: Date; endTime: Date },
  occurrenceStart: Date
) {
  // Durée du cours (gère un cours qui finit après minuit)
  const durationMs =
    ((session.endTime.getTime() - session.startTime.getTime()) % DAY_MS + DAY_MS) % DAY_MS || DAY_MS;
  const expiresAt = new Date(occurrenceStart.getTime() + durationMs);

  const dateLabel = occurrenceStart.toLocaleDateString("fr-FR", {
    timeZone: "Africa/Tunis",
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const timeLabel = occurrenceStart.toLocaleTimeString("fr-FR", {
    timeZone: "Africa/Tunis",
    hour: "2-digit",
    minute: "2-digit",
  });

  // Une seule alerte par cours : on remplace une éventuelle alerte précédente
  await prisma.alert.deleteMany({ where: { sessionId: session.id } });

  return prisma.alert.create({
    data: {
      message: `Cours ${session.title} du ${dateLabel} à ${timeLabel} annulé. Reprise normale la semaine suivante.`,
      isActive: true,
      expiresAt,
      sessionId: session.id,
    },
  });
}

/** Supprime l'alerte automatique d'un cours (ex : réactivation par l'admin). */
export async function removeCancellationAlert(sessionId: number) {
  await prisma.alert.deleteMany({ where: { sessionId } });
}

/** Toutes les alertes actives et non expirées (une entrée par alerte, la plus récente en premier). */
export async function getActiveAlertMessages(now: Date = new Date()): Promise<string[]> {
  const alerts = await prisma.alert.findMany({
    where: {
      isActive: true,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    orderBy: { updatedAt: "desc" },
  });
  return alerts.map((a) => a.message);
}