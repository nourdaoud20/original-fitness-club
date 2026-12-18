"use client";

import { useState, type ReactNode } from "react";

/**
 * Bloc repliable sur téléphone (formulaires longs) :
 * - téléphone : fermé par défaut, un bouton l'ouvre / le ferme ;
 * - ordinateur (lg) : toujours ouvert, le bouton est caché.
 * `forceOuvert` l'ouvre d'office (ex. on clique « Modifier » sur un cours).
 */
export default function Repliable({
  label,
  forceOuvert = false,
  children,
}: {
  label: string;
  forceOuvert?: boolean;
  children: ReactNode;
}) {
  const [ouvert, setOuvert] = useState(false);
  const visible = ouvert || forceOuvert;

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={() => setOuvert(!visible)}
        aria-expanded={visible}
        className={`w-full rounded-xl border px-4 py-3 text-sm font-bold transition lg:hidden ${
          visible
            ? "border-zinc-700 bg-zinc-900 text-zinc-300"
            : "border-dashed border-amber-400/60 bg-amber-400/5 text-amber-400"
        }`}
      >
        {visible ? "✕ Fermer le formulaire" : `+ ${label}`}
      </button>
      <div className={visible ? "" : "hidden lg:block"}>{children}</div>
    </div>
  );
}