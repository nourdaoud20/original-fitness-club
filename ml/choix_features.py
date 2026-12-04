"""
Étape 3 – Choix des features
============================

Entrée  : ml/data/adherents_propre.csv   (sortie de l'étape 2)
Sortie  : ml/data/adherents_features.csv (X + y, prêt pour l'étape 4)
          ml/figures/etape3_*.png        (graphiques pour le rapport)

Cible (y) : renouvele (1 = a renouvelé, 0 = parti)
Features (X) : on part des 25 autres colonnes et on applique 4 règles :
  Règle 1 – Retirer ce qui n'a pas de sens pour le modèle (identifiant, dates brutes)
  Règle 2 – Retirer les doublons d'information (formules exactes, puis corrélation > 0,8)
  Règle 3 – Retirer ce qui n'a presque aucun lien avec la cible
  Règle 4 – Vérifier que chaque feature est connue au moment de la prédiction
Puis on encode le texte restant (one-hot) pour que le modèle puisse le lire.

Lancer : python ml/choix_features.py
"""

from pathlib import Path

import matplotlib

matplotlib.use("Agg")  # génère les images sans ouvrir de fenêtre
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from scipy.stats import chi2_contingency

DOSSIER = Path(__file__).parent
ENTREE = DOSSIER / "data" / "adherents_propre.csv"
SORTIE = DOSSIER / "data" / "adherents_features.csv"
FIGURES = DOSSIER / "figures"
FIGURES.mkdir(exist_ok=True)

CIBLE = "renouvele"
SEUIL_REDONDANCE = 0.8   # deux features corrélées à plus de 0,8 disent la même chose
SEUIL_PERTINENCE = 0.05  # |corrélation| avec la cible en dessous → lien négligeable
SEUIL_CRAMER = 0.10      # V de Cramér < 0,1 → lien négligeable (convention de Cohen)

BLEU, ORANGE, GRIS = "#257de0", "#f47230", "#9ca3af"
plt.rcParams.update({"figure.dpi": 120, "font.size": 9.5,
                     "axes.spines.top": False, "axes.spines.right": False})


def titre(texte: str):
    print("\n" + "=" * 66)
    print(texte)
    print("=" * 66)


def retirer(colonne: str, raison: str):
    features.remove(colonne)
    retirees.append((colonne, raison))
    print(f"  ✗ {colonne:<24} {raison}")


def v_de_cramer(colonne: pd.Series, cible: pd.Series) -> float:
    """Force du lien entre une colonne TEXTE et la cible (0 = aucun lien, 1 = lien parfait)."""
    tableau = pd.crosstab(colonne, cible)
    chi2 = chi2_contingency(tableau)[0]
    return float(np.sqrt(chi2 / (len(colonne) * (min(tableau.shape) - 1))))


df = pd.read_csv(ENTREE)
y = df[CIBLE]
features = [c for c in df.columns if c != CIBLE]
retirees = []

titre("0. DÉPART")
print(f"  {len(df)} lignes  |  cible : {CIBLE}  |  {len(features)} colonnes candidates")

# ---------------------------------------------------------------------------
# Règle 1 – Pas de sens pour le modèle
# ---------------------------------------------------------------------------
titre("RÈGLE 1 – Identifiant et dates brutes")
retirer("matricule", "identifiant : le modèle apprendrait des numéros, pas des comportements")
for col in ["date_inscription", "date_debut_periode", "date_fin_periode"]:
    retirer(col, "date brute : l'info utile est déjà dans mois_inscription / "
                 "anciennete_mois / fin_ramadan_ou_ete")

# ---------------------------------------------------------------------------
# Règle 2 – Doublons d'information
#   a) colonnes calculées à partir d'autres colonnes (formule exacte)
#   b) colonnes numériques corrélées à plus de 0,8 : on garde la plus liée à la cible
# ---------------------------------------------------------------------------
titre("RÈGLE 2 – Doublons d'information")
print("  a) Colonnes qui se calculent à partir d'autres :")
assert (df["nb_absences"] == df["nb_reservations"] - df["nb_presences"]).all()
retirer("nb_absences", "= nb_reservations − nb_presences")
assert df.groupby("formule")["duree_mois"].nunique().eq(1).all()
retirer("duree_mois", "toujours la même pour une formule (Trimestriel = 3 mois)")
retirer("montant_periode", "toujours le même pour une formule (Trimestriel = 220 DT)")
retirer("nb_file_attente", "taux_file_attente garde l'info, sans dépendre du nombre de réservations")

print(f"\n  b) Paires de colonnes numériques corrélées à plus de {SEUIL_REDONDANCE} :")
numeriques = [c for c in features if pd.api.types.is_numeric_dtype(df[c])]
correlations = df[numeriques].corr()
lien_cible = df[numeriques].corrwith(y).abs()
paires = sorted(
    ((a, b, correlations.loc[a, b]) for i, a in enumerate(numeriques) for b in numeriques[i + 1:]
     if abs(correlations.loc[a, b]) > SEUIL_REDONDANCE),
    key=lambda p: -abs(p[2]))
for a, b, r in paires:
    if a in features and b in features:
        perdante, gagnante = (a, b) if lien_cible[a] < lien_cible[b] else (b, a)
        print(f"    {a} ↔ {b} : r = {r:.2f}  → on garde {gagnante} "
              f"(lien cible {lien_cible[gagnante]:.2f} > {lien_cible[perdante]:.2f})")
        retirer(perdante, f"redondante avec {gagnante} (r = {r:.2f})")

# Graphique : matrice de corrélation des colonnes numériques (avant la règle 2b)
fig, ax = plt.subplots(figsize=(9, 7.5))
image = ax.imshow(correlations, cmap="RdBu_r", vmin=-1, vmax=1)
ax.set_xticks(range(len(numeriques)), numeriques, rotation=55, ha="right", fontsize=8)
ax.set_yticks(range(len(numeriques)), numeriques, fontsize=8)
for i in range(len(numeriques)):
    for j in range(len(numeriques)):
        r = correlations.iloc[i, j]
        if i != j and abs(r) > SEUIL_REDONDANCE:
            ax.text(j, i, f"{r:.2f}", ha="center", va="center", fontsize=7, color="white")
ax.spines[:].set_visible(False)
fig.colorbar(image, ax=ax, shrink=0.8, label="corrélation")
ax.set_title(f"Corrélation entre features (valeurs affichées : |r| > {SEUIL_REDONDANCE})",
             loc="left", fontweight="bold")
fig.tight_layout()
fig.savefig(FIGURES / "etape3_matrice_correlation.png", bbox_inches="tight")
plt.close(fig)

# ---------------------------------------------------------------------------
# Règle 3 – Lien avec la cible
#   nombres : corrélation de Pearson   |   texte : V de Cramér
# ---------------------------------------------------------------------------
titre("RÈGLE 3 – Lien avec la cible")
numeriques = [c for c in features if pd.api.types.is_numeric_dtype(df[c])]
textes = [c for c in features if c not in numeriques]
lien = df[numeriques].corrwith(y).sort_values()

print(f"  Colonnes numériques (|corrélation| < {SEUIL_PERTINENCE} → négligeable) :")
for col, r in lien.items():
    print(f"    {col:<24} r = {r:+.3f}")
for col, r in lien.items():
    if abs(r) < SEUIL_PERTINENCE:
        retirer(col, f"lien négligeable avec la cible (r = {r:+.3f})")

print(f"\n  Colonnes texte (V de Cramér < {SEUIL_CRAMER} → négligeable) :")
for col in textes:
    v = v_de_cramer(df[col], y)
    taux = df.groupby(col)[CIBLE].mean().round(2).to_dict()
    print(f"    {col:<18} V = {v:.3f}   taux de renouvellement : {taux}")
    if v < SEUIL_CRAMER:
        retirer(col, f"lien négligeable avec la cible (V = {v:.3f})")

# Graphique : lien de chaque feature numérique candidate avec la cible
fig, ax = plt.subplots(figsize=(7.5, 5))
couleurs = [GRIS if abs(r) < SEUIL_PERTINENCE else (BLEU if r > 0 else ORANGE) for r in lien]
ax.barh(lien.index, lien.values, color=couleurs, height=0.6)
for k, r in enumerate(lien.values):
    ax.annotate(f"{r:+.2f}", (r, k), va="center", ha="left" if r >= 0 else "right",
                xytext=(4 if r >= 0 else -4, 0), textcoords="offset points", fontsize=8)
for s in (-SEUIL_PERTINENCE, SEUIL_PERTINENCE):
    ax.axvline(s, color=GRIS, linestyle="--", linewidth=1)
ax.axvline(0, color="#6b7280", linewidth=1)
ax.set_xlim(-0.6, 0.6)
ax.set_title("Corrélation avec « renouvele » (gris = négligeable, retirée)",
             loc="left", fontweight="bold")
fig.tight_layout()
fig.savefig(FIGURES / "etape3_lien_cible.png", bbox_inches="tight")
plt.close(fig)

# ---------------------------------------------------------------------------
# Règle 4 – Connue au moment de la prédiction ?
# ---------------------------------------------------------------------------
titre("RÈGLE 4 – Disponible au moment de la prédiction")
print("  La prédiction se fait à la fin d'une période d'adhésion, AVANT que l'adhérent")
print("  décide de renouveler. Toutes les features gardées sont connues à ce moment-là")
print("  (comptes de la période, historique passé) → aucune « fuite » de la réponse.")

# ---------------------------------------------------------------------------
# Encodage : le texte restant devient des colonnes 0/1 (one-hot)
# ---------------------------------------------------------------------------
titre("ENCODAGE ONE-HOT")
X = df[features]
textes = [c for c in features if not pd.api.types.is_numeric_dtype(df[c])]
X = pd.get_dummies(X, columns=textes, dtype=int)
for col in textes:
    nouvelles = [c for c in X.columns if c.startswith(col + "_")]
    print(f"  {col} → {', '.join(nouvelles)}")
    print(f"    (ex. un adhérent en Trimestriel : formule_Trimestriel = 1, les autres = 0)")

# ---------------------------------------------------------------------------
# Résultat
# ---------------------------------------------------------------------------
titre("RÉSULTAT")
print(f"  Colonnes retirées : {len(retirees)}")
print(f"  Features gardées  : {len(features)}  → {X.shape[1]} colonnes après l'encodage")
for col in features:
    print(f"    ✓ {col}")

sortie = pd.concat([df[["matricule"]], X, y], axis=1)
sortie.to_csv(SORTIE, index=False, encoding="utf-8")
print(f"\n  ✅ {SORTIE.relative_to(DOSSIER.parent)} enregistré "
      f"({len(sortie)} lignes, {X.shape[1]} features + {CIBLE})")
print("  ℹ️  « matricule » est gardé dans le fichier UNIQUEMENT pour l'étape 4 :")
print("     séparer train / test par adhérent. Ce n'est pas une feature.")
print("  📊 figures/etape3_matrice_correlation.png, figures/etape3_lien_cible.png")
