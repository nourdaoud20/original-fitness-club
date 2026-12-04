"""
Préparation de l'étape 6 – JSON de démonstration pour l'interface admin
======================================================================

L'API Flask (étape 6, vue en TP) renverra un JSON au front. En attendant, ce script
produit EXACTEMENT le même format avec le VRAI modèle final, appliqué à des lignes du test.
Seuls les noms, matricules et dates de fin sont fictifs (ce sont des données de démo).

Le jour où l'API Flask est prête, le front lit le même JSON depuis l'API au lieu du fichier :
l'interface ne change pas.

Entrées : ml/modeles/modele_final.pkl + modele_final.json, ml/data/test.csv
Sortie  : src/data/predictions-demo.json   (lu par la page /admin/analytics)

Lancer : python ml/predictions_demo.py
"""

import json
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

DOSSIER = Path(__file__).parent
RACINE = DOSSIER.parent
SORTIE = RACINE / "src" / "data" / "predictions-demo.json"
AUJOURD_HUI = date(2026, 12, 3)
rng = np.random.default_rng(7)

modele = joblib.load(DOSSIER / "modeles" / "modele_final.pkl")
fiche = json.loads((DOSSIER / "modeles" / "modele_final.json").read_text(encoding="utf-8"))
FEATURES = fiche["features"]

# Libellés lisibles par l'admin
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


def raison(feature: str, v: float) -> str | None:
    """Phrase compréhensible pour une feature qui fait BAISSER la fidélité."""
    textes = {
        "jours_sans_presence_fin": f"Aucune séance depuis {int(v)} jours",
        "seances_par_semaine": f"Seulement {v:.1f} séance(s) par semaine".replace(".", ","),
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


def niveau(risque: float) -> str:
    return "eleve" if risque >= 0.6 else "moyen" if risque >= 0.4 else "faible"


# --- Contribution de chaque feature (régression logistique : poids × valeur standardisée) ---
test = pd.read_csv(DOSSIER / "data" / "test.csv")
X = test[FEATURES]
risques = modele.predict_proba(X)[:, list(modele.classes_).index(0)]
standardisation = modele.named_steps["standardisation"]
poids = modele.named_steps["modele"].coef_[0]
contributions = standardisation.transform(X) * poids   # < 0 = pousse vers le départ

# Échantillon de démo : des risques élevés, moyens et faibles
test = test.assign(risque=risques)
choix = pd.concat([
    test[test["risque"] >= 0.6].sample(9, random_state=1),
    test[(test["risque"] >= 0.4) & (test["risque"] < 0.6)].sample(7, random_state=1),
    test[test["risque"] < 0.4].sample(8, random_state=1),
])

NOMS = ["Amine Ben Salah", "Sarra Trabelsi", "Youssef Gharbi", "Mariem Jlassi", "Khalil Mansour",
        "Ines Haddad", "Omar Ferchichi", "Nesrine Ayari", "Hamza Bouazizi", "Rania Chaabane",
        "Skander Mejri", "Yasmine Toumi", "Fares Belhadj", "Emna Zouari", "Aziz Hammami",
        "Salma Karray", "Mehdi Dridi", "Chaima Sassi", "Walid Kchaou", "Asma Riahi",
        "Bilel Jebali", "Olfa Ben Ammar", "Rayen Mzoughi", "Hiba Gharsalli"]

adherents = []
for k, (index, ligne) in enumerate(choix.iterrows()):
    position = test.index.get_loc(index)
    contrib = pd.Series(contributions[position], index=FEATURES).sort_values()
    negatives = [f for f, c in contrib.items() if c < -0.05 and raison(f, ligne[f])]
    risque = float(ligne["risque"])
    formule = next(f.split("_")[1] for f in FEATURES if f.startswith("formule_") and ligne[f] == 1)
    fin = AUJOURD_HUI + timedelta(days=int(rng.integers(2, 31)))
    adherents.append({
        "matricule": f"OFC-{2023 + k % 4}-{100 + k:03d}",
        "nom": NOMS[k],
        "formule": formule,
        "fin_abonnement": fin.isoformat(),
        "risque_depart": round(risque, 3),
        "niveau": niveau(risque),
        "raisons": [raison(f, ligne[f]) for f in negatives[:3]] if risque >= 0.4 else [],
        "action": (ACTIONS[negatives[0]] if negatives and risque >= 0.4
                   else "Aucune action : adhérent fidèle"),
    })

facteurs = sorted(
    ({"feature": f, "libelle": LIBELLES[f], "poids": round(float(p), 3)} for f, p in zip(FEATURES, poids)),
    key=lambda x: -abs(x["poids"]))

resultat = {
    "source": "demo",
    "genere_le": datetime.now(timezone(timedelta(hours=1))).isoformat(timespec="seconds"),
    "modele": {
        "nom": fiche["modele"],
        "date_entrainement": fiche["date_entrainement"],
        "seuil": fiche["seuil_risque_depart"],
        "scores": fiche["scores_test"],
    },
    "facteurs": facteurs,
    "adherents": sorted(adherents, key=lambda a: -a["risque_depart"]),
}
SORTIE.parent.mkdir(exist_ok=True)
SORTIE.write_text(json.dumps(resultat, indent=2, ensure_ascii=False), encoding="utf-8")
print(f"✅ {len(adherents)} adhérents de démo → {SORTIE.relative_to(RACINE)}")
print(f"   Risque élevé : {sum(a['niveau'] == 'eleve' for a in adherents)}  |  "
      f"moyen : {sum(a['niveau'] == 'moyen' for a in adherents)}  |  "
      f"faible : {sum(a['niveau'] == 'faible' for a in adherents)}")
