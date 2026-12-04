"use client";

import { useState } from "react";

/**
 * Bouton "Réinitialiser le mot de passe" (réception / admin).
 * Affiche le mot de passe temporaire UNE seule fois, à communiquer à la personne
 * (au guichet ou par téléphone après vérification de son identité).
 */
export default function ResetPasswordButton({
  userId,
  userName,
  className = "",
}: {
  userId: number;
  userName: string;
  className?: string;
}) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ password?: string; error?: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const handleReset = async () => {
    const ok = window.confirm(
      `Réinitialiser le mot de passe de ${userName} ?\n\n` +
        "Vérifiez d'abord son identité (carte / matricule, nom, téléphone).\n" +
        "Un mot de passe temporaire sera créé ; il devra le changer à sa prochaine connexion."
    );
    if (!ok) return;

    setLoading(true);
    setCopied(false);
    try {
      const res = await fetch("/api/password-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      const data = await res.json();
      setResult(res.ok ? { password: data.tempPassword } : { error: data.error || "Erreur." });
    } catch {
      setResult({ error: "Erreur réseau." });
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!result?.password) return;
    try {
      await navigator.clipboard.writeText(result.password);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleReset}
        disabled={loading}
        className={
          className ||
          "rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 disabled:opacity-50"
        }
      >
        {loading ? "..." : "Réinit. mot de passe"}
      </button>

      {result && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setResult(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-zinc-700 bg-zinc-900 p-6 text-left shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {result.password ? (
              <>
                <h3 className="text-lg font-bold text-amber-400">Mot de passe temporaire</h3>
                <p className="mt-1 text-sm text-zinc-400">
                  À communiquer à <strong className="text-white">{userName}</strong>. Il ne sera plus
                  affiché après fermeture.
                </p>
                <p className="mt-4 select-all rounded-xl border border-amber-400/40 bg-black px-4 py-3 text-center font-mono text-2xl font-black tracking-widest text-white">
                  {result.password}
                </p>
                <p className="mt-3 text-xs text-zinc-500">
                  À la prochaine connexion, il devra choisir un nouveau mot de passe.
                </p>
                <div className="mt-5 flex gap-2">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="flex-1 rounded-lg bg-amber-400 py-2 text-sm font-bold text-black hover:bg-amber-300"
                  >
                    {copied ? "Copié ✓" : "Copier"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setResult(null)}
                    className="rounded-lg border border-zinc-700 px-4 py-2 text-sm font-semibold text-zinc-300 hover:border-zinc-500"
                  >
                    Fermer
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="text-sm text-red-300">{result.error}</p>
                <button
                  type="button"
                  onClick={() => setResult(null)}
                  className="mt-4 rounded-lg border border-zinc-700 px-4 py-2 text-sm font-semibold text-zinc-300"
                >
                  Fermer
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}