"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Rafraîchit la page toute seule (Server Components) :
 * - toutes les `intervalMs` millisecondes (30 s par défaut)
 * - dès qu'on revient sur l'onglet du navigateur
 * → "EN COURS", alertes, jauges et bascule de la réservation sur la semaine suivante
 *   suivent l'heure réelle, sans appuyer sur F5.
 * Les formulaires en cours de saisie ne sont PAS vidés (router.refresh garde l'état React).
 */
export default function AutoRefresh({ intervalMs = 30_000 }: { intervalMs?: number }) {
  const router = useRouter();

  useEffect(() => {
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") router.refresh();
    };

    const id = window.setInterval(refreshIfVisible, intervalMs);
    document.addEventListener("visibilitychange", refreshIfVisible);

    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [router, intervalMs]);

  return null; // composant invisible
}