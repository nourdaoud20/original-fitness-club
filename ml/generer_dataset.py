"""
Génération du dataset « historique des adhérents » – Original Fitness Club
========================================================================

Objectif ML : prédire si un adhérent va RENOUVELER son abonnement (fidèle = 1)
ou PARTIR (non fidèle = 0) à la fin de sa période en cours.

Pourquoi un dataset simulé ?
  La salle travaillait sur registres papier : il n'existe pas encore d'historique
  numérique exploitable. On simule donc 4 ans d'activité (2023 → 2026) avec des
  règles réalistes, et SURTOUT avec exactement les colonnes que notre application
  sait calculer depuis sa base (User, Reservation, MembershipTransaction,
  OrientationBooking). Le modèle entraîné ici pourra donc être appliqué
  directement aux vrais adhérents de l'appli dans /admin/analytics.

Une ligne = une PÉRIODE d'adhésion terminée d'un adhérent (son inscription, puis
chacun de ses renouvellements) — exactement comme une MembershipTransaction de l'appli :
  - à la fin de la période, il a repayé  → renouvele = 1 (fidèle)
  - il n'est pas revenu                  → renouvele = 0 (parti)
Un adhérent fidèle 1 an en Mensuel donne donc 12 lignes (1,1,1,…) : c'est son historique.
Les périodes encore en cours sont exclues (on ne connaît pas encore la réponse).
⚠️ Pour l'entraînement : séparer train/test PAR ADHÉRENT (matricule), pas par ligne,
sinon le modèle « reconnaît » un adhérent déjà vu et le score est faussement bon.

Habitudes de l'adhérent (basées sur le VRAI planning de la salle, Lun → Ven + Dimanche) :
  creneau_prefere, jour_prefere, part_weekend, nb_file_attente (fois en liste d'attente,
  car le cours était complet) et taux_file_attente (= nb_file_attente / nb_reservations)
  → lien entre la saturation des cours et la fidélité.

Erreurs de saisie simulées (fonction ajouter_erreurs, en fin de script) :
  Un vrai export de logiciel de salle n'est jamais propre. On ajoute donc VOLONTAIREMENT
  des erreurs réalistes (cases vides, doublons, fautes de frappe, dates au format
  JJ/MM/AAAA, valeurs impossibles…) pour que l'étape 2 (nettoyage) ait un vrai travail.
  Leur nombre exact est affiché à la fin : le nettoyage doit les retrouver.

Utilisation :  python ml/generer_dataset.py
Résultat    :  ml/data/adherents.csv  (données BRUTES, avec erreurs)
"""

from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

SEED = 42                       # même graine = même dataset à chaque exécution
NB_ADHERENTS = 1500             # inscriptions simulées sur ~4 ans
DEBUT = date(2023, 1, 2)        # ouverture de l'historique
FIN_INSCRIPTIONS = date(2026, 10, 31)
AUJOURD_HUI = date(2026, 12, 1) # date d'extraction des données

rng = np.random.default_rng(SEED)

# Formules du catalogue (mêmes noms que dans l'appli)
FORMULES = {
    "Mensuel":     {"mois": 1,  "prix": 85},
    "Trimestriel": {"mois": 3,  "prix": 220},
    "Semestriel":  {"mois": 6,  "prix": 400},
    "Annuel":      {"mois": 12, "prix": 720},
}
NOMS_FORMULES = list(FORMULES)

# Ramadan (la fréquentation des salles baisse beaucoup en Tunisie pendant ce mois)
RAMADAN = [
    (date(2023, 3, 23), date(2023, 4, 20)),
    (date(2024, 3, 11), date(2024, 4, 9)),
    (date(2025, 3, 1), date(2025, 3, 29)),
    (date(2026, 2, 18), date(2026, 3, 19)),
]

# Créneaux des cours collectifs (planning réel : 18h30 → 21h45 en semaine, Step le dimanche à 12h15)
#   proba = part des adhérents qui préfèrent ce créneau
#   attente = risque de tomber en liste d'attente par réservation (cours complet)
CRENEAUX = {
    "18h-19h":      {"proba": 0.22, "attente": 0.02},
    "19h-20h":      {"proba": 0.38, "attente": 0.10},   # heure de pointe : sortie du travail
    "20h-22h":      {"proba": 0.32, "attente": 0.06},
    "Dimanche 12h": {"proba": 0.08, "attente": 0.08},   # un seul cours → vite complet
}
JOURS_SEMAINE = {"Lundi": 0.24, "Mardi": 0.24, "Mercredi": 0.14, "Jeudi": 0.24, "Vendredi": 0.14}
# Plus la salle a d'adhérents, plus les cours sont pleins
SATURATION_ANNEE = {2023: 0.6, 2024: 0.9, 2025: 1.2, 2026: 1.4}

# Saisonnalité des inscriptions : pics en janvier (bonnes résolutions),
# mai-juin (préparation de l'été) et septembre (rentrée)
POIDS_MOIS_INSCRIPTION = {1: 1.6, 2: 1.0, 3: 0.8, 4: 0.9, 5: 1.2, 6: 1.3,
                          7: 0.7, 8: 0.6, 9: 1.5, 10: 1.2, 11: 0.9, 12: 0.7}
# La salle se développe : un peu plus d'inscriptions chaque année
POIDS_ANNEE = {2023: 0.8, 2024: 1.0, 2025: 1.1, 2026: 1.2}


def sigmoid(x):
    return 1 / (1 + np.exp(-x))


def ajouter_mois(d: date, mois: int) -> date:
    """Ajoute des mois à une date (en restant sur un jour valide)."""
    m = d.month - 1 + mois
    annee, mois_ = d.year + m // 12, m % 12 + 1
    jour = min(d.day, [31, 29 if annee % 4 == 0 else 28, 31, 30, 31, 30,
                       31, 31, 30, 31, 30, 31][mois_ - 1])
    return date(annee, mois_, jour)


def est_mois_creux(d: date) -> bool:
    """Ramadan ou plein été (juillet-août) : périodes où beaucoup d'adhérents décrochent."""
    if d.month in (7, 8):
        return True
    return any(debut <= d <= fin for debut, fin in RAMADAN)


def part_jours_creux(debut: date, fin: date) -> float:
    jours = (fin - debut).days
    creux = sum(est_mois_creux(debut + timedelta(days=k)) for k in range(jours))
    return creux / max(jours, 1)


def tirer_dates_inscription(n: int) -> list[date]:
    jours = [DEBUT + timedelta(days=k) for k in range((FIN_INSCRIPTIONS - DEBUT).days + 1)]
    poids = np.array([POIDS_MOIS_INSCRIPTION[d.month] * POIDS_ANNEE[d.year] for d in jours])
    idx = rng.choice(len(jours), size=n, p=poids / poids.sum())
    return sorted(jours[i] for i in idx)


def choisir_formule(motivation: float, precedente: str | None) -> str:
    """Les plus motivés prennent plus souvent des formules longues."""
    if precedente and rng.random() < 0.7:          # la plupart gardent la même formule
        return precedente
    base = np.log([0.55, 0.25, 0.10, 0.10])
    score = base + motivation * np.array([-0.4, 0.1, 0.3, 0.5])
    p = np.exp(score) / np.exp(score).sum()
    return NOMS_FORMULES[rng.choice(4, p=p)]


def simuler_adherent(date_inscription: date) -> list[dict]:
    # Motivation cachée (le modèle ne la voit jamais, il doit la deviner via le comportement)
    motivation = rng.normal(0, 1)
    if date_inscription.month in (1, 6):           # « effet résolution » : motivation fragile
        motivation -= 0.3
    a_fait_bilan = int(rng.random() < sigmoid(-0.6 + 0.8 * motivation))
    if a_fait_bilan:                               # un bilan d'orientation aide à s'accrocher
        motivation += 0.25

    # Habitudes : créneau et jour préférés (stables pour un adhérent)
    creneau = rng.choice(list(CRENEAUX), p=[c["proba"] for c in CRENEAUX.values()])
    if creneau == "Dimanche 12h":
        jour = "Dimanche"
    else:
        jour = rng.choice(list(JOURS_SEMAINE), p=list(JOURS_SEMAINE.values()))

    formule, debut = None, date_inscription
    total_paye, nb_renouvellements = 0, 0
    periodes = []

    while True:
        formule = choisir_formule(motivation, formule)
        duree, prix = FORMULES[formule]["mois"], FORMULES[formule]["prix"]
        fin = ajouter_mois(debut, duree)
        if fin > AUJOURD_HUI:                      # période en cours : réponse inconnue
            break
        total_paye += prix

        # --- Comportement pendant la période ---
        semaines = (fin - debut).days / 7
        creux = part_jours_creux(debut, fin)
        seances_semaine_vise = np.clip(1.6 + 0.8 * motivation + rng.normal(0, 0.4), 0.05, 5)
        seances_semaine_vise *= 1 - 0.4 * creux    # moins de séances pendant Ramadan / l'été
        nb_presences_vise = seances_semaine_vise * semaines
        taux_presence_vise = np.clip(sigmoid(1.6 + 0.7 * motivation + rng.normal(0, 0.5)), 0.3, 0.99)
        nb_reservations = int(rng.poisson(nb_presences_vise / taux_presence_vise))
        nb_presences = int(rng.binomial(nb_reservations, taux_presence_vise))
        nb_absences = nb_reservations - nb_presences
        blocages = int(rng.binomial(nb_absences // 3, 0.5)) if nb_absences >= 3 else 0

        jours_periode = (fin - debut).days
        if nb_presences == 0:
            jours_sans_presence = jours_periode
        else:
            # Moins on vient, plus la dernière séance est loin ; les démotivés décrochent avant la fin
            ecart_moyen = 7 / max(seances_semaine_vise, 0.1)
            decrochage = 1 + 2.5 * sigmoid(-2 * motivation - 1)
            jours_sans_presence = int(min(jours_periode, rng.exponential(ecart_moyen * decrochage)))

        # Part des séances faites le dimanche (seul jour de week-end avec un cours)
        if nb_reservations == 0:
            part_weekend = 0.0
        elif jour == "Dimanche":
            part_weekend = float(np.clip(rng.normal(0.65, 0.15), 0.3, 1))
        else:
            part_weekend = float(np.clip(rng.normal(0.05, 0.05), 0, 0.3))

        # Liste d'attente : créneau chargé + salle qui grandit = cours complets plus souvent
        risque_attente = CRENEAUX[creneau]["attente"] * SATURATION_ANNEE[debut.year] * (1 - 0.3 * creux)
        nb_file_attente = int(rng.poisson(nb_reservations * risque_attente))
        taux_attente = nb_file_attente / nb_reservations if nb_reservations else 0.0

        fin_en_creux = int(est_mois_creux(fin))
        taux = nb_presences / nb_reservations if nb_reservations else 0.0
        seances_semaine = nb_presences / semaines

        # --- Décision de renouvellement (inconnue du modèle, il doit la retrouver) ---
        logit = (
            -0.6
            + 0.75 * seances_semaine
            + 1.5 * (taux - 0.75)
            + 0.30 * min(nb_renouvellements, 4)
            + 0.35 * (duree >= 3)
            - 0.035 * jours_sans_presence
            - 0.45 * blocages
            - 0.55 * fin_en_creux
            + 0.35 * a_fait_bilan
            - 6.0 * taux_attente                    # trouver souvent le cours complet décourage
            - 0.50 * part_weekend                   # venir seulement le dimanche = moins accroché
            + 0.45 * motivation
            + rng.normal(0, 0.7)                     # part d'imprévu (déménagement, budget…)
        )
        renouvele = int(rng.random() < sigmoid(logit))

        periodes.append({
            "formule": formule,
            "duree_mois": duree,
            "montant_periode": prix,
            "date_debut_periode": debut,
            "date_fin_periode": fin,
            "nb_reservations": nb_reservations,
            "nb_presences": nb_presences,
            "nb_absences": nb_absences,
            "taux_presence": round(taux, 3),
            "seances_par_semaine": round(seances_semaine, 2),
            "jours_sans_presence_fin": jours_sans_presence,
            "nb_blocages_fair_play": blocages,   # blocages pendant cette période
            "fin_ramadan_ou_ete": fin_en_creux,
            "nb_renouvellements": nb_renouvellements,
            "montant_total_paye": total_paye,
            "renouvele": renouvele,
            "a_fait_bilan": a_fait_bilan,
            "creneau_prefere": creneau,
            "jour_prefere": jour,
            "part_weekend": round(part_weekend, 2),
            "nb_file_attente": nb_file_attente,
            "taux_file_attente": round(taux_attente, 3),
        })
        if not renouvele:
            break
        nb_renouvellements += 1
        debut = fin
        motivation += rng.normal(-0.05, 0.3)         # la motivation évolue avec le temps

    return periodes                                  # [] si la 1re période n'est pas finie


def ajouter_erreurs(df: pd.DataFrame) -> pd.DataFrame:
    """
    Ajoute VOLONTAIREMENT des erreurs de saisie réalistes (comme dans un vrai export).
    Chaque type d'erreur touche des lignes différentes, et le total est affiché :
    l'étape 2 (nettoyage.py) doit toutes les retrouver.
    """
    df = df.copy().astype(object)
    for col in ["date_inscription", "date_debut_periode", "date_fin_periode"]:
        df[col] = df[col].map(lambda d: d.isoformat())       # format normal : AAAA-MM-JJ
    ordre = iter(rng.permutation(len(df)))                    # lignes tirées sans remise
    compte = {}

    def lignes(n):
        return [next(ordre) for _ in range(n)]

    def note(nom, n):
        compte[nom] = compte.get(nom, 0) + n

    # 1. Dates saisies au format français JJ/MM/AAAA (ex. export Excel)
    for i in lignes(40):
        col = rng.choice(["date_inscription", "date_debut_periode"])
        a, m, j = df.at[i, col].split("-")
        df.at[i, col] = f"{j}/{m}/{a}"
    note("dates au format JJ/MM/AAAA", 40)

    # 2. Fautes de frappe dans le texte (majuscules, espaces, faute d'orthographe)
    for i in lignes(30):
        f = df.at[i, "formule"]
        df.at[i, "formule"] = rng.choice([f.lower(), f.upper(), f" {f} ",
                                          "Trimestrielle" if f == "Trimestriel" else f.lower() + " "])
    note("formule mal écrite", 30)
    for i in lignes(20):
        c = df.at[i, "creneau_prefere"]
        df.at[i, "creneau_prefere"] = rng.choice([c.upper(), " " + c.replace("-", " - ") + " "])
    note("créneau mal écrit", 20)

    # 3. Cases vides
    vides = {"formule": 15, "creneau_prefere": 25, "jour_prefere": 10, "seances_par_semaine": 20,
             "taux_presence": 12, "nb_reservations": 8, "renouvele": 6, "date_fin_periode": 4}
    for col, n in vides.items():
        for i in lignes(n):
            df.at[i, col] = None
        note(f"case vide : {col}", n)

    # 4. Texte dans une colonne de nombres
    for i in lignes(4):
        df.at[i, "nb_reservations"] = rng.choice(["?", "inconnu"])
    note("texte au lieu d'un nombre", 4)

    # 5. Valeurs incohérentes (impossibles d'après les règles de la salle)
    for i in lignes(6):
        df.at[i, "taux_presence"] = round(float(rng.uniform(1.1, 2.5)), 2)
    note("taux_presence > 1", 6)
    for i in lignes(5):
        df.at[i, "montant_periode"] = -df.at[i, "montant_periode"]
    note("montant négatif", 5)
    for i in lignes(5):
        df.at[i, "nb_presences"] = df.at[i, "nb_reservations"] + int(rng.integers(2, 6))
    note("présences > réservations", 5)
    for i in lignes(3):
        df.at[i, "date_debut_periode"], df.at[i, "date_fin_periode"] = (
            df.at[i, "date_fin_periode"], df.at[i, "date_debut_periode"])
    note("date de fin avant la date de début", 3)

    # 6. Valeurs aberrantes impossibles (faute de frappe : 35 au lieu de 3.5)
    for i in lignes(4):
        df.at[i, "seances_par_semaine"] = float(rng.integers(30, 60))
    note("séances/semaine impossibles (> 14)", 4)

    # 7. Doublons : la même ligne saisie deux fois
    doublons = df.iloc[lignes(25)]
    df = pd.concat([df, doublons]).sort_values(["matricule"], kind="stable").reset_index(drop=True)
    note("lignes en double", 25)

    print("\n🧪 Erreurs de saisie simulées (le nettoyage doit les retrouver) :")
    for nom, n in compte.items():
        print(f"   - {nom:<40} {n}")
    print(f"   TOTAL : {sum(compte.values())} erreurs")
    return df


def main():
    lignes, compteur_annee = [], {}
    for d in tirer_dates_inscription(NB_ADHERENTS):
        # Matricule au format de l'appli : OFC-<année d'inscription>-<numéro>
        compteur_annee[d.year] = compteur_annee.get(d.year, 0) + 1
        matricule = f"OFC-{d.year}-{compteur_annee[d.year]:03d}"
        for periode in simuler_adherent(d):
            lignes.append({"matricule": matricule, "date_inscription": d, **periode})

    df = pd.DataFrame(lignes)
    df["mois_inscription"] = df["date_inscription"].map(lambda d: d.month)
    df["anciennete_mois"] = df.apply(
        lambda r: round((r["date_fin_periode"] - r["date_inscription"]).days / 30.44, 1), axis=1)

    colonnes = [
        "matricule", "date_inscription", "mois_inscription",
        "anciennete_mois", "nb_renouvellements", "formule", "duree_mois", "montant_periode", "montant_total_paye",
        "date_debut_periode", "date_fin_periode", "fin_ramadan_ou_ete",
        "nb_reservations", "nb_presences", "nb_absences", "taux_presence",
        "seances_par_semaine", "jours_sans_presence_fin", "nb_blocages_fair_play",
        "a_fait_bilan", "creneau_prefere", "jour_prefere", "part_weekend", "nb_file_attente",
        "taux_file_attente", "renouvele",
    ]
    df = df[colonnes]
    print(f"✅ {len(df)} périodes d'adhésion, {df['matricule'].nunique()} adhérents simulés")
    print(f"   Renouvellements (renouvele=1) : {df['renouvele'].mean():.0%}")
    premiere = df[df["nb_renouvellements"] == 0]
    print(f"   Abandon après la 1re période : {1 - premiere['renouvele'].mean():.0%}")
    print("   Taux de renouvellement par créneau :")
    print(df.groupby("creneau_prefere")["renouvele"].mean().round(2).to_string())

    df = ajouter_erreurs(df)

    sortie = Path(__file__).parent / "data" / "adherents.csv"
    sortie.parent.mkdir(exist_ok=True)
    df.to_csv(sortie, index=False, encoding="utf-8")

    print(f"\n💾 Dataset BRUT enregistré ({len(df)} lignes) → {sortie}")


if __name__ == "__main__":
    main()
