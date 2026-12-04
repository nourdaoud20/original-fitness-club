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
 * - Si ML_API_URL est défini dans .env (ex. http://127.0.0.1:5000) :
 *   on calcule les features des VRAIS adhérents actifs (base Prisma), on les envoie
 *   à l'API Flask (POST /predict) et on renvoie sa réponse JSON.
 * - Sinon : fichier de démonstration (src/data/predictions-demo.json).
 */
export async function getPredictionsFidelite(): Promise<ResultatPredictions> {
  const url = process.env.ML_API_URL;
  if (!url) return { ok: true, predictions: demo as PredictionsFidelite };

  const adherents = await getFeaturesAdherentsActifs();
  try {
    const res = await fetch(`${url.replace(/\/$/, "")}/predict`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ adherents }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000), // l'API ne répond pas en 10 s → message d'erreur
    });
    const data = await res.json();
    if (!res.ok) {
      return { ok: false, erreur: `L'API de prédiction a refusé les données : ${data.erreur ?? res.status}` };
    }
    return { ok: true, predictions: data as PredictionsFidelite };
  } catch {
    return {
      ok: false,
      erreur: `L'API de prédiction (Flask) ne répond pas sur ${url}. Lancez-la avec : python ml/app.py`,
    };
  }
} 