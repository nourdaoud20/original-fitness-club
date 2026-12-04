"use client";

/** Ouvre la fenêtre d'impression du navigateur (→ imprimer ou "Enregistrer en PDF"). */
export default function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="rounded-lg bg-amber-400 px-5 py-2.5 text-sm font-bold text-black hover:bg-amber-300 print:hidden"
    >
      🖨️ Imprimer / Enregistrer en PDF
    </button>
  );
}