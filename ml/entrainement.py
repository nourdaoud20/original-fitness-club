"""
Étape 4 – Choix et entraînement de 2 modèles
============================================

Entrée  : ml/data/adherents_features.csv  (sortie de l'étape 3)
Sorties : ml/data/train.csv, ml/data/test.csv          (le découpage, réutilisé à l'étape 5)
          ml/modeles/regression_logistique.pkl          (modèle 1 entraîné)
          ml/modeles/random_forest.pkl                  (modèle 2 entraîné)
          ml/figures/etape4_ce_que_les_modeles_ont_appris.png

Problème : CLASSIFICATION (renouvele = 1 ou 0) → 2 modèles de classification :
  1. Régression logistique : simple, rapide, facile à expliquer (un poids par feature)
  2. Random Forest         : 300 arbres de décision qui votent, capte les relations non linéaires

Découpage train / test : 80 % / 20 % PAR ADHÉRENT et STRATIFIÉ
  - par adhérent : toutes les lignes d'un même adhérent vont du même côté. Sinon le modèle
    « reconnaîtrait » au test un adhérent déjà vu, et son score serait faussement bon ;
  - stratifié : la part de renouvellements est la même dans le train et dans le test.

Lancer : python ml/entrainement.py
"""

from pathlib import Path

import joblib
import matplotlib

matplotlib.use("Agg")  # génère les images sans ouvrir de fenêtre
import matplotlib.pyplot as plt
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

DOSSIER = Path(__file__).parent
DONNEES = DOSSIER / "data"
MODELES = DOSSIER / "modeles"
FIGURES = DOSSIER / "figures"
MODELES.mkdir(exist_ok=True)
FIGURES.mkdir(exist_ok=True)

CIBLE = "renouvele"
GRAINE = 42   # même découpage et mêmes modèles à chaque exécution

BLEU, ORANGE = "#257de0", "#f47230"
plt.rcParams.update({"figure.dpi": 120, "font.size": 9.5,
                     "axes.spines.top": False, "axes.spines.right": False})


def titre(texte: str):
    print("\n" + "=" * 66)
    print(texte)
    print("=" * 66)


# ---------------------------------------------------------------------------
# 1. Données : X (features), y (cible), groupes (adhérent)
# ---------------------------------------------------------------------------
df = pd.read_csv(DONNEES / "adherents_features.csv")
X = df.drop(columns=["matricule", CIBLE])
y = df[CIBLE]
adherents = df["matricule"]

titre("1. DONNÉES")
print(f"  {len(df)} lignes  |  {X.shape[1]} features  |  {adherents.nunique()} adhérents")
print(f"  Features : {', '.join(X.columns)}")

# ---------------------------------------------------------------------------
# 2. Découpage train / test par adhérent
# ---------------------------------------------------------------------------
titre("2. DÉCOUPAGE TRAIN / TEST (80 % / 20 %, par adhérent, stratifié)")
# 5 paquets d'adhérents de même composition : 1 paquet (20 %) = test, les 4 autres = train
decoupe = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=GRAINE)
idx_train, idx_test = next(decoupe.split(X, y, groups=adherents))
X_train, X_test = X.iloc[idx_train], X.iloc[idx_test]
y_train, y_test = y.iloc[idx_train], y.iloc[idx_test]

communs = set(adherents.iloc[idx_train]) & set(adherents.iloc[idx_test])
print(f"  Train : {len(X_train)} lignes, {adherents.iloc[idx_train].nunique()} adhérents, "
      f"{y_train.mean():.0%} de renouvellements")
print(f"  Test  : {len(X_test)} lignes, {adherents.iloc[idx_test].nunique()} adhérents, "
      f"{y_test.mean():.0%} de renouvellements")
print(f"  Adhérents présents des deux côtés : {len(communs)}  ✅")

df.iloc[idx_train].to_csv(DONNEES / "train.csv", index=False)
df.iloc[idx_test].to_csv(DONNEES / "test.csv", index=False)
print("  → ml/data/train.csv et ml/data/test.csv enregistrés (réutilisés à l'étape 5)")

# ---------------------------------------------------------------------------
# 3. Modèle 1 : Régression logistique
#    StandardScaler met toutes les features à la même échelle (moyenne 0, écart-type 1),
#    sinon montant_total_paye (des milliers) écraserait taux_presence (entre 0 et 1).
# ---------------------------------------------------------------------------
titre("3. MODÈLE 1 – RÉGRESSION LOGISTIQUE")
regression = Pipeline([
    ("standardisation", StandardScaler()),
    ("modele", LogisticRegression(max_iter=1000, random_state=GRAINE)),
])
regression.fit(X_train, y_train)
print("  ✅ Entraîné sur le train.")

poids = pd.Series(regression.named_steps["modele"].coef_[0], index=X.columns).sort_values()
print("  Poids appris (features standardisées) :")
print("  + = augmente la chance de renouveler   |   − = la diminue")
for feature, p in poids.sort_values(key=abs, ascending=False).items():
    print(f"    {feature:<26} {p:+.2f}")

# ---------------------------------------------------------------------------
# 4. Modèle 2 : Random Forest
#    300 arbres ; chaque feuille contient au moins 5 lignes (évite d'apprendre par cœur)
# ---------------------------------------------------------------------------
titre("4. MODÈLE 2 – RANDOM FOREST")
foret = RandomForestClassifier(n_estimators=300, min_samples_leaf=5,
                               random_state=GRAINE, n_jobs=-1)
foret.fit(X_train, y_train)
print(f"  ✅ Entraîné sur le train ({foret.n_estimators} arbres).")

importance = pd.Series(foret.feature_importances_, index=X.columns).sort_values()
print("  Importance des features (part des décisions des arbres, total = 100 %) :")
for feature, imp in importance.sort_values(ascending=False).items():
    print(f"    {feature:<26} {imp:6.1%}")

# ---------------------------------------------------------------------------
# 5. Sauvegarde des 2 modèles (comparés à l'étape 5)
# ---------------------------------------------------------------------------
titre("5. SAUVEGARDE")
joblib.dump(regression, MODELES / "regression_logistique.pkl")
joblib.dump(foret, MODELES / "random_forest.pkl")
print("  → ml/modeles/regression_logistique.pkl")
print("  → ml/modeles/random_forest.pkl")

# Exemple : ce que chaque modèle prédit pour 5 périodes du test, tirées au hasard
exemples = X_test.sample(5, random_state=GRAINE)
print("\n  Exemple sur 5 lignes du test (probabilité de renouveler) :")
for index, ligne in exemples.iterrows():
    p1 = regression.predict_proba(ligne.to_frame().T)[0, 1]
    p2 = foret.predict_proba(ligne.to_frame().T)[0, 1]
    print(f"    {df.loc[index, 'matricule']}  →  Régression : {p1:.0%}   "
          f"Random Forest : {p2:.0%}   (réalité : {'renouvelé' if y_test.loc[index] else 'parti'})")
print("\n  La comparaison complète sur tout le test = étape 5.")

# ---------------------------------------------------------------------------
# Graphique : ce que chaque modèle a appris
# ---------------------------------------------------------------------------
fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(12, 5))
ax1.barh(poids.index, poids.values, color=[BLEU if p > 0 else ORANGE for p in poids], height=0.6)
ax1.axvline(0, color="#6b7280", linewidth=1)
ax1.set_title("Régression logistique : poids de chaque feature\n(bleu = favorise le renouvellement, "
              "orange = le freine)", loc="left", fontweight="bold")
ax2.barh(importance.index, importance.values, color=BLEU, height=0.6)
ax2.xaxis.set_major_formatter(matplotlib.ticker.PercentFormatter(1.0))
ax2.set_title("Random Forest : importance de chaque feature\n(part des décisions des arbres)",
              loc="left", fontweight="bold")
fig.tight_layout()
fig.savefig(FIGURES / "etape4_ce_que_les_modeles_ont_appris.png", bbox_inches="tight")
plt.close(fig)
print("  📊 figures/etape4_ce_que_les_modeles_ont_appris.png")
