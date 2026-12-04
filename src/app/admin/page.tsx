import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import AdminDashboardClient from "@/components/AdminDashboardClient";
import { closeEndedSeances } from "@/lib/reservations";
import { nextMatricule } from "@/lib/matricule";
import { getBookableOccurrence, getRealTimeSessionStatus } from "@/lib/schedule";
import { getReports } from "@/lib/reports";
import AutoRefresh from "@/components/AutoRefresh";
import { getFloorStatuses } from "@/lib/floor";

export const metadata = { title: "Administration" };

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    redirect("/login");
  }

  // Clôture automatique des séances terminées (absences + Fair-Play) avant affichage
  await closeEndedSeances();

  const adminUser = await prisma.user.findUnique({
    where: { id: Number(session.userId) },
    select: { id: true, name: true, email: true, phone: true, avatarUrl: true, mustChangePassword: true },
  });

  if (!adminUser) {
    redirect("/login");
  }

  // Mot de passe temporaire → changement obligatoire avant toute action
  if (adminUser.mustChangePassword) redirect("/changer-mot-de-passe");

  const [
    coaches,
    receptionists,
    sessions,
    members,
    pricingPlans,
    openingHours,
    activities,
    activeAlert,
    transactions,
  ] = await Promise.all([
    prisma.user.findMany({
      where: { role: "COACH" },
      select: { id: true, name: true, email: true, phone: true, isOnFloor: true },
      orderBy: { name: "asc" },
    }),
    prisma.user.findMany({
      where: { role: "RECEPTIONIST" },
      select: { id: true, name: true, email: true, phone: true },
      orderBy: { name: "asc" },
    }),
    prisma.session.findMany({
      orderBy: { startTime: "asc" },
      include: {
        coach: { select: { id: true, name: true } },
        reservations: {
          where: { status: { in: ["CONFIRMED", "PRESENT"] } },
          select: { id: true, sessionDate: true },
        },
      },
    }),
    prisma.user.findMany({
      where: { role: "MEMBER" },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        matricule: true,
        subscriptionEnd: true,
        fairPlayBlockedUntil: true,
        absencesCount: true,
      },
    }),
    prisma.pricingPlan.findMany({ orderBy: { id: "asc" } }),
    prisma.openingHour.findMany({ orderBy: { order: "asc" } }),
    prisma.activity.findMany({ orderBy: { id: "asc" } }),
    // Bannière générale de l'admin uniquement (les alertes d'annulation automatiques sont à part)
    prisma.alert.findFirst({
      where: { isActive: true, sessionId: null },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.membershipTransaction.findMany({ select: { amount: true } }),
  ]);

  // Statut plateau réel des coachs (fin automatique, masqué pendant leurs cours)
  const floorStatuses = await getFloorStatuses();
  const coachesWithFloor = coaches.map((c) => {
    const f = floorStatuses.get(c.id);
    return { ...c, isOnFloor: f?.isOnFloor ?? false, floorUntil: f?.floorUntil ?? null, inClass: f?.inClass ?? false };
  });

  const totalRevenue = transactions.reduce((sum, t) => sum + t.amount, 0);

  return (
    <>
      {/* Rafraîchissement automatique : la page suit l'heure réelle sans F5 */}
      <AutoRefresh intervalMs={60_000} />
      <AdminDashboardClient
        admin={adminUser}
        coaches={coachesWithFloor}
        receptionists={receptionists}
        sessions={sessions.map((s) => {
          const now = new Date();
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
            coach: s.coach,
            confirmedCount: s.reservations.filter(
              (r) => r.sessionDate?.getTime() === bookable.getTime()
            ).length,
          };
        })}
        members={members.map((m) => ({
          ...m,
          subscriptionEnd: m.subscriptionEnd ? m.subscriptionEnd.toISOString() : null,
          fairPlayBlockedUntil: m.fairPlayBlockedUntil
            ? m.fairPlayBlockedUntil.toISOString()
            : null,
        }))}
        pricingPlans={pricingPlans}
        openingHours={openingHours}
        activities={activities}
        currentAlert={activeAlert ? activeAlert.message : null}
        totalRevenue={totalRevenue}
        suggestedMatricule={await nextMatricule()}
        reports={await getReports()}
      />
    </>
  );
}