"use client";

import { useEffect } from "react";
import Link from "next/link";

// Affiché automatiquement par Next.js si une erreur survient dans une page
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Erreur de page :", error);
  }, [error]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#0a0a0a] px-6 text-center text-white">
      <p className="text-5xl">⚠️</p>
      <h1 className="mt-4 text-2xl font-black">Oups, un problème est survenu</h1>
      <p className="mt-2 max-w-md text-sm text-zinc-400">
        La page n&apos;a pas pu se charger. Réessayez dans un instant ; si le problème persiste,
        contactez l&apos;accueil au 20 328 516.
      </p>
      <div className="mt-6 flex gap-3">
        <button
          onClick={reset}
          className="rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-bold text-black hover:bg-amber-300"
        >
          Réessayer
        </button>
        <Link
          href="/"
          className="rounded-xl border border-zinc-700 px-5 py-2.5 text-sm font-semibold text-zinc-200 hover:border-amber-400 hover:text-amber-400"
        >
          Retour à l&apos;accueil
        </Link>
      </div>
    </main>
  );
}