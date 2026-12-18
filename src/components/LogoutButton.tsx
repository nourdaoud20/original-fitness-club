"use client";

import { useRouter } from "next/navigation";

/** Bouton de déconnexion. `compact` = icône seule (barre du haut sur téléphone). */
export default function LogoutButton({ compact = false }: { compact?: boolean }) {
  const router = useRouter();

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  if (compact) {
    return (
      <button
        onClick={logout}
        aria-label="Se déconnecter"
        title="Se déconnecter"
        className="flex h-9 w-9 items-center justify-center rounded-full border border-neutral-700 bg-neutral-900 text-neutral-300 transition hover:border-red-500 hover:text-red-400"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3v9" />
          <path d="M6.3 6.3a8 8 0 1 0 11.4 0" />
        </svg>
      </button>
    );
  }

  return (
    <button
      onClick={logout}
      className="rounded-lg border border-neutral-700 bg-neutral-900 px-4 py-2 text-sm font-medium text-neutral-300 transition hover:border-red-500 hover:text-red-400"
    >
      Se déconnecter
    </button>
  );
}