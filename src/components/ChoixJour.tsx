"use client";

import { useState } from "react";
import type { DayGroup } from "@/lib/planning";

/** Jour d'aujourd'hui à Tunis, au format de groupByDay ("LUNDI", "MARDI"…). */
function jourTunis(): string {
  return new Date()
    .toLocaleDateString("fr-FR", { weekday: "long", timeZone: "Africa/Tunis" })
    .toUpperCase();
}

/**
 * Planning sur téléphone : un seul jour affiché à la fois.
 * Par défaut aujourd'hui ; si aucun cours aujourd'hui → le premier jour qui a des cours.
 */
export function useJourChoisi<T>(groupes: DayGroup<T>[]) {
  const [jour, setJour] = useState(jourTunis);
  const jourVisible = groupes.some((g) => g.day === jour) ? jour : groupes[0]?.day;
  return { jourVisible, setJour };
}

/** Pastilles des jours (visibles seulement sur téléphone). */
export default function ChoixJour<T>({
  groupes,
  jourVisible,
  setJour,
}: {
  groupes: DayGroup<T>[];
  jourVisible: string | undefined;
  setJour: (jour: string) => void;
}) {
  const aujourdhui = jourTunis();
  return (
    <div className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:hidden">
      {groupes.map((g) => (
        <button
          key={g.day}
          type="button"
          onClick={() => setJour(g.day)}
          aria-pressed={g.day === jourVisible}
          className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-bold transition ${
            g.day === jourVisible ? "bg-amber-400 text-black" : "bg-zinc-800 text-zinc-300"
          }`}
        >
          {g.label.slice(0, 3)}
          {g.day === aujourdhui ? " · auj." : ""}
          <span className={g.day === jourVisible ? "text-black/60" : "text-zinc-500"}> ({g.items.length})</span>
        </button>
      ))}
    </div>
  );
}