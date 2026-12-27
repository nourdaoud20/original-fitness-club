import { prisma } from "@/lib/prisma";

/**
 * NOTIFICATIONS AUTOMATIQUES DE L'ADHÉRENT (cloche de son espace)
 *
 * Règle d'or : une notification ne doit JAMAIS faire échouer l'action principale
 * (réserver, annuler un cours…). Chaque fonction attrape donc ses propres erreurs.
 */
export type TypeNotification =
  | "NOUVEAU_COURS"
  | "COURS_ANNULE"
  | "COURS_MODIFIE"
  | "PLACE_CONFIRMEE"
  | "ABONNEMENT_EXPIRE"
  | "FAIR_PLAY";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Date lisible à l'heure de Tunis : « lundi 28 décembre ». */
export function jourTunis(date: Date): string {
  return date.toLocaleDateString("fr-FR", {
    timeZone: "Africa/Tunis",
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

/** Heure « HH:MM » à l'heure de Tunis. */
export function heureTunis(date: Date): string {
  return date.toLocaleTimeString("fr-FR", {
    timeZone: "Africa/Tunis",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Envoie une notification à un adhérent.
 * `key` (facultatif) : identifiant unique → la même notification n'est jamais envoyée deux fois.
 */
export async function notifier(
  userId: number,
  type: TypeNotification,
  message: string,
  key?: string
): Promise<void> {
  try {
    if (key) {
      await prisma.notification.upsert({
        where: { key },
        update: {},
        create: { userId, type, message, key },
      });
    } else {
      await prisma.notification.create({ data: { userId, type, message } });
    }
  } catch (error) {
    console.error("Notification non envoyée :", error);
  }
}

/** Envoie le même message à plusieurs adhérents (chacun une seule fois). */
export async function notifierPlusieurs(
  userIds: number[],
  type: TypeNotification,
  message: string
): Promise<void> {
  const uniques = [...new Set(userIds)];
  if (uniques.length === 0) return;
  try {
    await prisma.notification.createMany({
      data: uniques.map((userId) => ({ userId, type, message })),
    });
  } catch (error) {
    console.error("Notifications non envoyées :", error);
  }
}

/** Nouveau cours au planning → tous les adhérents dont l'abonnement est en cours. */
export async function notifierAdherentsActifs(type: TypeNotification, message: string): Promise<void> {
  try {
    const membres = await prisma.user.findMany({
      where: { role: "MEMBER", subscriptionEnd: { gte: new Date() } },
      select: { id: true },
    });
    await notifierPlusieurs(
      membres.map((m) => m.id),
      type,
      message
    );
  } catch (error) {
    console.error("Notifications non envoyées :", error);
  }
}

/** Sortie de la file d'attente : la réservation vient de passer en CONFIRMED. */
export async function notifierPlaceConfirmee(reservationId: number): Promise<void> {
  try {
    const r = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: { session: { select: { title: true } } },
    });
    if (!r) return;
    const quand = r.sessionDate ? ` du ${jourTunis(r.sessionDate)} à ${heureTunis(r.sessionDate)}` : "";
    await notifier(
      r.userId,
      "PLACE_CONFIRMEE",
      `Bonne nouvelle : une place s'est libérée. Ta réservation pour ${r.session.title}${quand} est confirmée.`,
      `place-${r.id}`
    );
  } catch (error) {
    console.error("Notification non envoyée :", error);
  }
}

/**
 * Rappel d'expiration : abonnement qui se termine dans 7 jours ou moins.
 * Envoyé une seule fois par date de fin (clé unique), même si l'adhérent revient souvent.
 */
export async function verifierExpirationAbonnement(user: {
  id: number;
  subscriptionEnd: Date | null;
}): Promise<void> {
  if (!user.subscriptionEnd) return;
  const reste = user.subscriptionEnd.getTime() - Date.now();
  if (reste < 0 || reste > 7 * DAY_MS) return;

  const jours = Math.ceil(reste / DAY_MS);
  const quand = jours <= 1 ? "très bientôt" : `dans ${jours} jours`;
  await notifier(
    user.id,
    "ABONNEMENT_EXPIRE",
    `Ton abonnement se termine ${quand} (le ${jourTunis(user.subscriptionEnd)}). Pense à le renouveler à l'accueil pour continuer à réserver.`,
    `expiration-${user.id}-${user.subscriptionEnd.toISOString().slice(0, 10)}`
  );
}