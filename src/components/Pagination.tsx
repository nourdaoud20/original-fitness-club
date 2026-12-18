"use client";

import { useMemo, useState } from "react";

/**
 * Découpe une liste en pages (pagination côté client).
 * - `cleReset` : texte qui résume la recherche et les filtres ; quand il change,
 *   on revient à la page 1 (sinon on resterait sur une page vide).
 * - Si la liste raccourcit (ex. un élément supprimé), la page reste valide.
 */
export function usePagination<T>(items: T[], parPage = 10, cleReset = "") {
  const [page, setPage] = useState(1);
  const [cleActuelle, setCleActuelle] = useState(cleReset);
  if (cleActuelle !== cleReset) {
    // Recherche ou filtre modifié → retour à la page 1 (ajustement pendant le rendu, sans effet)
    setCleActuelle(cleReset);
    setPage(1);
  }
  const totalPages = Math.max(1, Math.ceil(items.length / parPage));

  const pageCourante = Math.min(page, totalPages);
  const elements = useMemo(
    () => items.slice((pageCourante - 1) * parPage, pageCourante * parPage),
    [items, pageCourante, parPage],
  );

  return {
    elements,
    page: pageCourante,
    totalPages,
    total: items.length,
    debut: items.length === 0 ? 0 : (pageCourante - 1) * parPage + 1,
    fin: Math.min(pageCourante * parPage, items.length),
    setPage,
  };
}

/** Barre « ‹ Précédent · Page 1 / 3 (1–10 sur 25) · Suivant › ». Cachée s'il n'y a qu'une page. */
export default function Pagination({
  page,
  totalPages,
  total,
  debut,
  fin,
  setPage,
}: {
  page: number;
  totalPages: number;
  total: number;
  debut: number;
  fin: number;
  setPage: (page: number) => void;
}) {
  if (totalPages <= 1) return null;

  const bouton =
    "rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-bold text-zinc-200 transition hover:border-amber-400 hover:text-amber-400 disabled:opacity-30 disabled:hover:border-zinc-800 disabled:hover:text-zinc-200";

  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-2 pt-2">
      <button type="button" onClick={() => setPage(page - 1)} disabled={page <= 1} className={bouton}>
        ‹ <span className="hidden sm:inline">Précédent</span>
      </button>
      <p className="text-center text-xs text-zinc-400">
        Page <span className="font-bold text-white">{page}</span> / {totalPages}
        <span className="block text-[11px] text-zinc-500 sm:ml-2 sm:inline">
          {debut}–{fin} sur {total}
        </span>
      </p>
      <button
        type="button"
        onClick={() => setPage(page + 1)}
        disabled={page >= totalPages}
        className={bouton}
      >
        <span className="hidden sm:inline">Suivant</span> ›
      </button>
    </nav>
  );
}