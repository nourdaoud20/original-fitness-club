"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import Pagination, { usePagination } from "@/components/Pagination";
import type { AdherentRisque, NiveauRisque, PredictionsFidelite, ResultatPredictions } from "@/lib/ml";

type Filtre = "tous" | NiveauRisque;
type Tri = "risque" | "fin";

const NIVEAUX: Record<NiveauRisque, { label: string; badge: string; barre: string }> = {
  eleve: { label: "Risque élevé", badge: "bg-red-500/15 text-red-400 border-red-500/30", barre: "bg-red-500" },
  moyen: { label: "Risque moyen", badge: "bg-amber-400/15 text-amber-400 border-amber-400/30", barre: "bg-amber-400" },
  faible: { label: "Fidèle", badge: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30", barre: "bg-emerald-500" },
};

const SCORES: { cle: string; label: string; aide: string }[] = [
  { cle: "Accuracy", label: "Accuracy", aide: "bonnes réponses en tout" },
  { cle: "Précision", label: "Précision", aide: "alertes « départ » justes" },
  { cle: "Rappel", label: "Rappel", aide: "départs réels repérés" },
  { cle: "F1", label: "F1", aide: "équilibre précision / rappel" },
  { cle: "AUC", label: "AUC", aide: "qualité du classement (1 = parfait)" },
];

/** Nombre de jours entre aujourd'hui (Tunis) et la date de fin d'abonnement. */
function joursRestants(fin: string, aujourdHui: string): number {
  return Math.round((Date.parse(fin) - Date.parse(aujourdHui)) / 86_400_000);
}

function texteJours(jours: number): string {
  if (jours < 0) return `terminé depuis ${-jours} j`;
  if (jours === 0) return "se termine aujourd'hui";
  return `dans ${jours} j`;
}

function formatDate(iso: string): string {
  const [a, m, j] = iso.slice(0, 10).split("-");
  return `${j}/${m}/${a}`;
}

function pourcent(x: number): string {
  return `${Math.round(x * 100)} %`;
}

/** Largeur CSS d'une barre : « 78% » (sans espace, sinon le navigateur l'ignore). */
function largeur(x: number): string {
  return `${Math.min(100, Math.max(0, x * 100)).toFixed(1)}%`;
}

/** Nombre au format français : 0,865 / +0,88 */
function nombre(x: number, decimales: number, signe = false): string {
  const texte = x.toLocaleString("fr-FR", {
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  });
  return signe && x > 0 ? `+${texte}` : texte;
}

export default function MlAnalyticsClient({
  resultat,
  aujourdHui,
}: {
  resultat: ResultatPredictions;
  aujourdHui: string; // AAAA-MM-JJ, calculé côté serveur en heure de Tunis
}) {
  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <header className="border-b border-zinc-800/80 bg-zinc-950/85 py-4">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Link href="/admin" className="text-xs font-semibold text-zinc-400 hover:text-amber-400">
            ← Retour à l&apos;administration
          </Link>
          <h1 className="mt-1 text-xl font-extrabold sm:text-2xl">Prédiction de fidélité</h1>
          <p className="text-xs text-zinc-400">
            Qui risque de ne pas renouveler son abonnement ?
            {resultat.ok && ` Modèle : ${resultat.predictions.modele.nom}`}
          </p>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-5 sm:space-y-8 sm:px-6 sm:py-8">
        {resultat.ok ? (
          <Tableau predictions={resultat.predictions} aujourdHui={aujourdHui} />
        ) : (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-4 text-sm text-red-200">
            <p className="font-bold">Prédictions indisponibles</p>
            <p className="mt-1">{resultat.erreur}</p>
          </div>
        )}
      </main>
    </div>
  );
}

function Tableau({ predictions, aujourdHui }: { predictions: PredictionsFidelite; aujourdHui: string }) {
  const [filtre, setFiltre] = useState<Filtre>("tous");
  const [tri, setTri] = useState<Tri>("risque");
  const [recherche, setRecherche] = useState("");

  const { adherents, facteurs, modele } = predictions;

  const compte = useMemo(() => {
    const c: Record<Filtre, number> = { tous: adherents.length, eleve: 0, moyen: 0, faible: 0 };
    for (const a of adherents) c[a.niveau]++;
    return c;
  }, [adherents]);

  const urgents = adherents.filter(
    (a) => a.niveau !== "faible" && joursRestants(a.fin_abonnement, aujourdHui) <= 7,
  ).length;

  const liste = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    return adherents
      .filter((a) => filtre === "tous" || a.niveau === filtre)
      .filter((a) => !q || a.nom.toLowerCase().includes(q) || a.matricule.toLowerCase().includes(q))
      .sort((a, b) =>
        tri === "risque"
          ? b.risque_depart - a.risque_depart
          : a.fin_abonnement.localeCompare(b.fin_abonnement),
      );
  }, [adherents, filtre, tri, recherche]);

  // 10 adhérents par page ; retour page 1 si on change le filtre, le tri ou la recherche
  const pageListe = usePagination(liste, 10, `${filtre}|${tri}|${recherche}`);

  const facteursAffiches = facteurs.slice(0, 8);
  const poidsMax = Math.max(...facteursAffiches.map((f) => Math.abs(f.poids)), 0.01);

  return (
    <>
        {predictions.source === "demo" && (
          <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-sm text-sky-200">
            <strong>Données de démonstration.</strong> Les risques sont calculés par le vrai modèle
            sur des adhérents du jeu de test ; les noms et les dates de fin sont fictifs. Les vrais
            adhérents apparaîtront quand l&apos;API Flask sera branchée.
          </div>
        )}

        {/* --- Chiffres clés --- */}
        <section className="grid grid-cols-2 gap-2 sm:gap-4 xl:grid-cols-4">
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3 sm:p-5">
            <p className="text-[10px] uppercase leading-tight tracking-wider text-zinc-400 sm:text-xs">Adhérents analysés</p>
            <p className="mt-1 text-xl font-extrabold sm:text-2xl">{compte.tous}</p>
          </div>
          <div className="rounded-2xl border border-red-500/30 bg-zinc-900/70 p-3 sm:p-5">
            <p className="text-[10px] uppercase leading-tight tracking-wider text-zinc-400 sm:text-xs">Risque élevé</p>
            <p className="mt-1 text-xl font-extrabold sm:text-2xl text-red-400">{compte.eleve}</p>
            <p className="hidden text-[11px] text-zinc-500 sm:block">risque de départ ≥ 60 %</p>
          </div>
          <div className="rounded-2xl border border-amber-400/30 bg-zinc-900/70 p-3 sm:p-5">
            <p className="text-[10px] uppercase leading-tight tracking-wider text-zinc-400 sm:text-xs">Risque moyen</p>
            <p className="mt-1 text-xl font-extrabold sm:text-2xl text-amber-400">{compte.moyen}</p>
            <p className="hidden text-[11px] text-zinc-500 sm:block">entre 40 % et 60 %</p>
          </div>
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3 sm:p-5">
            <p className="text-[10px] uppercase leading-tight tracking-wider text-zinc-400 sm:text-xs">À relancer cette semaine</p>
            <p className="mt-1 text-xl font-extrabold sm:text-2xl">{urgents}</p>
            <p className="hidden text-[11px] text-zinc-500 sm:block">à risque, fin dans 7 jours ou moins</p>
          </div>
        </section>

        {/* --- Liste des adhérents --- */}
        <section className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-amber-400">Adhérents à surveiller</h2>
            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              <input
                type="search"
                value={recherche}
                onChange={(e) => setRecherche(e.target.value)}
                placeholder="Rechercher un nom ou un matricule…"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs focus:border-amber-400 focus:outline-none sm:w-56"
              />
              <select
                value={tri}
                onChange={(e) => setTri(e.target.value as Tri)}
                aria-label="Trier la liste"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs focus:border-amber-400 focus:outline-none sm:w-auto"
              >
                <option value="risque">Trier : risque le plus élevé</option>
                <option value="fin">Trier : fin d&apos;abonnement la plus proche</option>
              </select>
            </div>
          </div>

          {/* Téléphone : pastilles sur une ligne qui défile */}
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
            {(["tous", "eleve", "moyen", "faible"] as Filtre[]).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFiltre(f)}
                className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-bold transition ${
                  filtre === f ? "bg-amber-400 text-black" : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                }`}
              >
                {f === "tous" ? "Tous" : NIVEAUX[f].label} ({compte[f]})
              </button>
            ))}
          </div>

          {liste.length === 0 ? (
            <p className="rounded-xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
              {adherents.length === 0
                ? "Aucun adhérent actif pour le moment."
                : "Aucun adhérent ne correspond."}
            </p>
          ) : (
            <>
            <ul className="space-y-3">
              {pageListe.elements.map((a) => (
                <CarteAdherent key={a.matricule} adherent={a} aujourdHui={aujourdHui} />
              ))}
            </ul>
            <Pagination {...pageListe} />
            </>
          )}
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          {/* --- Facteurs --- */}
          <section className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
            <div>
              <h2 className="text-lg font-bold text-amber-400">Ce qui influence la fidélité</h2>
              <p className="text-xs text-zinc-400">
                Poids appris par le modèle. <span className="text-sky-400">Bleu</span> : aide à
                renouveler. <span className="text-orange-400">Orange</span> : pousse au départ.
              </p>
            </div>
            <ul className="space-y-2.5">
              {facteursAffiches.map((f) => (
                <li key={f.feature}>
                  <div className="flex items-baseline justify-between gap-3 text-xs">
                    <span className="text-zinc-200">{f.libelle}</span>
                    <span className="tabular-nums text-zinc-400">{nombre(f.poids, 2, true)}</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-zinc-800">
                    <div
                      className={`h-2 rounded-full ${f.poids > 0 ? "bg-sky-500" : "bg-orange-500"}`}
                      style={{ width: largeur(Math.abs(f.poids) / poidsMax) }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </section>

          {/* --- Le modèle --- */}
          <section className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
            <div>
              <h2 className="text-lg font-bold text-amber-400">Le modèle</h2>
              <p className="text-xs text-zinc-400">
                {modele.nom} · entraîné le {formatDate(modele.date_entrainement)} · alerte
                « départ » à partir de {pourcent(modele.seuil)} de risque
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {SCORES.map((s) => (
                <div key={s.cle} className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
                  <p className="text-[11px] uppercase tracking-wider text-zinc-400">{s.label}</p>
                  <p className="text-xl font-extrabold tabular-nums">
                    {nombre(modele.scores[s.cle] ?? 0, 3)}
                  </p>
                  <p className="text-[11px] leading-tight text-zinc-500">{s.aide}</p>
                </div>
              ))}
            </div>
            <p className="hidden text-[11px] text-zinc-500 sm:block">
              Scores mesurés sur des adhérents jamais vus pendant l&apos;entraînement. Mise à jour :{" "}
              {new Date(predictions.genere_le).toLocaleString("fr-FR", { timeZone: "Africa/Tunis" })}.
            </p>
          </section>
        </div>
    </>
  );
}

function CarteAdherent({ adherent: a, aujourdHui }: { adherent: AdherentRisque; aujourdHui: string }) {
  const niveau = NIVEAUX[a.niveau];
  const jours = joursRestants(a.fin_abonnement, aujourdHui);
  const urgent = a.niveau !== "faible" && jours <= 7;

  return (
    <li className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-white">{a.nom}</p>
          <p className="text-xs text-zinc-400">
            {a.matricule} · {a.formule} · fin le {formatDate(a.fin_abonnement)}{" "}
            <span className={`whitespace-nowrap ${urgent ? "font-bold text-red-400" : ""}`}>({texteJours(jours)})</span>
          </p>
        </div>
        <span className={`whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-bold ${niveau.badge}`}>
          {niveau.label}
        </span>
      </div>

      <div className="mt-3 flex items-center gap-3">
        <div className="h-2 flex-1 rounded-full bg-zinc-800" aria-hidden="true">
          <div className={`h-2 rounded-full ${niveau.barre}`} style={{ width: largeur(a.risque_depart) }} />
        </div>
        <span className="w-28 text-right text-xs tabular-nums text-zinc-300">
          {pourcent(a.risque_depart)} de risque
        </span>
      </div>

      {a.raisons.length > 0 && (
        <ul className="mt-3 space-y-1 text-xs text-zinc-300">
          {a.raisons.map((r) => (
            <li key={r}>• {r}</li>
          ))}
        </ul>
      )}
      {a.niveau !== "faible" && (
        <p className="mt-3 rounded-lg bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
          <strong>Action conseillée :</strong> {a.action}
        </p>
      )}
    </li>
  );
}