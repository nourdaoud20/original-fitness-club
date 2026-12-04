"""
Étape 2 – Nettoyage du dataset « historique des adhérents »
==========================================================

Entrée  : ml/data/adherents.csv         (données BRUTES, avec erreurs de saisie)
Sortie  : ml/data/adherents_propre.csv  (utilisé par l'étape 3 : choix des features)

On vérifie puis on corrige, dans cet ordre :
  1. Les types (dates, nombres)       → formats de date différents, texte dans un nombre
  2. Le texte                         → fautes de frappe, majuscules, espaces
  3. Les doublons                     → la même ligne saisie deux fois
  4. Les valeurs manquantes           → recalcul si possible, sinon médiane / valeur fréquente
  5. Les valeurs incohérentes         → règles métier de la salle
  6. Les valeurs aberrantes           → impossibles (supprimées) / rares (gardées)

Lancer : python ml/nettoyage.py
"""

import re
from pathlib import Path

import pandas as pd

DOSSIER = Path(__file__).parent / "data"
ENTREE = DOSSIER / "adherents.csv"
SORTIE = DOSSIER / "adherents_propre.csv"

COLONNES_DATES = ["date_inscription", "date_debut_periode", "date_fin_periode"]
COLONNES_NOMBRES = [
    "mois_inscription", "anciennete_mois", "nb_renouvellements", "duree_mois",
    "montant_periode", "montant_total_paye", "fin_ramadan_ou_ete",
    "nb_reservations", "nb_presences", "nb_absences", "taux_presence",
    "seances_par_semaine", "jours_sans_presence_fin", "nb_blocages_fair_play",
    "a_fait_bilan", "part_weekend", "nb_file_attente", "taux_file_attente", "renouvele",
]
# Valeurs officielles (catalogue et planning de la salle)
FORMULES = {"Mensuel": 1, "Trimestriel": 3, "Semestriel": 6, "Annuel": 12}
CRENEAUX = ["18h-19h", "19h-20h", "20h-22h", "Dimanche 12h"]
JOURS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Dimanche"]

bilan = {}  # récapitulatif : ce qu'on a trouvé et corrigé


def titre(texte: str):
    print("\n" + "=" * 64)
    print(texte)
    print("=" * 64)


def noter(nom: str, n: int):
    if n:
        bilan[nom] = bilan.get(nom, 0) + int(n)


# ---------------------------------------------------------------------------
# 0. Chargement
#    sep=None : le séparateur (« , » ou « ; » si le fichier a été enregistré
#    par Excel en français) est détecté automatiquement.
# ---------------------------------------------------------------------------
df = pd.read_csv(ENTREE, sep=None, engine="python", dtype=str, encoding="utf-8-sig")
nb_depart = len(df)
titre("0. CHARGEMENT")
print(f"Fichier : {ENTREE.name}")
print(f"Lignes : {nb_depart}   |   Colonnes : {df.shape[1]}   |   "
      f"Adhérents : {df['matricule'].nunique()}")

# ---------------------------------------------------------------------------
# 1. Types : dates et nombres
# ---------------------------------------------------------------------------
titre("1. TYPES DES COLONNES")
for col in COLONNES_DATES:
    texte = df[col].str.strip()
    format_fr = texte.str.match(r"^\d{1,2}/\d{1,2}/\d{4}$", na=False)
    # Chaque format est lu avec SA règle (sinon pandas peut inverser jour et mois) :
    #   « 2023-01-02 » = AAAA-MM-JJ   |   « 02/01/2023 » = JJ/MM/AAAA
    iso = pd.to_datetime(texte, format="%Y-%m-%d", errors="coerce")
    fr = pd.to_datetime(texte, format="%d/%m/%Y", errors="coerce")
    df[col] = iso.fillna(fr)
    print(f"  {col:<22} → date   ({format_fr.sum()} date(s) JJ/MM/AAAA remises au même format)")
    noter("dates au format JJ/MM/AAAA harmonisées", format_fr.sum())

for col in COLONNES_NOMBRES:
    vide_avant = df[col].isna() | (df[col].str.strip() == "")
    df[col] = pd.to_numeric(df[col], errors="coerce")
    illisibles = (df[col].isna() & ~vide_avant).sum()
    if illisibles:
        print(f"  {col:<22} → nombre ({illisibles} texte(s) illisible(s) → case vide, traitée en 4)")
        noter("texte au lieu d'un nombre", illisibles)
print(f"  {len(COLONNES_NOMBRES)} colonnes numériques converties.")

# ---------------------------------------------------------------------------
# 2. Texte : une seule écriture par valeur
# ---------------------------------------------------------------------------
titre("2. HARMONISATION DU TEXTE")


def cle(valeur):
    """« Trimestriel » → « trimestriel », « 19H - 20H » → « 19h-20h » (minuscules, sans espaces)."""
    if pd.isna(valeur):
        return None
    return re.sub(r"\s+", "", str(valeur)).lower()


correspondances = {
    "formule": {**{cle(f): f for f in FORMULES}, "trimestrielle": "Trimestriel"},
    "creneau_prefere": {cle(c): c for c in CRENEAUX},
    "jour_prefere": {cle(j): j for j in JOURS},
}
for col, table in correspondances.items():
    avant = df[col].copy()
    df[col] = df[col].map(lambda v: table.get(cle(v)) if cle(v) else None)
    corrigees = (avant.notna() & df[col].notna() & (avant != df[col])).sum()
    inconnues = (avant.notna() & df[col].isna()).sum()
    print(f"  {col:<16} {corrigees:>3} écriture(s) corrigée(s)"
          + (f", {inconnues} valeur(s) inconnue(s) → vide" if inconnues else ""))
    noter(f"{col} mal écrit(e) corrigé(e)", corrigees)
print("  Exemples : « MENSUEL », « Trimestrielle », « 19H - 20H » → Mensuel, Trimestriel, 19h-20h")

# ---------------------------------------------------------------------------
# 3. Doublons (après l'harmonisation : « 02/01/2023 » et « 2023-01-02 » sont égaux)
#    On compare TOUTES les colonnes : deux lignes identiques = saisie en double
# ---------------------------------------------------------------------------
titre("3. DOUBLONS")
doublons = df.duplicated()
print(f"  Lignes identiques (saisies deux fois) : {doublons.sum()} ligne(s) → on garde la première")
df = df[~doublons]
noter("lignes en double supprimées", doublons.sum())

# ---------------------------------------------------------------------------
# 4. Valeurs manquantes
# ---------------------------------------------------------------------------
titre("4. VALEURS MANQUANTES")
manquantes = df.isna().sum()
print(manquantes[manquantes > 0].to_string() if manquantes.any() else "  Aucune.")

# a) La cible et les dates ne se devinent pas → ligne supprimée
a_supprimer = df["renouvele"].isna() | df[COLONNES_DATES].isna().any(axis=1)
print(f"  → {a_supprimer.sum()} ligne(s) supprimée(s) (renouvele ou date manquante)")
noter("lignes sans cible ou sans date supprimées", a_supprimer.sum())
df = df[~a_supprimer].copy()


def remplir(col, masque, valeurs, explication):
    masque = masque & valeurs.notna()
    if masque.any():
        df.loc[masque, col] = valeurs[masque]
        print(f"  → {col} : {masque.sum()} vide(s) recalculé(s) ({explication})")
        noter("cases vides recalculées", masque.sum())


# b) Ce qu'on peut RECALCULER exactement à partir des autres colonnes
semaines = (df["date_fin_periode"] - df["date_debut_periode"]).dt.days / 7
remplir("formule", df["formule"].isna(),
        df["duree_mois"].map({v: k for k, v in FORMULES.items()}), "d'après duree_mois")
remplir("nb_reservations", df["nb_reservations"].isna(),
        df["nb_presences"] + df["nb_absences"], "présences + absences")
remplir("taux_presence", df["taux_presence"].isna(),
        (df["nb_presences"] / df["nb_reservations"].where(df["nb_reservations"] > 0)).round(3)
        .fillna(0), "présences ÷ réservations")
remplir("seances_par_semaine", df["seances_par_semaine"].isna(),
        (df["nb_presences"] / semaines.where(semaines > 0)).round(2), "présences ÷ semaines")
remplir("taux_file_attente", df["taux_file_attente"].isna(),
        (df["nb_file_attente"] / df["nb_reservations"].where(df["nb_reservations"] > 0)).round(3)
        .fillna(0), "file d'attente ÷ réservations")
remplir("jour_prefere", df["jour_prefere"].isna() & (df["creneau_prefere"] == "Dimanche 12h"),
        pd.Series("Dimanche", index=df.index), "créneau du dimanche")
remplir("creneau_prefere", df["creneau_prefere"].isna() & (df["jour_prefere"] == "Dimanche"),
        pd.Series("Dimanche 12h", index=df.index), "seul cours du dimanche")
# Un adhérent garde les mêmes habitudes : on reprend sa valeur d'une autre période
for col in ["creneau_prefere", "jour_prefere"]:
    remplir(col, df[col].isna(),
            df.groupby("matricule")[col].transform(lambda s: s.dropna().iloc[0] if s.notna().any() else None),
            "même adhérent, autre période")

# c) Sinon : médiane (nombres) ou valeur la plus fréquente (texte)
for col in COLONNES_NOMBRES:
    if df[col].isna().any():
        n, mediane = df[col].isna().sum(), df[col].median()
        df[col] = df[col].fillna(mediane)
        print(f"  → {col} : {n} vide(s) remplacé(s) par la médiane ({mediane})")
        noter("cases vides remplacées (médiane / valeur fréquente)", n)
for col in ["formule", "creneau_prefere", "jour_prefere"]:
    if df[col].isna().any():
        n, frequente = df[col].isna().sum(), df[col].mode()[0]
        df[col] = df[col].fillna(frequente)
        print(f"  → {col} : {n} vide(s) remplacé(s) par la valeur la plus fréquente (« {frequente} »)")
        noter("cases vides remplacées (médiane / valeur fréquente)", n)

# ---------------------------------------------------------------------------
# 5. Valeurs incohérentes : règles métier de la salle
#    Une ligne qui viole une règle = erreur de saisie → supprimée
# ---------------------------------------------------------------------------
titre("5. VALEURS INCOHÉRENTES (règles métier)")
comptes = ["nb_reservations", "nb_presences", "nb_absences", "nb_renouvellements",
           "jours_sans_presence_fin", "nb_blocages_fair_play", "seances_par_semaine",
           "anciennete_mois", "nb_file_attente"]
regles = {
    "renouvele vaut 0 ou 1":                    df["renouvele"].isin([0, 1]),
    "colonnes oui/non valent 0 ou 1":
        df["fin_ramadan_ou_ete"].isin([0, 1]) & df["a_fait_bilan"].isin([0, 1]),
    "duree_mois correspond à la formule":       df["duree_mois"] == df["formule"].map(FORMULES),
    "montants strictement positifs":            (df["montant_periode"] > 0) & (df["montant_total_paye"] > 0),
    "montant total ≥ montant de la période":    df["montant_total_paye"] >= df["montant_periode"],
    "aucun compteur négatif":                   (df[comptes] >= 0).all(axis=1),
    "présences ≤ réservations":                 df["nb_presences"] <= df["nb_reservations"],
    "absences = réservations − présences":
        df["nb_absences"] == df["nb_reservations"] - df["nb_presences"],
    "taux (présence, attente, week-end) ∈ [0;1]":
        df[["taux_presence", "taux_file_attente", "part_weekend"]].apply(lambda s: s.between(0, 1)).all(axis=1),
    "mois_inscription entre 1 et 12":           df["mois_inscription"].between(1, 12),
    "début de période ≥ date d'inscription":    df["date_debut_periode"] >= df["date_inscription"],
    "fin de période > début de période":        df["date_fin_periode"] > df["date_debut_periode"],
}
valides = pd.Series(True, index=df.index)
for nom, ok in regles.items():
    print(f"  {'✅' if ok.all() else '❌'} {nom:<46} {(~ok).sum():>3} ligne(s) en erreur")
    valides &= ok
print(f"  → {(~valides).sum()} ligne(s) incohérente(s) supprimée(s)")
noter("lignes incohérentes supprimées", (~valides).sum())
df = df[valides]

# ---------------------------------------------------------------------------
# 6. Valeurs aberrantes (outliers)
#    - IMPOSSIBLE (ex. 35 séances/semaine)  → supprimé
#    - RARE mais possible (méthode IQR)     → gardé, juste signalé
# ---------------------------------------------------------------------------
titre("6. VALEURS ABERRANTES (outliers)")
impossible = df["seances_par_semaine"] > 14          # plus de 2 séances par jour, 7j/7
print(f"  Séances/semaine > 14 (impossible) : {impossible.sum()} ligne(s) supprimée(s)")
noter("valeurs impossibles supprimées", impossible.sum())
df = df[~impossible]

print("  Valeurs rares (méthode IQR : hors de [Q1 − 1,5×IQR ; Q3 + 1,5×IQR]) :")
for col in ["seances_par_semaine", "nb_reservations", "jours_sans_presence_fin", "montant_total_paye"]:
    q1, q3 = df[col].quantile([0.25, 0.75])
    iqr = q3 - q1
    rares = ((df[col] < q1 - 1.5 * iqr) | (df[col] > q3 + 1.5 * iqr)).sum()
    print(f"    {col:<26} {rares:>4} ligne(s) → gardées (rares mais possibles)")
print("  Ex. : un adhérent fidèle depuis 3 ans a un montant total très élevé :")
print("  ce n'est pas une erreur → on garde ces lignes, elles apprennent au modèle.")

# ---------------------------------------------------------------------------
# 7. Résultat
# ---------------------------------------------------------------------------
titre("7. RÉSULTAT")
for col in ["mois_inscription", "nb_renouvellements", "duree_mois", "montant_periode",
            "montant_total_paye", "fin_ramadan_ou_ete", "nb_reservations", "nb_presences",
            "nb_absences", "jours_sans_presence_fin", "nb_blocages_fair_play", "a_fait_bilan",
            "nb_file_attente", "renouvele"]:
    df[col] = df[col].astype(int)                    # ces colonnes sont des nombres entiers
df = df.sort_values(["matricule", "date_debut_periode"]).reset_index(drop=True)
df.to_csv(SORTIE, index=False, encoding="utf-8", date_format="%Y-%m-%d")

print("  Ce que le nettoyage a trouvé et traité :")
for nom, n in bilan.items():
    print(f"   - {nom:<52} {n}")
print(f"\n  Lignes avant : {nb_depart}   |   après : {len(df)}   |   supprimées : {nb_depart - len(df)}")
print(f"  ✅ Dataset propre enregistré → ml/data/{SORTIE.name}")
