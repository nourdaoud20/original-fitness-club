import { prisma } from "@/lib/prisma";

/**
 * Prochain matricule libre : OFC-<année>-<numéro>.
 * On part du PLUS GRAND numéro déjà attribué cette année (et non du nombre d'adhérents) :
 * après une suppression, `count + 1` pouvait redonner un matricule déjà pris
 * → erreur d'unicité et inscription impossible.
 */
export async function nextMatricule(): Promise<string> {
  // Année en heure de Tunis (indépendante du fuseau du serveur)
  const year = new Date().toLocaleDateString("fr-FR", { timeZone: "Africa/Tunis", year: "numeric" });
  const prefix = `OFC-${year}-`;

  const existing = await prisma.user.findMany({
    where: { matricule: { startsWith: prefix } },
    select: { matricule: true },
  });

  const max = existing.reduce((acc, u) => {
    const n = Number(u.matricule?.slice(prefix.length));
    return Number.isInteger(n) && n > acc ? n : acc;
  }, 0);

  return `${prefix}${String(max + 1).padStart(3, "0")}`;
}