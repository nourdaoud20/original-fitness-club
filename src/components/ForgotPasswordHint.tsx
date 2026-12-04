"use client";

import { useState } from "react";

/** Lien "Mot de passe oublié ?" de la page de connexion. */
export default function ForgotPasswordHint() {
  const [open, setOpen] = useState(false);

  return (
    <div className="text-center">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="text-xs text-neutral-400 underline-offset-4 hover:text-[#D4AF37] hover:underline"
      >
        Mot de passe oublié ?
      </button>

      {open && (
        <div className="mt-3 rounded-lg border border-[#D4AF37]/30 bg-[#D4AF37]/10 p-4 text-left text-sm text-neutral-200">
          <p className="font-semibold text-[#D4AF37]">Pas de panique 👋</p>
          <p className="mt-1">
            Appelez le club au{" "}
            <a href="tel:+21620328516" className="font-bold text-white hover:underline">
              20 328 516
            </a>{" "}
            ou présentez-vous à l&apos;accueil avec votre carte membre.
          </p>
          <p className="mt-2 text-xs text-neutral-400">
            Après vérification de votre identité, un mot de passe temporaire vous sera communiqué.
            Vous choisirez votre nouveau mot de passe dès la connexion.
          </p>
        </div>
      )}
    </div>
  );
}