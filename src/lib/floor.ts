// =====================================================================
// Permanence des coachs sur le plateau (musculation & cardio)
// - Le coach choisit une durée (1h → 4h) : la permanence se termine TOUTE SEULE.
// - Pendant un de ses cours collectifs, il n'est pas affiché "En salle".
// - Sécurité : jamais au-delà de minuit (fermeture du club).
// =====================================================================
import { prisma } from "@/lib/prisma";
import { getRealTimeSessionStatus } from "@/lib/schedule";

export const FLOOR_DURATIONS = [1, 2, 3, 4]; // heures proposées au coach
const HOUR_MS = 60 * 60 * 1000;

/** Prochain minuit, heure de Tunis */
function nextTunisMidnight(now: Date): Date {
  const today = now.toLocaleDateString("en-CA", { timeZone: "Africa/Tunis" }); // "2026-11-29"
  const midnight = new Date(`${today}T00:00:00+01:00`);
  return new Date(midnight.getTime() + 24 * HOUR_MS);
}

/** Fin de permanence : `from` + `hours`, plafonnée à minuit. */
export function computeFloorEnd(from: Date, hours: number, now: Date = new Date()): Date {
  const end = new Date(from.getTime() + hours * HOUR_MS);
  const limit = nextTunisMidnight(now);
  return end > limit ? limit : end;
}

export interface FloorStatus {
  isOnFloor: boolean; // visible "En salle" en ce moment
  floorUntil: string | null; // fin de permanence (ISO), si permanence active
  inClass: boolean; // en train d'animer un cours collectif
}

/** Statut plateau réel de chaque coach, à l'instant `now`. */
export async function getFloorStatuses(now: Date = new Date()): Promise<Map<number, FloorStatus>> {
  const coaches = await prisma.user.findMany({
    where: { role: "COACH" },
    select: {
      id: true,
      onFloorUntil: true,
      sessionsAsCoach: {
        select: {
          dayOfWeek: true,
          startTime: true,
          endTime: true,
          status: true,
          cancelledWeekKey: true,
        },
      },
    },
  });

  const result = new Map<number, FloorStatus>();
  for (const c of coaches) {
    const active = c.onFloorUntil !== null && c.onFloorUntil > now;
    // Un cours collectif de ce coach se déroule-t-il maintenant ? (annulé = non)
    const inClass = c.sessionsAsCoach.some(
      (s) =>
        getRealTimeSessionStatus(s.dayOfWeek, s.startTime, s.endTime, now, s.status, s.cancelledWeekKey)
          .isOngoing
    );
    result.set(c.id, {
      isOnFloor: active && !inClass,
      floorUntil: active ? c.onFloorUntil!.toISOString() : null,
      inClass,
    });
  }
  return result;
}