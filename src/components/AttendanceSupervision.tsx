"use client";

import { useCallback, useEffect, useState } from "react";

type Phase = "UPCOMING" | "ONGOING" | "FINISHED" | "CANCELLED";

interface SupervisedSeance {
  sessionId: number;
  title: string;
  coachName: string;
  start: string;
  end: string;
  capacity: number;
  phase: Phase;
  counts: { present: number; expected: number; absent: number; waitlist: number };
  roster: { id: number; status: string; name: string; matricule: string | null }[];
}

const PHASE_STYLE: Record<Phase, { label: string; cls: string }> = {
  UPCOMING: { label: "À venir", cls: "bg-zinc-800 text-zinc-300" },
  ONGOING: { label: "EN COURS", cls: "bg-emerald-500/20 text-emerald-300" },
  FINISHED: { label: "Terminée", cls: "bg-sky-500/20 text-sky-300" },
  CANCELLED: { label: "Annulée", cls: "bg-red-500/20 text-red-300" },
};

const STATUS_STYLE: Record<string, { label: string; cls: string }> = {
  PRESENT: { label: "✓ Présent", cls: "text-emerald-300" },
  CONFIRMED: { label: "Attendu", cls: "text-zinc-300" },
  ABSENT: { label: "✕ Absent", cls: "text-red-300" },
  WAITLIST: { label: "File d'attente", cls: "text-amber-300" },
  CANCELLED: { label: "Libéré (annulation)", cls: "text-zinc-500" },
};

/** "19:30" à l'heure de Tunis */
function hhmm(iso: string): string {
  return new Date(iso).toLocaleTimeString("fr-FR", {
    timeZone: "Africa/Tunis",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Supervision du pointage en direct : séances du jour + scans QR validés par les coachs.
 * Se met à jour toute seule toutes les 10 secondes (sans recharger la page).
 */
export default function AttendanceSupervision({ intervalMs = 10_000 }: { intervalMs?: number }) {
  const [data, setData] = useState<{ generatedAt: string; seances: SupervisedSeance[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/reception/attendance", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Erreur de chargement");
      setData(json);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur réseau");
    }
  }, []);

  useEffect(() => {
    load();
    const id = window.setInterval(load, intervalMs);
    return () => window.clearInterval(id);
  }, [load, intervalMs]);

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-amber-400">Supervision du Pointage · En Direct</h2>
          <p className="text-xs text-zinc-400">Séances d&apos;aujourd&apos;hui · scans QR validés par les coachs</p>
        </div>
        <span className="inline-flex items-center gap-2 text-[11px] text-zinc-400">
          <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
          {data ? `Mis à jour à ${hhmm(data.generatedAt)}` : "Chargement..."}
        </span>
      </div>

      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}

      {data && data.seances.length === 0 && (
        <p className="mt-4 text-sm text-zinc-500">Aucun cours collectif programmé aujourd&apos;hui.</p>
      )}

      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        {data?.seances.map((o) => (
          <div key={o.sessionId} className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-white">{o.title}</p>
                <p className="text-xs text-zinc-400">
                  {hhmm(o.start)} - {hhmm(o.end)} · Coach {o.coachName}
                </p>
              </div>
              <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${PHASE_STYLE[o.phase].cls}`}>
                {PHASE_STYLE[o.phase].label}
              </span>
            </div>

            {o.phase === "CANCELLED" ? (
              <p className="mt-3 text-xs text-red-300">Séance annulée aujourd&apos;hui.</p>
            ) : (
              <>
                <div className="mt-3 flex flex-wrap gap-3 text-xs">
                  <span className="font-semibold text-emerald-300">{o.counts.present} présents</span>
                  <span className="text-zinc-300">{o.counts.expected} attendus</span>
                  <span className="text-red-300">{o.counts.absent} absents</span>
                  {o.counts.waitlist > 0 && (
                    <span className="text-amber-300">{o.counts.waitlist} en attente</span>
                  )}
                  <span className="text-zinc-500">/ {o.capacity} places</span>
                </div>

                {o.roster.length === 0 ? (
                  <p className="mt-3 text-xs text-zinc-500">Aucun inscrit.</p>
                ) : (
                  <ul className="mt-3 max-h-40 space-y-1 overflow-y-auto pr-1">
                    {o.roster.map((r) => {
                      const st = STATUS_STYLE[r.status] ?? STATUS_STYLE.CONFIRMED;
                      return (
                        <li key={r.id} className="flex items-center justify-between text-xs">
                          <span className="text-white">
                            {r.name} <span className="font-mono text-zinc-500">{r.matricule}</span>
                          </span>
                          <span className={`font-semibold ${st.cls}`}>{st.label}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}