export const TIMEZONE = "Africa/Tunis";

const DAY_MAP: Record<string, number> = {
  DIMANCHE: 0,
  LUNDI: 1,
  MARDI: 2,
  MERCREDI: 3,
  JEUDI: 4,
  VENDREDI: 5,
  SAMEDI: 6,
};

const DAY_NAMES = [
  "DIMANCHE",
  "LUNDI",
  "MARDI",
  "MERCREDI",
  "JEUDI",
  "VENDREDI",
  "SAMEDI",
];

interface TunisParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  weekday: number; // 0 (Dimanche) - 6 (Samedi)
  hour: number; // 0-23
  minute: number; // 0-59
  second: number; // 0-59
}

export function getTunisParts(dateInput: Date | string = new Date()): TunisParts {
  const date = new Date(dateInput);
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const map = new Map<string, string>();
  for (const p of parts) {
    if (p.type !== "literal") {
      map.set(p.type, p.value);
    }
  }

  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  const weekdayRaw = map.get("weekday") ?? "Mon";
  const hourVal = Number(map.get("hour") ?? "0") % 24;

  return {
    year: Number(map.get("year") ?? "2026"),
    month: Number(map.get("month") ?? "1"),
    day: Number(map.get("day") ?? "1"),
    weekday: weekdayMap[weekdayRaw] ?? 1,
    hour: hourVal,
    minute: Number(map.get("minute") ?? "0"),
    second: Number(map.get("second") ?? "0"),
  };
}

/**
 * Retourne la clé de semaine ISO (ex: "2026-W48") dans le fuseau Africa/Tunis.
 * Permet de réinitialiser automatiquement chaque semaine les annulations ponctuelles.
 */
export function getWeekKey(dateInput: Date | string = new Date()): string {
  const { year, month, day } = getTunisParts(dateInput);
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  const dayNum = utcDate.getUTCDay() || 7;
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utcDate.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utcDate.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${utcDate.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

/**
 * Calcule la date/heure réelle d'une occurrence (jour + heure + minute en heure de Tunisie)
 * à partir d'une date de référence et d'un décalage en jours.
 */
function buildTunisDateWithOffset(
  baseParts: TunisParts,
  dayOffset: number,
  hour: number,
  minute: number
): Date {
  // On part du minuit UTC de la date Tunisie, on applique le décalage en jours,
  // puis on convertit l'heure Tunisie (UTC+1 en heure normale) vers UTC réel.
  const utcMidnight = new Date(Date.UTC(baseParts.year, baseParts.month - 1, baseParts.day));
  utcMidnight.setUTCDate(utcMidnight.getUTCDate() + dayOffset);

  const y = utcMidnight.getUTCFullYear();
  const m = utcMidnight.getUTCMonth();
  const d = utcMidnight.getUTCDate();

  // Détermination dynamique de l'offset en minutes de TIMEZONE à cette date
  const probeUtc = new Date(Date.UTC(y, m, d, hour, minute, 0));
  const probeTunis = getTunisParts(probeUtc);
  const probeAsUtc = Date.UTC(
    probeTunis.year,
    probeTunis.month - 1,
    probeTunis.day,
    probeTunis.hour,
    probeTunis.minute,
    0
  );
  const offsetMinutes = Math.round((probeAsUtc - probeUtc.getTime()) / 60000);

  return new Date(Date.UTC(y, m, d, hour, minute, 0) - offsetMinutes * 60000);
}

export interface SessionScheduleStatus {
  dayLabel: string;
  timeRange: string;
  weekKey: string; // Semaine de la séance concernée (en cours, sinon la prochaine)
  occurrenceStart: Date; // Début de la séance concernée (en cours, sinon la prochaine)
  isToday: boolean;
  isOngoing: boolean; // Le cours se déroule EN CE MOMENT
  isPastToday: boolean; // Le cours d'aujourd'hui est déjà terminé
  isCancelledThisWeek: boolean; // La séance concernée (en cours ou prochaine) est annulée
  canBook: boolean; // Ouvert à la réservation maintenant
  nextOccurrenceStart: Date; // Prochaine occurrence réelle (pour la règle 24h du coach)
  currentOccurrenceStart: Date; // Début de la séance d'aujourd'hui (si isToday)
}

export function getRealTimeSessionStatus(
  dayOfWeek: string | null,
  startTimeIso: string | Date,
  endTimeIso: string | Date,
  now: Date = new Date(),
  sessionStatus: string = "SCHEDULED",
  cancelledWeekKey?: string | null
): SessionScheduleStatus {
  const startParts = getTunisParts(startTimeIso);
  const endParts = getTunisParts(endTimeIso);
  const nowParts = getTunisParts(now);

  const normalizedDay = dayOfWeek ? dayOfWeek.trim().toUpperCase() : "";
  const targetDayIndex =
    normalizedDay in DAY_MAP ? DAY_MAP[normalizedDay] : startParts.weekday;
  const dayLabel = DAY_NAMES[targetDayIndex];

  const startH = startParts.hour;
  const startM = startParts.minute;
  const endH = endParts.hour;
  const endM = endParts.minute;

  const pad = (n: number) => String(n).padStart(2, "0");
  const timeRange = `${pad(startH)}:${pad(startM)} - ${pad(endH)}:${pad(endM)}`;

  const isToday = nowParts.weekday === targetDayIndex;

  const currentOccurrenceStart = buildTunisDateWithOffset(nowParts, 0, startH, startM);
  let currentOccurrenceEnd = buildTunisDateWithOffset(nowParts, 0, endH, endM);
  if (currentOccurrenceEnd <= currentOccurrenceStart) {
    currentOccurrenceEnd = buildTunisDateWithOffset(nowParts, 1, endH, endM);
  }

  // Le cours se déroule-t-il maintenant (avant de tenir compte d'une annulation) ?
  const isRunningNow =
    isToday &&
    now.getTime() >= currentOccurrenceStart.getTime() &&
    now.getTime() <= currentOccurrenceEnd.getTime();

  const isPastToday = isToday && now.getTime() > currentOccurrenceEnd.getTime();

  // Calcul de la prochaine occurrence réelle à venir
  let daysDiff = (targetDayIndex - nowParts.weekday + 7) % 7;
  if (daysDiff === 0 && now.getTime() >= currentOccurrenceStart.getTime()) {
    daysDiff = 7;
  }
  const nextOccurrenceStart = buildTunisDateWithOffset(nowParts, daysDiff, startH, startM);

  // Séance concernée = celle en cours, sinon la prochaine.
  // L'annulation est rattachée à la SEMAINE DE CETTE SÉANCE (et non à la semaine d'aujourd'hui) :
  // dès que la séance annulée est passée, la prochaine tombe la semaine suivante
  // → elle n'est plus annulée, sans aucune action de l'admin.
  const occurrenceStart = isRunningNow ? currentOccurrenceStart : nextOccurrenceStart;
  const weekKey = getWeekKey(occurrenceStart);

  const isCancelledThisWeek = sessionStatus === "CANCELLED" && cancelledWeekKey === weekKey;
  const isOngoing = isRunningNow && !isCancelledThisWeek;

  // Réservation autorisée uniquement si :
  // - la séance n'est pas annulée cette semaine
  // - la séance n'est pas déjà en cours
  // - la séance d'aujourd'hui n'est pas déjà terminée
  const canBook = !isCancelledThisWeek && !isOngoing && !isPastToday;

  return {
    dayLabel,
    timeRange,
    weekKey,
    occurrenceStart,
    isToday,
    isOngoing,
    isPastToday,
    isCancelledThisWeek,
    canBook,
    nextOccurrenceStart,
    currentOccurrenceStart,
  };
}

/**
 * Séance RÉSERVABLE d'un cours : la prochaine qui n'a pas encore commencé et qui n'est pas annulée.
 * - Si le cours d'aujourd'hui a commencé (ou est fini) → séance de la semaine suivante.
 * - Si la prochaine séance est annulée → celle de la semaine d'après.
 */
export function getBookableOccurrence(
  dayOfWeek: string | null,
  startTimeIso: string | Date,
  endTimeIso: string | Date,
  now: Date = new Date(),
  sessionStatus: string = "SCHEDULED",
  cancelledWeekKey?: string | null
): Date {
  const sched = getRealTimeSessionStatus(dayOfWeek, startTimeIso, endTimeIso, now);
  let start = sched.nextOccurrenceStart; // jamais commencée (si elle a commencé → +7 jours)

  if (sessionStatus === "CANCELLED" && cancelledWeekKey === getWeekKey(start)) {
    start = new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000); // Tunisie : pas d'heure d'été
  }
  return start;
}