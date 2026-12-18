"""
Étape 6 – API Flask : déploiement du modèle de fidélité
======================================================

Rôle : le site (Next.js, en JavaScript) ne peut pas ouvrir un modèle Python (.pkl).
Cette API charge le modèle final et répond en JSON :

  GET  /health    → l'API tourne-t-elle ? quel modèle est chargé ?
  POST /predict   → reçoit les features des adhérents actifs (calculées par Next.js
                    depuis la base), renvoie pour chacun : risque de départ, niveau,
                    raisons et action conseillée (même format que predictions-demo.json)

Entrées : ml/modeles/modele_final.pkl + modele_final.json (étape 5)

Lancer en local (depuis la racine du projet) :
    python -m pip install flask
    python ml/app.py            → http://127.0.0.1:5000

En ligne (Render) :
    Build  : pip install -r requirements-api.txt
    Start  : gunicorn app:app
    Variable d'environnement ML_API_KEY = clé secrète partagée avec le site (Vercel).
    Si ML_API_KEY est définie, /predict refuse toute requête sans le bon en-tête X-API-Key.
"""

import hmac
import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path

import joblib
import pandas as pd
from flask import Flask, jsonify, request

DOSSIER = Path(__file__).parent
modele = joblib.load(DOSSIER / "modeles" / "modele_final.pkl")
fiche = json.loads((DOSSIER / "modeles" / "modele_final.json").read_text(encoding="utf-8"))
FEATURES = fiche["features"]                                   # ordre exact vu à l'entraînement
FORMULES = [f.removeprefix("formule_") for f in FEATURES if f.startswith("formule_")]
FEATURES_NUMERIQUES = [f for f in FEATURES if not f.startswith("formule_")]
INDEX_PARTI = list(modele.classes_).index(0)                   # classe « parti » (renouvele = 0)
TUNIS = timezone(timedelta(hours=1))
CLE_API = os.environ.get("ML_API_KEY", "")                     # vide en local → pas de contrôle

app = Flask(__name__)

# ---------------------------------------------------------------------------
# Explications lisibles par l'admin
# ---------------------------------------------------------------------------
LIBELLES = {
    "seances_par_semaine": "Séances par semaine",
    "jours_sans_presence_fin": "Jours sans venir avant la fin",
    "taux_file_attente": "Cours trouvé complet (liste d'attente)",
    "nb_blocages_fair_play": "Blocages Fair-Play",
    "taux_presence": "Taux de présence",
    "nb_renouvellements": "Renouvellements déjà faits",
    "a_fait_bilan": "Bilan d'orientation fait",
    "fin_ramadan_ou_ete": "Fin d'abonnement en Ramadan / été",
    "nb_presences": "Nombre de présences",
    "montant_total_paye": "Montant total payé",
    "formule_Annuel": "Formule annuelle",
    "formule_Mensuel": "Formule mensuelle",
    "formule_Semestriel": "Formule semestrielle",
    "formule_Trimestriel": "Formule trimestrielle",
}

ACTIONS = {
    "jours_sans_presence_fin": "Appeler pour prendre des nouvelles et l'inviter à un cours",
    "seances_par_semaine": "Proposer un programme simple de 2 séances par semaine",
    "taux_presence": "Rappeler l'importance d'annuler à temps et proposer un créneau adapté",
    "taux_file_attente": "Proposer un créneau moins chargé (18h–19h)",
    "nb_blocages_fair_play": "Rappeler le règlement Fair-Play avec bienveillance",
    "a_fait_bilan": "Offrir un bilan d'orientation avec un coach",
    "nb_renouvellements": "Accompagner le nouvel adhérent : bilan offert + suivi la 1re semaine",
    "fin_ramadan_ou_ete": "Proposer une offre de reprise après Ramadan / l'été",
    "formule_Mensuel": "Proposer une formule trimestrielle (moins chère au mois)",
}


def raison(feature: str, v: float) -> str | None:
    """Phrase compréhensible pour une feature qui fait BAISSER la fidélité."""
    textes = {
        "jours_sans_presence_fin": f"Aucune séance depuis {int(v)} jours",
        "seances_par_semaine": ("Aucune séance depuis le début de l'abonnement" if v == 0
                                else f"Seulement {v:.1f} séance(s) par semaine".replace(".", ",")),
        "taux_presence": f"Taux de présence faible ({v:.0%})",
        "taux_file_attente": f"Cours souvent complet ({v:.0%} des réservations en liste d'attente)",
        "nb_blocages_fair_play": f"{int(v)} blocage(s) Fair-Play sur la période",
        "a_fait_bilan": "N'a jamais fait de bilan d'orientation",
        "nb_renouvellements": ("Nouvel adhérent (1re période)" if v == 0
                               else f"Seulement {int(v)} renouvellement(s)"),
        "fin_ramadan_ou_ete": "Abonnement qui se termine en période creuse (Ramadan / été)",
        "formule_Mensuel": "Formule mensuelle (engagement court)",
    }
    return textes.get(feature)


def niveau(risque: float) -> str:
    return "eleve" if risque >= 0.6 else "moyen" if risque >= 0.4 else "faible"


def preparer(adherents: list[dict]) -> pd.DataFrame:
    """Features reçues → tableau avec les colonnes EXACTES du modèle (dont le one-hot formule)."""
    lignes = []
    for a in adherents:
        f = a["features"]
        ligne = {nom: float(f[nom]) for nom in FEATURES_NUMERIQUES}
        for formule in FORMULES:
            ligne[f"formule_{formule}"] = 1 if f["formule"] == formule else 0
        lignes.append(ligne)
    return pd.DataFrame(lignes, columns=FEATURES)


def verifier(adherents) -> str | None:
    """Message d'erreur si les données reçues sont incomplètes, sinon None."""
    if not isinstance(adherents, list):
        return "Le corps doit contenir une liste « adherents »."
    attendues = set(FEATURES_NUMERIQUES) | {"formule"}
    for i, a in enumerate(adherents):
        manquantes = attendues - set((a or {}).get("features", {}))
        if manquantes:
            return f"Adhérent n°{i + 1} : features manquantes {sorted(manquantes)}"
        if a["features"]["formule"] not in FORMULES:
            return f"Adhérent n°{i + 1} : formule inconnue « {a['features']['formule']} »"
    return None


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------
@app.get("/health")
def health():
    return jsonify({"status": "ok", "modele": fiche["modele"], "features": FEATURES})


@app.post("/predict")
def predict():
    # Sécurité : seul le site (qui connaît la clé) peut demander des prédictions
    if CLE_API and not hmac.compare_digest(request.headers.get("X-API-Key", ""), CLE_API):
        return jsonify({"erreur": "Clé API manquante ou invalide."}), 401

    corps = request.get_json(silent=True) or {}
    adherents = corps.get("adherents")
    erreur = verifier(adherents)
    if erreur:
        return jsonify({"erreur": erreur}), 400

    resultats = []
    if adherents:
        X = preparer(adherents)
        risques = modele.predict_proba(X)[:, INDEX_PARTI]
        # Contribution de chaque feature : poids × valeur standardisée (< 0 = pousse au départ)
        contributions = (modele.named_steps["standardisation"].transform(X)
                         * modele.named_steps["modele"].coef_[0])
        for a, ligne, risque, contrib in zip(adherents, X.to_dict("records"), risques, contributions):
            risque = float(risque)
            freins = [f for f, c in sorted(zip(FEATURES, contrib), key=lambda p: p[1])
                      if c < -0.05 and raison(f, ligne[f])]
            if ligne["seances_par_semaine"] == 0 and "taux_presence" in freins:
                freins.remove("taux_presence")       # « 0 séance » dit déjà tout
            a_risque = risque >= 0.4
            resultats.append({
                "matricule": a.get("matricule", "—"),
                "nom": a.get("nom", "—"),
                "formule": a["features"]["formule"],
                "fin_abonnement": a.get("fin_abonnement", ""),
                "risque_depart": round(risque, 3),
                "niveau": niveau(risque),
                "raisons": [raison(f, ligne[f]) for f in freins[:3]] if a_risque else [],
                "action": (ACTIONS[freins[0]] if freins and a_risque
                           else "Aucune action : adhérent fidèle"),
            })

    poids = modele.named_steps["modele"].coef_[0]
    facteurs = sorted(({"feature": f, "libelle": LIBELLES.get(f, f), "poids": round(float(p), 3)}
                       for f, p in zip(FEATURES, poids)), key=lambda x: -abs(x["poids"]))

    return jsonify({
        "source": "api",
        "genere_le": datetime.now(TUNIS).isoformat(timespec="seconds"),
        "modele": {
            "nom": fiche["modele"],
            "date_entrainement": fiche["date_entrainement"],
            "seuil": fiche["seuil_risque_depart"],
            "scores": fiche["scores_test"],
        },
        "facteurs": facteurs,
        "adherents": sorted(resultats, key=lambda r: -r["risque_depart"]),
    })


if __name__ == "__main__":
    print(f"✅ Modèle chargé : {fiche['modele']} ({len(FEATURES)} features)")
    app.run(host="127.0.0.1", port=5000, debug=False)