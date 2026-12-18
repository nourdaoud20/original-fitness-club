"use client";

import { useState } from "react";

export type CoursVitrine = {
  id: number;
  title: string;
  coachName: string;
  capacity: number;
  timeRange: string; // "18:30 - 19:30" (heure de Tunis)
  isOngoing: boolean;
};

export type JourVitrine = {
  day: string; // "Lundi"
  label: string; // "Lundi"
  items: CoursVitrine[];
};

/**
 * Planning de la vitrine.
 * - Téléphone : on choisit le jour (aujourd'hui par défaut) → liste compacte des cours.
 * - Tablette / ordinateur : une colonne par jour, côte à côte.
 */
export default function PlanningVitrine({ jours, jourActuel }: { jours: JourVitrine[]; jourActuel: string }) {
  const jourInitial = jours.some((j) => j.day === jourActuel) ? jourActuel : jours[0]?.day;
  const [jourChoisi, setJourChoisi] = useState(jourInitial);
  const jourAffiche = jours.find((j) => j.day === jourChoisi) ?? jours[0];

  if (!jourAffiche) return null;

  return (
    <>
      {/* --- Téléphone : sélecteur de jour + liste compacte --- */}
      <div className="sm:hidden">
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="tablist" aria-label="Jour">
          {jours.map((j) => (
            <button
              key={j.day}
              type="button"
              role="tab"
              aria-selected={j.day === jourAffiche.day}
              onClick={() => setJourChoisi(j.day)}
              className={`shrink-0 rounded-full px-4 py-2 text-xs font-bold transition ${
                j.day === jourAffiche.day
                  ? "bg-amber-400 text-black"
                  : "border border-zinc-800 bg-zinc-900 text-zinc-300"
              }`}
            >
              {j.label.slice(0, 3)}
              {j.day === jourActuel && <span className="ml-1 text-[10px] font-semibold">· auj.</span>}
            </button>
          ))}
        </div>

        <ul className="mt-3 divide-y divide-zinc-800 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60">
          {jourAffiche.items.map((c) => (
            <li key={c.id} className={`flex items-center gap-3 px-4 py-3 ${c.isOngoing ? "bg-amber-400/10" : ""}`}>
              <span className="w-[4.5rem] shrink-0 whitespace-pre-line text-xs font-black leading-tight text-amber-400">
                {c.timeRange.replace(" - ", "\n")}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-extrabold text-white">{c.title}</p>
                <p className="truncate text-xs text-zinc-400">Coach {c.coachName}</p>
              </div>
              {c.isOngoing ? (
                <span className="shrink-0 rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-black text-black">
                  EN COURS
                </span>
              ) : (
                <span className="shrink-0 text-[11px] text-zinc-500">{c.capacity} pl.</span>
              )}
            </li>
          ))}
        </ul>
      </div>

      {/* --- Tablette / ordinateur : colonnes par jour --- */}
      <div className="hidden items-start gap-4 sm:grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {jours.map((group) => (
          <div key={group.day} className="rounded-2xl border border-zinc-800 bg-zinc-950/40 p-3">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-black uppercase tracking-wider text-amber-400">
              {group.label}
              <span className="text-xs font-semibold normal-case tracking-normal text-zinc-500">
                · {group.items.length} cours
              </span>
            </h3>
            <div className="flex flex-col gap-3">
              {group.items.map((c) => (
                <div
                  key={c.id}
                  className={`rounded-2xl border p-5 transition ${
                    c.isOngoing
                      ? "border-amber-400 bg-amber-400/10"
                      : "border-zinc-800 bg-zinc-900/60 hover:border-zinc-700"
                  }`}
                >
                  <div className="flex items-center gap-2 border-b border-zinc-800 pb-3">
                    <span className="text-xs font-black uppercase tracking-wider text-amber-400">{c.timeRange}</span>
                    {c.isOngoing && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-black text-black">
                        EN COURS
                      </span>
                    )}
                  </div>
                  <h4 className="mt-3 text-lg font-extrabold text-white">{c.title}</h4>
                  <p className="text-sm text-zinc-400">Coach {c.coachName}</p>
                  <p className="mt-4 text-xs text-zinc-500">
                    {c.capacity} places · réservation dans l&apos;espace adhérent
                  </p>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}