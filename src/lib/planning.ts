// =====================================================================
// Regroupe les cours par jour de la semaine (Lundi → Dimanche),
// triés par heure de début dans chaque jour (heure de Tunis).
// Fichier pur : utilisable côté serveur ET client.
// =====================================================================

const DAYS = ["LUNDI", "MARDI", "MERCREDI", "JEUDI", "VENDREDI", "SAMEDI", "DIMANCHE"];
const LABELS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
// getDay() de JavaScript : 0 = dimanche … 6 = samedi → index dans DAYS (lundi = 0)
const FROM_JS_DAY = [6, 0, 1, 2, 3, 4, 5];

/** "lundi", "LUNDI", "Mercredi"… → 0..6 (lundi = 0) */
function dayIndex(dayOfWeek: string | null, startTime: string | Date): number {
  const key = (dayOfWeek ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // enlève les accents
    .trim()
    .toUpperCase();
  const i = DAYS.indexOf(key);
  if (i >= 0) return i;
  // Pas de jour enregistré → jour de la date de début, à l'heure de Tunis
  const weekday = new Date(startTime).toLocaleDateString("en-US", {
    timeZone: "Africa/Tunis",
    weekday: "short",
  });
  return FROM_JS_DAY[["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(weekday)] ?? 0;
}

/** Heure de début "HH:MM" (heure de Tunis) pour trier dans la journée */
function startHHMM(startTime: string | Date): string {
  return new Date(startTime).toLocaleTimeString("fr-FR", {
    timeZone: "Africa/Tunis",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export interface DayGroup<T> {
  day: string; // "LUNDI"
  label: string; // "Lundi"
  items: T[];
}

/** Cours regroupés par jour (jours sans cours omis), du lundi au dimanche. */
export function groupByDay<T extends { dayOfWeek: string | null; startTime: string | Date }>(
  sessions: T[]
): DayGroup<T>[] {
  const groups: DayGroup<T>[] = DAYS.map((day, i) => ({ day, label: LABELS[i], items: [] }));
  for (const s of sessions) {
    groups[dayIndex(s.dayOfWeek, s.startTime)].items.push(s);
  }
  for (const g of groups) {
    g.items.sort((a, b) => startHHMM(a.startTime).localeCompare(startHHMM(b.startTime)));
  }
  return groups.filter((g) => g.items.length > 0);
}