/**
 * Écran affiché tout de suite quand on ouvre « Prédiction fidélité »,
 * pendant que le serveur prépare la page (calcul des indicateurs + appel de l'API ML).
 * Sur l'offre gratuite de Render, l'API peut mettre jusqu'à ~1 minute à se réveiller :
 * sans cet écran, le bouton semblait « ne rien faire » (surtout sur téléphone).
 */
export default function ChargementPrediction() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-5 bg-zinc-950 px-6 text-center text-white">
      <div
        className="h-12 w-12 animate-spin rounded-full border-4 border-zinc-800 border-t-amber-400"
        aria-hidden="true"
      />
      <div className="space-y-1.5">
        <p className="text-lg font-bold">Analyse des adhérents en cours…</p>
        <p className="mx-auto max-w-sm text-sm text-zinc-400">
          Cela peut prendre jusqu&apos;à une minute la première fois, le temps que le service de
          prédiction se réveille.
        </p>
      </div>
    </div>
  );
}
