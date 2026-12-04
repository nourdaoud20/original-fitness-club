// =====================================================================
// Initialisation de la base (remplace l'ancienne route GET /api/setup-admin)
// Lancement :  npm run seed
// Sans danger : ne supprime rien et ne modifie pas un compte déjà existant.
// =====================================================================
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  // 1. Compte administrateur : créé seulement s'il n'existe pas encore
  const adminEmail = "admin@originalfit.tn";
  const existingAdmin = await prisma.user.findUnique({ where: { email: adminEmail } });

  if (existingAdmin) {
    console.log(`= Admin déjà présent (${adminEmail}) : inchangé`);
  } else {
    const password = process.env.SEED_ADMIN_PASSWORD || "Admin1234!";
    await prisma.user.create({
      data: {
        name: "Administrateur",
        email: adminEmail,
        password: await bcrypt.hash(password, 10),
        role: "ADMIN",
      },
    });
    console.log(`+ Admin créé : ${adminEmail} / ${password}`);
  }

  // 2. Horaires d'ouverture par défaut : seulement si la table est vide
  if ((await prisma.openingHour.count()) === 0) {
    await prisma.openingHour.createMany({
      data: [
        { days: "Lundi – Vendredi", hours: "06h00 – 00h00", order: 1 },
        { days: "Samedi", hours: "08h00 – 19h00", order: 2 },
        { days: "Dimanche", hours: "08h00 – 14h00", order: 3 },
      ],
    });
    console.log("+ Horaires d'ouverture créés");
  } else {
    console.log("= Horaires d'ouverture déjà présents : inchangés");
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());