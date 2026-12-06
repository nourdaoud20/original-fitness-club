// =====================================================================
// Transfert SQLite → Neon (2/2) : importer l'export JSON dans PostgreSQL
//
// Prérequis : python prisma/exporter_sqlite.py  (crée prisma/export-sqlite.json)
// Lancement :  node prisma/importer_vers_neon.mjs
//   Option : $env:SEED_ADMIN_PASSWORD="..."  → remplace le mot de passe de l'admin
//
// - Vide d'abord la base Neon (elle ne doit contenir que l'admin et les horaires du seed)
// - Copie toutes les tables en gardant les mêmes id (les liens restent justes)
// - Convertit les types : dates SQLite (nombres) → vraies dates, 0/1 → true/false
// - Remet à jour les compteurs d'id de PostgreSQL
// =====================================================================
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import prismaPkg from "@prisma/client";

const { PrismaClient, Prisma } = prismaPkg;
const FICHIER = fileURLToPath(new URL("./export-sqlite.json", import.meta.url));

// Ordre d'insertion : une table « parente » avant les tables qui pointent vers elle
const ORDRE = [
  "User", "Activity", "PricingPlan", "OpeningHour", "Session",
  "Reservation", "MembershipTransaction", "OrientationBooking", "Alert",
];

// Type de chaque colonne, lu dans le schéma Prisma (DateTime, Boolean, Int…)
const CHAMPS = Object.fromEntries(
  Prisma.dmmf.datamodel.models.map((m) => [
    m.name,
    Object.fromEntries(m.fields.filter((f) => f.kind === "scalar").map((f) => [f.name, f.type])),
  ]),
);

/** SQLite → PostgreSQL : convertit une valeur selon le type attendu par Prisma. */
function convertirValeur(valeur, type, contexte) {
  if (valeur === null || valeur === undefined) return null;
  switch (type) {
    case "DateTime": {
      // Prisma/SQLite stocke les dates en millisecondes ; on accepte aussi le texte ISO
      const brut = typeof valeur === "string" && /^\d+$/.test(valeur) ? Number(valeur) : valeur;
      const date =
        typeof brut === "number"
          ? new Date(brut)
          : new Date(/[T]/.test(brut) || /Z|[+-]\d\d:?\d\d$/.test(brut) ? brut : `${brut.replace(" ", "T")}Z`);
      if (Number.isNaN(date.getTime())) throw new Error(`Date illisible (${contexte}) : ${valeur}`);
      return date;
    }
    case "Boolean":
      return valeur === true || valeur === 1 || valeur === "1" || valeur === "true";
    case "Int":
      return Math.trunc(Number(valeur));
    case "Float":
      return Number(valeur);
    default:
      return String(valeur);
  }
}

/** Une ligne de l'export → objet accepté par Prisma (colonnes inconnues ignorées). */
export function convertirLigne(modele, ligne) {
  const types = CHAMPS[modele];
  const resultat = {};
  for (const [colonne, valeur] of Object.entries(ligne)) {
    if (!(colonne in types)) continue; // ancienne colonne qui n'existe plus dans le schéma
    resultat[colonne] = convertirValeur(valeur, types[colonne], `${modele}.${colonne}`);
  }
  return resultat;
}

const delegue = (prisma, modele) => prisma[modele[0].toLowerCase() + modele.slice(1)];

async function main() {
  if (!existsSync(FICHIER)) {
    throw new Error("prisma/export-sqlite.json introuvable : lancez d'abord  python prisma/exporter_sqlite.py");
  }
  const donnees = JSON.parse(readFileSync(FICHIER, "utf-8"));
  const prisma = new PrismaClient();
  const force = process.argv.includes("--force");

  try {
    // Sécurité : on ne vide pas une base Neon qui contient déjà de vraies données
    const utilisateurs = await prisma.user.count();
    if (utilisateurs > 1 && !force) {
      throw new Error(
        `La base Neon contient déjà ${utilisateurs} utilisateurs : transfert annulé pour ne rien effacer.\n` +
          "   Si c'est un essai précédent du transfert, relancez avec :  node prisma/importer_vers_neon.mjs --force",
      );
    }

    for (const table of Object.keys(donnees)) {
      if (!ORDRE.includes(table)) console.log(`⚠️  Table « ${table} » ignorée (absente du schéma actuel)`);
    }

    console.log("1. Vidage de la base Neon…");
    for (const modele of [...ORDRE].reverse()) await delegue(prisma, modele).deleteMany();

    console.log("2. Copie des données :");
    for (const modele of ORDRE) {
      const lignes = (donnees[modele] ?? []).map((l) => convertirLigne(modele, l));
      if (lignes.length) await delegue(prisma, modele).createMany({ data: lignes });
      console.log(`   ${modele.padEnd(24)} ${String(lignes.length).padStart(5)} ligne(s)`);
    }

    console.log("3. Mise à jour des compteurs d'id PostgreSQL…");
    for (const modele of ORDRE) {
      await prisma.$executeRawUnsafe(
        `SELECT setval(pg_get_serial_sequence('"${modele}"', 'id'), COALESCE((SELECT MAX(id) FROM "${modele}"), 0) + 1, false)`,
      );
    }

    const nouveau = process.env.SEED_ADMIN_PASSWORD;
    if (nouveau) {
      const { count } = await prisma.user.updateMany({
        where: { role: "ADMIN" },
        data: { password: await bcrypt.hash(nouveau, 10), mustChangePassword: false },
      });
      console.log(`4. Mot de passe remplacé pour ${count} compte(s) administrateur`);
    } else {
      console.log("4. Mot de passe admin inchangé (celui de l'ancienne base locale)");
    }

    console.log("\n✅ Transfert terminé. Lancez maintenant :  npm run seed");
    console.log("   (sans danger : il recrée seulement l'admin et les horaires s'ils manquent)");
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(`\n❌ ${e.message}`);
    process.exit(1);
  });
}
