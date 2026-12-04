import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import CoachDashboardClient from "@/components/CoachDashboardClient";
import { getRealTimeSessionStatus } from "@/lib/schedule";
import { sessionDurationMs } from "@/lib/reservations";
import { closeEndedSeances } from "@/lib/reservations";
import AutoRefresh from "@/components/AutoRefresh";
import { getFloorStatuses } from "@/lib/floor";

export const metadata = { title: "Espace Coach" };

export default async function CoachDashboardPage() {
  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (session.role !== "COACH") {
    if (session.role === "ADMIN") redirect("/admin");
    if (session.role === "RECEPTIONIST") redirect("/reception");
    redirect("/dashboard");
  }

  // Clôture automatique des séances terminées (absences + Fair-Play) avant affichage
  await closeEndedSeances();

  const coach = await prisma.user.findUnique({
    where: { id: Number(session.userId) },
  });

  if (!coach) {
    redirect("/login");
  }

  // Mot de passe temporaire → changement obligatoire avant toute action
  if (coach.mustChangePassword) redirect("/changer-mot-de-passe");

  const [rawSessions, rawBilans] = await Promise.all([
    prisma.session.findMany({
      where: { coachId: coach.id },
      include: {
        reservations: {
          include: {
            user: { select: { id: true, name: true, matricule: true } },
          },
          orderBy: { createdAt: "asc" },
        },
      },
      orderBy: { startTime: "asc" },
    }),
    prisma.orientationBooking.findMany({
      where: { coachId: coach.id },
      include: {
        member: { select: { name: true, matricule: true } },
      },
      orderBy: { scheduledAt: "asc" },
    }),
  ]);

  // Permanence plateau : fin automatique + masquée pendant ses cours collectifs
  const floor = (await getFloorStatuses()).get(coach.id);

  const serializedCoach = {
    id: coach.id,
    name: coach.name,
    email: coach.email,
    phone: coach.phone,
    avatarUrl: coach.avatarUrl,
    isOnFloor: floor?.isOnFloor ?? false,
    floorUntil: floor?.floorUntil ?? null,
    inClass: floor?.inClass ?? false,
  };

  const now = new Date();

  const serializedSessions = rawSessions.map((s) => {
    const sched = getRealTimeSessionStatus(
      s.dayOfWeek,
      s.startTime,
      s.endTime,
      now,
      s.status,
      s.cancelledWeekKey
    );

    // Registre = séance d'aujourd'hui (toute la journée, pour pouvoir clôturer après le cours),
    // sinon la prochaine séance du cours
    const rosterDate = sched.isToday ? sched.currentOccurrenceStart : sched.nextOccurrenceStart;
    const rosterLabel = rosterDate.toLocaleString("fr-FR", {
      timeZone: "Africa/Tunis",
      weekday: "long",
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
    });

    return {
      id: s.id,
      title: s.title,
      dayOfWeek: s.dayOfWeek,
      startTime: s.startTime.toISOString(),
      endTime: s.endTime.toISOString(),
      capacity: s.capacity,
      // Annulation valable uniquement pour la semaine de la séance concernée
      status: sched.isCancelledThisWeek ? "CANCELLED" : "SCHEDULED",
      rosterLabel,
      // Pointage (scan ou boutons P / A) ouvert de 30 min avant le début à 15 min après la fin
      canMark:
        !sched.isCancelledThisWeek &&
        now.getTime() >= rosterDate.getTime() - 30 * 60 * 1000 &&
        now.getTime() <= rosterDate.getTime() + sessionDurationMs(s) + 15 * 60 * 1000,
      reservations: s.reservations
        .filter((r) => r.sessionDate?.getTime() === rosterDate.getTime())
        .map((r) => ({
          id: r.id,
          status: r.status,
          user: r.user,
        })),
    };
  });

  const serializedBilans = rawBilans.map((b) => ({
    id: b.id,
    scheduledAt: b.scheduledAt.toISOString(),
    notes: b.notes,
    status: b.status,
    member: b.member,
  }));

  return (
    <>
      {/* Rafraîchissement automatique : la page suit l'heure réelle sans F5 */}
      <AutoRefresh intervalMs={20_000} />
      <CoachDashboardClient
        coach={serializedCoach}
        sessions={serializedSessions}
        bilans={serializedBilans}
      />
    </>
  );
}