# Original Fitness Club

Application web de gestion de la salle de sport **Original Fitness Club** (Dar-Chaabane El Fehri, Nabeul) : vitrine publique, réservation des cours collectifs, contrôle d'accès par QR code, caisse, planning, Fair-Play, rapports, et un module de Machine Learning qui prédit les adhérents qui risquent de ne pas renouveler leur abonnement.

**Site en ligne :** https://original-fitness-club.vercel.app

---

## Fonctionnalités

| Espace | Ce qu'on peut faire |
|---|---|
| **Visiteur** (sans compte) | Consulter la vitrine : disciplines, planning de la semaine, tarifs, horaires, adresse |
| **Adhérent** | Réserver un cours collectif (ou rejoindre la file d'attente si le cours est complet), annuler une réservation, afficher son badge QR, réserver un bilan d'orientation, consulter l'historique de ses paiements, gérer son profil |
| **Coach** | Émarger les présences (scan QR ou Présent / Absent), annuler un de ses cours (au plus tard 24 h avant), déclarer sa présence sur le plateau, gérer les bilans d'orientation |
| **Réceptionniste** | Vérifier l'accès d'un adhérent à l'entrée (scan QR ou recherche), inscrire et renouveler (avec reçu imprimable), réinitialiser un mot de passe, superviser le pointage des coachs |
| **Administrateur** | Tout ce que fait la réception, plus : gérer le planning, la vitrine (activités, tarifs, horaires, bandeau d'alerte), les comptes du personnel, débloquer un adhérent Fair-Play, exporter les rapports Excel, consulter la prédiction de fidélité |

**Règle Fair-Play :** après 3 absences non justifiées, l'adhérent est bloqué temporairement et ne peut plus réserver.

L'application est pensée d'abord pour le téléphone (« mobile first ») : barre de navigation compacte, planning jour par jour, listes avec pagination.

---

## Technologies

| Partie | Outils |
|---|---|
| Application (front + API) | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4 |
| Base de données | PostgreSQL hébergé sur **Neon**, accès avec **Prisma** 6 |
| Sécurité | Mots de passe hachés (bcryptjs), session JWT dans un cookie httpOnly (jose), validation des données (Zod) |
| QR codes | qrcode (génération), html5-qrcode (scan par caméra) |
| Rapports | exceljs (export .xlsx) |
| Machine Learning | Python : pandas, NumPy, scikit-learn, Matplotlib, API Flask (gunicorn) |
| Hébergement | **Vercel** (application), **Neon** (base), **Render** (API ML) |

---

## Architecture

```
Navigateur (téléphone / PC)
        │
        ▼
Vercel ── Next.js : pages + routes API (/api/...)
        │                    │
        ▼                    ▼
Neon (PostgreSQL)      Render ── API Flask (modèle de fidélité)
```

Le site calcule les indicateurs de chaque adhérent actif à partir de la base, les envoie à l'API Flask (`POST /predict`) et affiche le risque de départ, les raisons et l'action conseillée.

---

## Structure du projet

```
original-fitness-club/
├── prisma/
│   └── schema.prisma        # modèle de la base de données
├── src/
│   ├── app/                 # pages (/, /login, /dashboard, /coach, /reception, /admin)
│   │   └── api/             # routes API (auth, member, coach, reception, admin)
│   ├── components/          # composants React (tableaux de bord, pagination…)
│   ├── lib/                 # Prisma, session, validation, appel de l'API ML
│   └── data/                # prédictions de démonstration
├── ml/                      # module Machine Learning (Python)
│   ├── data/                # jeux de données (brut, nettoyé, features)
│   ├── figures/             # graphiques des étapes
│   ├── modeles/             # modèles entraînés (.pkl) + fiche du modèle (.json)
│   └── app.py               # API Flask
├── .env.example             # modèle des variables d'environnement
└── vercel.json              # région d'exécution (Frankfurt)
```

---

## Module Machine Learning : prédiction de fidélité

**Question :** cet adhérent va-t-il renouveler son abonnement ?
C'est une **classification** (renouvelé / parti). Chaque ligne du jeu de données correspond à une période d'abonnement d'un adhérent.

| Étape | Script | Résultat |
|---|---|---|
| 1. Jeu de données | `generer_dataset.py` | `data/adherents.csv` (données simulées, avec erreurs volontaires) |
| 2. Nettoyage | `nettoyage.py` | `data/adherents_propre.csv` (dates, doublons, valeurs manquantes, aberrations) |
| 3. Choix des features | `choix_features.py` | `data/adherents_features.csv` (11 indicateurs : séances par semaine, taux de présence, jours sans venir, bilan, renouvellements, Fair-Play, file d'attente, formule…) |
| 4. Entraînement | `entrainement.py` | 2 modèles : régression logistique et forêt aléatoire |
| 5. Évaluation | `evaluation.py` | comparaison des scores, choix du modèle final (régression logistique) |
| 6. Déploiement | `app.py` | API Flask : `GET /health`, `POST /predict` |

La séparation entraînement / test se fait par adhérent (`StratifiedGroupKFold`), pour que le modèle soit toujours testé sur des adhérents qu'il n'a jamais vus.

---

## Lancer le projet en local

**Prérequis :** Node.js 20 ou plus, Python 3.13, un compte Neon (gratuit).

```bash
# 1. Récupérer le code
git clone https://github.com/nourdaoud20/original-fitness-club.git
cd original-fitness-club

# 2. Installer les dépendances (génère aussi le client Prisma)
npm install

# 3. Créer le fichier .env à partir du modèle, puis le remplir
copy .env.example .env        # Windows (sur Mac / Linux : cp .env.example .env)

# 4. Créer les tables dans la base Neon
npx prisma db push

# 5. Lancer le site
npm run dev
```

Ouvrir ensuite http://localhost:3000.

### Variables d'environnement (`.env`)

| Variable | Rôle |
|---|---|
| `DATABASE_URL` | Connexion Neon « pooled » (l'adresse contient `-pooler`), utilisée par le site |
| `DATABASE_URL_UNPOOLED` | Connexion Neon directe, utilisée par `npx prisma db push` |
| `JWT_SECRET` | Clé secrète des sessions (longue chaîne aléatoire) |
| `HTTPS` | `true` en production, `false` en local |
| `ML_API_URL` | Adresse de l'API Flask (optionnelle : sans elle, la page de prédiction affiche une démonstration) |
| `ML_API_KEY` | Clé partagée avec l'API ML en ligne (inutile en local) |

> Le fichier `.env` contient des secrets : il ne doit **jamais** être publié sur GitHub (il est dans `.gitignore`).

### Lancer l'API ML en local (optionnel)

```bash
python -m pip install -r ml/requirements.txt
python ml/app.py              # API sur http://127.0.0.1:5000
```

Puis mettre `ML_API_URL="http://127.0.0.1:5000"` dans `.env` et relancer `npm run dev`.

Pour refaire tout le pipeline ML, lancer les scripts de `ml/` dans l'ordre des étapes (1 à 5).

---

## Déploiement

| Service | Rôle | Réglages |
|---|---|---|
| **Neon** | Base PostgreSQL | Région Frankfurt |
| **Vercel** | Application Next.js | Import du dépôt GitHub ; variables `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `JWT_SECRET`, `HTTPS=true`, `ML_API_URL`, `ML_API_KEY` ; région `fra1` (`vercel.json`) |
| **Render** | API Flask | Root Directory `ml` ; Build `pip install -r requirements-api.txt` ; Start `gunicorn app:app` ; variables `PYTHON_VERSION`, `ML_API_KEY` |

Chaque `git push` sur la branche `main` redéploie automatiquement le site sur Vercel (et l'API sur Render si le dossier `ml/` a changé).

> Offre gratuite de Render : l'API se met en veille après une période d'inactivité. La première prédiction peut prendre jusqu'à une minute, le temps qu'elle se réveille.

---

## Auteur

Projet réalisé par **Nour Daoud**, pour le client réel Original Fitness Club.