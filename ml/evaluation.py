"""
Étape 5 – Comparaison des 2 modèles et choix du meilleur
========================================================

Entrées : ml/data/train.csv, ml/data/test.csv                 (découpage de l'étape 4)
          ml/modeles/regression_logistique.pkl, random_forest.pkl
Sorties : ml/modeles/modele_final.pkl                         (le modèle choisi)
          ml/modeles/modele_final.json                        (sa fiche : features, scores…)
          ml/figures/etape5_*.png                             (graphiques pour le rapport)

Ce que la salle veut : REPÉRER LES ADHÉRENTS QUI VONT PARTIR pour les relancer à temps.
La classe qui nous intéresse est donc « parti » (renouvele = 0) :
  - Précision : parmi ceux que le modèle annonce « va partir », combien partent vraiment ?
                (faible → la réception appelle des adhérents qui seraient restés)
  - Rappel    : parmi ceux qui partent vraiment, combien le modèle en a repéré ?
                (faible → des départs passent inaperçus : le plus coûteux pour la salle)
  - F1        : moyenne équilibrée de la précision et du rappel
  - Accuracy  : part de bonnes réponses en tout (renouvelé ET parti)
  - AUC       : capacité à classer un « parti » plus à risque qu'un « renouvelé »
                (0,5 = hasard, 1 = parfait), indépendante du seuil de décision

Lancer : python ml/evaluation.py
"""

import json
from datetime import date
from pathlib import Path

import joblib
import matplotlib

matplotlib.use("Agg")  # génère les images sans ouvrir de fenêtre
import matplotlib.pyplot as plt
import pandas as pd
from sklearn.metrics import (accuracy_score, confusion_matrix, f1_score, precision_score,
                             recall_score, roc_auc_score, roc_curve)
from sklearn.model_selection import StratifiedGroupKFold, cross_validate

DOSSIER = Path(__file__).parent
DONNEES = DOSSIER / "data"
MODELES = DOSSIER / "modeles"
FIGURES = DOSSIER / "figures"
FIGURES.mkdir(exist_ok=True)

CIBLE = "renouvele"
PARTI = 0                 # la classe qu'on veut repérer
SEUIL = 0.5               # risque de départ ≥ 50 % → « va partir »
ECART_NEGLIGEABLE = 0.01  # en dessous, on préfère le modèle le plus simple

BLEU, ORANGE, GRIS = "#257de0", "#f47230", "#9ca3af"
plt.rcParams.update({"figure.dpi": 120, "font.size": 9.5,
                     "axes.spines.top": False, "axes.spines.right": False})


def titre(texte: str):
    print("\n" + "=" * 70)
    print(texte)
    print("=" * 70)


# ---------------------------------------------------------------------------
# 1. Chargement
# ---------------------------------------------------------------------------
train = pd.read_csv(DONNEES / "train.csv")
test = pd.read_csv(DONNEES / "test.csv")
X_train, y_train = train.drop(columns=["matricule", CIBLE]), train[CIBLE]
X_test, y_test = test.drop(columns=["matricule", CIBLE]), test[CIBLE]
modeles = {
    "Régression logistique": joblib.load(MODELES / "regression_logistique.pkl"),
    "Random Forest": joblib.load(MODELES / "random_forest.pkl"),
}
titre("1. DONNÉES")
print(f"  Test : {len(test)} lignes jamais vues pendant l'entraînement "
      f"({(y_test == PARTI).sum()} départs réels, {(y_test == 1).sum()} renouvellements)")


def scores(y_vrai, risque_depart):
    """Toutes les métriques, calculées pour la classe « parti »."""
    y_pred = (risque_depart >= SEUIL).map({True: PARTI, False: 1})
    return {
        "Accuracy": accuracy_score(y_vrai, y_pred),
        "Précision": precision_score(y_vrai, y_pred, pos_label=PARTI),
        "Rappel": recall_score(y_vrai, y_pred, pos_label=PARTI),
        "F1": f1_score(y_vrai, y_pred, pos_label=PARTI),
        "AUC": roc_auc_score(y_vrai == PARTI, risque_depart),
    }, y_pred


# ---------------------------------------------------------------------------
# 2. Scores sur le test
# ---------------------------------------------------------------------------
titre("2. SCORES SUR LE TEST (classe « parti »)")
resultats, predictions, risques = {}, {}, {}
for nom, modele in modeles.items():
    risque = pd.Series(modele.predict_proba(X_test)[:, list(modele.classes_).index(PARTI)],
                       index=X_test.index)
    resultats[nom], predictions[nom] = scores(y_test, risque)
    risques[nom] = risque
tableau = pd.DataFrame(resultats).round(3)
print(tableau.to_string())

# ---------------------------------------------------------------------------
# 3. Matrices de confusion
# ---------------------------------------------------------------------------
titre("3. MATRICES DE CONFUSION")
matrices = {}
for nom in modeles:
    m = confusion_matrix(y_test, predictions[nom], labels=[PARTI, 1])
    matrices[nom] = m
    print(f"  {nom}")
    print(f"    Départs repérés        (vrai « parti », prédit « parti »)       : {m[0, 0]}")
    print(f"    Départs ratés          (vrai « parti », prédit « renouvelé »)   : {m[0, 1]}")
    print(f"    Fausses alertes        (vrai « renouvelé », prédit « parti »)   : {m[1, 0]}")
    print(f"    Fidèles bien reconnus  (vrai « renouvelé », prédit « renouvelé »): {m[1, 1]}")

# ---------------------------------------------------------------------------
# 4. Stabilité : validation croisée (5 découpages du train, par adhérent)
#    Un seul test peut avoir de la chance ; 5 découpages donnent une moyenne fiable.
# ---------------------------------------------------------------------------
titre("4. STABILITÉ – VALIDATION CROISÉE SUR LE TRAIN (5 découpages)")
validation = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=42)
stabilite = {}
for nom, modele in modeles.items():
    cv = cross_validate(modele, X_train, y_train, groups=train["matricule"], cv=validation,
                        scoring={"AUC": "roc_auc"}, return_train_score=True)
    stabilite[nom] = cv
    print(f"  {nom:<22} AUC = {cv['test_AUC'].mean():.3f} ± {cv['test_AUC'].std():.3f}")

# ---------------------------------------------------------------------------
# 5. Sur-apprentissage : score sur le train vs score sur des données nouvelles
# ---------------------------------------------------------------------------
titre("5. SUR-APPRENTISSAGE (overfitting)")
print("  Un modèle qui « apprend par cœur » a un score bien meilleur sur le train.")
for nom, cv in stabilite.items():
    ecart = cv["train_AUC"].mean() - cv["test_AUC"].mean()
    verdict = "✅ faible" if ecart < 0.05 else "⚠️ le modèle apprend un peu par cœur"
    print(f"  {nom:<22} AUC train {cv['train_AUC'].mean():.3f}  vs  "
          f"nouvelles données {cv['test_AUC'].mean():.3f}  → écart {ecart:.3f} ({verdict})")

# ---------------------------------------------------------------------------
# 6. Choix du meilleur modèle
#    Critère principal : F1 sur les départs (équilibre précision / rappel), puis AUC.
#    Si l'écart est négligeable, on garde le plus simple : plus rapide, plus léger,
#    et on peut expliquer à l'admin POURQUOI un adhérent est à risque.
# ---------------------------------------------------------------------------
titre("6. CHOIX DU MEILLEUR MODÈLE")
rl, rf = resultats["Régression logistique"], resultats["Random Forest"]
ecart_f1, ecart_auc = rf["F1"] - rl["F1"], rf["AUC"] - rl["AUC"]
print(f"  Écart Random Forest − Régression : F1 {ecart_f1:+.3f}  |  AUC {ecart_auc:+.3f}")
if ecart_f1 > ECART_NEGLIGEABLE and ecart_auc > -ECART_NEGLIGEABLE:
    choix = "Random Forest"
    raison = "meilleur F1 sur les départs, sans perdre en AUC"
elif ecart_f1 < -ECART_NEGLIGEABLE and ecart_auc < ECART_NEGLIGEABLE:
    choix = "Régression logistique"
    raison = "meilleur F1 sur les départs, sans perdre en AUC"
else:
    choix = "Régression logistique"
    raison = (f"scores équivalents (écarts < {ECART_NEGLIGEABLE}) → on garde le modèle le plus "
              "simple : rapide, léger, et explicable (un poids par feature)")
print(f"  🏆 Modèle choisi : {choix}")
print(f"     Raison : {raison}")

fichier_final = MODELES / "modele_final.pkl"
joblib.dump(modeles[choix], fichier_final)
fiche = {
    "modele": choix,
    "raison_du_choix": raison,
    "date_entrainement": date.today().isoformat(),
    "cible": CIBLE,
    "classe_surveillee": "parti (renouvele = 0)",
    "seuil_risque_depart": SEUIL,
    "features": list(X_train.columns),
    "scores_test": {k: round(v, 3) for k, v in resultats[choix].items()},
    "auc_validation_croisee": round(float(stabilite[choix]["test_AUC"].mean()), 3),
}
(MODELES / "modele_final.json").write_text(json.dumps(fiche, indent=2, ensure_ascii=False),
                                           encoding="utf-8")
print("  → ml/modeles/modele_final.pkl  (utilisé par l'API Flask à l'étape 6)")
print("  → ml/modeles/modele_final.json (fiche : features attendues, seuil, scores)")

# ---------------------------------------------------------------------------
# Graphiques
# ---------------------------------------------------------------------------
couleurs = {"Régression logistique": BLEU, "Random Forest": ORANGE}

# a) Scores côte à côte
fig, ax = plt.subplots(figsize=(8, 4))
valeurs = pd.DataFrame(resultats)          # valeurs exactes (arrondies une seule fois, à l'affichage)
metriques = list(valeurs.index)
largeur = 0.38
for k, nom in enumerate(modeles):
    positions = [i + (k - 0.5) * largeur for i in range(len(metriques))]
    barres = ax.bar(positions, valeurs[nom], largeur * 0.92, color=couleurs[nom], label=nom)
    for b, v in zip(barres, valeurs[nom]):
        ax.annotate(f"{v:.2f}", (b.get_x() + b.get_width() / 2, v), ha="center", va="bottom",
                    fontsize=8, xytext=(0, 2), textcoords="offset points")
ax.set_xticks(range(len(metriques)), metriques)
ax.set_ylim(0, 1.12)
ax.legend(frameon=False, loc="upper left", ncol=2)
ax.set_title("Scores sur le test (précision, rappel et F1 sur les départs)",
             loc="left", fontweight="bold", pad=12)
fig.tight_layout()
fig.savefig(FIGURES / "etape5_comparaison_scores.png", bbox_inches="tight")
plt.close(fig)

# b) Matrices de confusion
fig, axes = plt.subplots(1, 2, figsize=(9.5, 4))
for ax, nom in zip(axes, modeles):
    m = matrices[nom]
    ax.imshow(m, cmap="Blues")
    for i in range(2):
        for j in range(2):
            ax.text(j, i, m[i, j], ha="center", va="center", fontsize=13, fontweight="bold",
                    color="white" if m[i, j] > m.max() / 2 else "black")
    ax.set_xticks([0, 1], ["prédit\nparti", "prédit\nrenouvelé"])
    ax.set_yticks([0, 1], ["vrai\nparti", "vrai\nrenouvelé"])
    ax.spines[:].set_visible(False)
    ax.set_title(nom, loc="left", fontweight="bold")
fig.suptitle("Matrices de confusion sur le test", x=0.01, ha="left", fontweight="bold")
fig.tight_layout()
fig.savefig(FIGURES / "etape5_matrices_confusion.png", bbox_inches="tight")
plt.close(fig)

# c) Courbes ROC
fig, ax = plt.subplots(figsize=(5.5, 5))
for nom in modeles:
    fpr, tpr, _ = roc_curve(y_test == PARTI, risques[nom])
    ax.plot(fpr, tpr, color=couleurs[nom], linewidth=2,
            label=f"{nom} (AUC = {resultats[nom]['AUC']:.2f})")
ax.plot([0, 1], [0, 1], color=GRIS, linestyle="--", linewidth=1, label="Hasard (AUC = 0,50)")
ax.set_xlabel("Fausses alertes (part des fidèles signalés)")
ax.set_ylabel("Départs repérés (rappel)")
ax.legend(frameon=False, loc="lower right")
ax.set_title("Courbes ROC sur le test", loc="left", fontweight="bold")
fig.tight_layout()
fig.savefig(FIGURES / "etape5_courbes_roc.png", bbox_inches="tight")
plt.close(fig)
print("\n  📊 figures/etape5_comparaison_scores.png, etape5_matrices_confusion.png, "
      "etape5_courbes_roc.png")
