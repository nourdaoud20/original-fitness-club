import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import ReceptionDashboardClient from "@/components/ReceptionDashboardClient";
import { closeEndedSeances } from "@/lib/reservations";
import { getBookableOccurrence, getRealTimeSessionStatus } from "@/lib/schedule";
import AutoRefresh from "@/components/AutoRefresh";
import { getFloorStatuses } from "@/lib/floor";

export const metadata = { title: "Réception" };

function mapPricingPlan(p: { id: number; name: string; price: string }) {
  const numericPrice = parseFloat(p.price.replace(/[^0-9.,]/g, "").replace(",", ".")) || 0;
  const lower = p.name.toLowerCase();
  let durationDays = 30;
  if (lower.includes("annuel") || lower.includes("12") || lower.includes("an")) durationDays = 365;
  else if (lower.includes("semestr") || lower.includes("6")) durationDays = 180;
  else if (lower.includes("trimestr") || lower.includes("3")) durationDays = 90;
  else if (lower.includes("séance") || lower.includes("jour")) durationDays = 1;
  return { id: p.id, name: p.name, price: numericPrice, durationDays };
}

export default async function ReceptionDashboardPage() {
  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (session.role !== "RECEPTIONIST" && session.role !== "ADMIN") {
    if (session.role === "COACH") redirect("/coach");
    redirect("/dashboard");
  }

  // Clôture automatique des séances terminées (absences + Fair-Play) avant affichage
  await closeEndedSeances();

  const staff = await prisma.user.findUnique({
    where: { id: Number(session.userId) },
  });

  if (!staff) {
    redirect("/login");
  }

  // Mot de passe temporaire → changement obligatoire avant toute action
  if (staff.mustChangePassword) redirect("/changer-mot-de-passe");

  // Minuit heure de Tunis (et non minuit de la machine serveur) pour les recettes du jour
  const todayTunis = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Tunis" }); // "2026-11-29"
  const startOfDay = new Date(`${todayTunis}T00:00:00+01:00`);

  const [rawPlans, rawMembers, rawSessions, coaches, todayTransactions] = await Promise.all([
    prisma.pricingPlan.findMany({ orderBy: { id: "asc" } }),
    prisma.user.findMany({
      where: { role: "MEMBER" },
      orderBy: { createdAt: "desc" },
    }),
    prisma.session.findMany({
      include: {
        coach: { select: { name: true } },
        reservations: {
          where: { status: { in: ["CONFIRMED", "PRESENT"] } },
          select: { id: true, sessionDate: true },
        },
      },
      orderBy: { startTime: "asc" },
    }),
    prisma.user.findMany({
      where: { role: "COACH" },
      select: { id: true, name: true, isOnFloor: true },
      orderBy: { name: "asc" },
    }),
    prisma.membershipTransaction.findMany({
      where: { date: { gte: startOfDay } },
      select: { amount: true },
    }),
  ]);

  const plans = rawPlans.map(mapPricingPlan);

  const serializedStaff = {
    id: staff.id,
    name: staff.name,
    email: staff.email,
    phone: staff.phone,
    avatarUrl: staff.avatarUrl,
  };

  const serializedMembers = rawMembers.map((m) => ({
    id: m.id,
    name: m.name,
    email: m.email,
    phone: m.phone,
    matricule: m.matricule,
    subscriptionEnd: m.subscriptionEnd ? m.subscriptionEnd.toISOString() : null,
    fairPlayBlockedUntil: m.fairPlayBlockedUntil ? m.fairPlayBlockedUntil.toISOString() : null,
    absencesCount: m.absencesCount,
  }));

  // Statut plateau réel des coachs (fin automatique, masqué pendant leurs cours)
  const floorStatuses = await getFloorStatuses();
  const coachesWithFloor = coaches.map((c) => {
    const f = floorStatuses.get(c.id);
    return { ...c, isOnFloor: f?.isOnFloor ?? false, floorUntil: f?.floorUntil ?? null, inClass: f?.inClass ?? false };
  });

  const now = new Date();
  const serializedSessions = rawSessions.map((s) => {
    // Statut réel : "Annulé" seulement si la séance concernée (en cours / prochaine) est annulée
    const sched = getRealTimeSessionStatus(
      s.dayOfWeek,
      s.startTime,
      s.endTime,
      now,
      s.status,
      s.cancelledWeekKey
    );
    // Jauge = inscrits de la prochaine séance réservable (pas de toutes les semaines)
    const bookable = getBookableOccurrence(
      s.dayOfWeek,
      s.startTime,
      s.endTime,
      now,
      s.status,
      s.cancelledWeekKey
    );
    return {
      id: s.id,
      title: s.title,
      dayOfWeek: s.dayOfWeek,
      startTime: s.startTime.toISOString(),
      endTime: s.endTime.toISOString(),
      capacity: s.capacity,
      status: sched.isCancelledThisWeek ? "CANCELLED" : "SCHEDULED",
      coachName: s.coach.name,
      confirmedCount: s.reservations.filter(
        (r) => r.sessionDate?.getTime() === bookable.getTime()
      ).length,
    };
  });

  const todayRevenue = todayTransactions.reduce((sum, t) => sum + t.amount, 0);

  return (
    <>
      {/* Rafraîchissement automatique : la page suit l'heure réelle sans F5 */}
      <AutoRefresh intervalMs={30_000} />
      <ReceptionDashboardClient
        staff={serializedStaff}
        plans={plans}
        members={serializedMembers}
        sessions={serializedSessions}
        coaches={coachesWithFloor}
        todayRevenue={todayRevenue}
      />
    </>
  );
}