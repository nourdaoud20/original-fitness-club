import demo from "@/data/predictions-demo.json";
import { getFeaturesAdherentsActifs } from "@/lib/mlFeatures";

/**
 * Format du JSON renvoyé par le module ML (prédiction de fidélité).
 * C'est le « contrat » entre Python et le front : l'API Flask (étape 6)
 * renverra exactement cette structure.
 */
export type NiveauRisque = "eleve" | "moyen" | "faible";

export type AdherentRisque = {
  matricule: string;
  nom: string;
  formule: string;
  fin_abonnement: string; // AAAA-MM-JJ
  risque_depart: number; // probabilité de NE PAS renouveler, entre 0 et 1
  niveau: NiveauRisque;
  raisons: string[];
  action: string;
};

export type FacteurFidelite = {
  feature: string;
  libelle: string;
  poids: number; // > 0 favorise le renouvellement, < 0 le freine
};

export type PredictionsFidelite = {
  source: "demo" | "api";
  genere_le: string;
  modele: {
    nom: string;
    date_entrainement: string;
    seuil: number;
    scores: Record<string, number>;
  };
  facteurs: FacteurFidelite[];
  adherents: AdherentRisque[];
};

export type ResultatPredictions =
  | { ok: true; predictions: PredictionsFidelite }
  | { ok: false; erreur: string };

/**
 * Récupère les prédictions de fidélité.
 * - Si ML_API_URL est défini (.env en local, variables Vercel en ligne) :
 *   on calcule les features des VRAIS adhérents actifs (base Prisma), on les envoie
 *   à l'API Flask (POST /predict) et on renvoie sa réponse JSON.
 *   ML_API_KEY (optionnelle) est envoyée dans l'en-tête X-API-Key : l'API en ligne
 *   refuse les requêtes qui ne l'ont pas.
 * - Sinon : fichier de démonstration (src/data/predictions-demo.json).
 */
export async function getPredictionsFidelite(): Promise<ResultatPredictions> {
  const url = process.env.ML_API_URL;
  if (!url) return { ok: true, predictions: demo as PredictionsFidelite };

  const adherents = await getFeaturesAdherentsActifs();
  try {
    const res = await fetch(`${url.replace(/\/$/, "")}/predict`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(process.env.ML_API_KEY ? { "X-API-Key": process.env.ML_API_KEY } : {}),
      },
      body: JSON.stringify({ adherents }),
      cache: "no-store",
      // 60 s : l'offre gratuite de Render met l'API en veille ; le réveil prend ~50 s
      signal: AbortSignal.timeout(60_000),
    });
    const data = await res.json();
    if (!res.ok) {
      return { ok: false, erreur: `L'API de prédiction a refusé les données : ${data.erreur ?? res.status}` };
    }
    return { ok: true, predictions: data as PredictionsFidelite };
  } catch {
    const enLocal = /127\.0\.0\.1|localhost/.test(url);
    return {
      ok: false,
      erreur: enLocal
        ? `L'API de prédiction (Flask) ne répond pas sur ${url}. Lancez-la avec : python ml/app.py`
        : "L'API de prédiction est en train de se réveiller (hébergement gratuit). Rechargez la page dans une minute.",
    };
  }
}