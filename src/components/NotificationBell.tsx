"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

export interface NotificationItem {
  id: number;
  type: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

/** Couleur et icône selon le type de notification. */
const STYLES: Record<string, { pastille: string; icone: string }> = {
  NOUVEAU_COURS: { pastille: "bg-amber-400/15 text-amber-400", icone: "M12 5v14M5 12h14" },
  COURS_ANNULE: { pastille: "bg-red-500/15 text-red-400", icone: "M6 6l12 12M18 6L6 18" },
  COURS_MODIFIE: { pastille: "bg-sky-500/15 text-sky-400", icone: "M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4" },
  PLACE_CONFIRMEE: { pastille: "bg-emerald-500/15 text-emerald-400", icone: "M5 12l5 5L20 7" },
  ABONNEMENT_EXPIRE: { pastille: "bg-orange-500/15 text-orange-400", icone: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0" },
  FAIR_PLAY: { pastille: "bg-red-500/15 text-red-400", icone: "M12 9v4M12 17h.01M10.3 3.9L2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0" },
};

/** « à l'instant », « il y a 5 min », « il y a 3 h », puis la date. */
function quand(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `il y a ${h} h`;
  return new Date(iso).toLocaleDateString("fr-FR", {
    timeZone: "Africa/Tunis",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Cloche des notifications de l'adhérent.
 * Ouvrir la cloche marque tout comme lu (le chiffre disparaît) ; la liste reste visible.
 */
export default function NotificationBell({ notifications }: { notifications: NotificationItem[] }) {
  const router = useRouter();
  const boite = useRef<HTMLDivElement | null>(null);
  const [ouvert, setOuvert] = useState(false);
  const [toutLu, setToutLu] = useState(false);

  const nonLues = toutLu ? 0 : notifications.filter((n) => !n.isRead).length;

  // Une nouvelle notification arrive (rafraîchissement auto) → le chiffre revient
  const plusRecente = notifications[0]?.id ?? 0;
  useEffect(() => {
    setToutLu(false);
  }, [plusRecente]);

  // Fermer en cliquant à côté
  useEffect(() => {
    if (!ouvert) return;
    function dehors(e: MouseEvent) {
      if (boite.current && !boite.current.contains(e.target as Node)) setOuvert(false);
    }
    document.addEventListener("mousedown", dehors);
    return () => document.removeEventListener("mousedown", dehors);
  }, [ouvert]);

  async function basculer() {
    const vaOuvrir = !ouvert;
    setOuvert(vaOuvrir);
    if (vaOuvrir && nonLues > 0) {
      setToutLu(true);
      try {
        await fetch("/api/member/notifications", { method: "PATCH" });
        router.refresh();
      } catch {
        // pas grave : elles seront marquées lues à la prochaine ouverture
      }
    }
  }

  return (
    <div ref={boite} className="relative" onKeyDown={(e) => e.key === "Escape" && setOuvert(false)}>
      <button
        type="button"
        onClick={basculer}
        aria-label={nonLues > 0 ? `Notifications (${nonLues} nouvelles)` : "Notifications"}
        aria-expanded={ouvert}
        className="relative flex h-9 w-9 items-center justify-center rounded-full border border-zinc-700 bg-zinc-900 text-zinc-200 transition hover:border-amber-400 hover:text-amber-400"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {nonLues > 0 && (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
            {nonLues > 9 ? "9+" : nonLues}
          </span>
        )}
      </button>

      {ouvert && (
        <div className="fixed inset-x-3 top-16 z-50 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl shadow-black/60 lg:absolute lg:inset-x-auto lg:right-0 lg:top-12 lg:w-96">
          <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
            <p className="text-sm font-bold text-white">Notifications</p>
            <button
              type="button"
              onClick={() => setOuvert(false)}
              aria-label="Fermer les notifications"
              className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-800 hover:text-white"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>

          {notifications.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-zinc-400">Aucune notification pour l&apos;instant.</p>
          ) : (
            <ul className="max-h-[65vh] divide-y divide-zinc-800/80 overflow-y-auto">
              {notifications.map((n) => {
                const style = STYLES[n.type] ?? STYLES.NOUVEAU_COURS;
                return (
                  <li key={n.id} className={`flex gap-3 px-4 py-3 ${n.isRead ? "" : "bg-amber-400/[0.04]"}`}>
                    <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${style.pastille}`}>
                      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d={style.icone} />
                      </svg>
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] leading-snug text-zinc-100">{n.message}</p>
                      <p className="mt-1 text-[11px] text-zinc-500">
                        {quand(n.createdAt)}
                        {!n.isRead && <span className="ml-2 font-semibold text-amber-400">· nouveau</span>}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}