import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { getPredictionsFidelite } from "@/lib/ml";
import MlAnalyticsClient from "@/components/MlAnalyticsClient";

export const metadata = { title: "Prédiction de fidélité" };

export const dynamic = "force-dynamic";

// Module décisionnel ML (cahier des charges § 3.6) — réservé à l'administrateur
export default async function AdminAnalyticsPage() {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    redirect("/login");
  }

  const admin = await prisma.user.findUnique({
    where: { id: Number(session.userId) },
    select: { mustChangePassword: true },
  });
  if (!admin) redirect("/login");
  if (admin.mustChangePassword) redirect("/changer-mot-de-passe");

  const resultat = await getPredictionsFidelite();
  // Date du jour en heure de Tunis (AAAA-MM-JJ) pour calculer « fin dans X jours »
  const aujourdHui = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Tunis" });

  return <MlAnalyticsClient resultat={resultat} aujourdHui={aujourdHui} />;
}