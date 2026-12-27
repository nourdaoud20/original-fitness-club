import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { getBookableOccurrence, getRealTimeSessionStatus, getWeekKey } from "@/lib/schedule";
import MemberDashboardClient from "@/components/MemberDashboardClient";
import { getActiveAlertMessages } from "@/lib/alerts";
import { closeEndedSeances } from "@/lib/reservations";
import AutoRefresh from "@/components/AutoRefresh";
import { getFloorStatuses } from "@/lib/floor";
import { verifierExpirationAbonnement } from "@/lib/notifications";

export const metadata = { title: "Mon Espace Adhérent" };

export const dynamic = "force-dynamic";

export default async function MemberDashboardPage() {
  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (session.role === "ADMIN") redirect("/admin");
  if (session.role === "COACH") redirect("/coach");
  if (session.role === "RECEPTIONIST") redirect("/reception");

  // Clôture automatique des séances terminées (absences + Fair-Play) avant affichage
  await closeEndedSeances();

  const user = await prisma.user.findUnique({
    where: { id: Number(session.userId) },
  });

  if (!user) {
    redirect("/login");
  }

  // Mot de passe temporaire → changement obligatoire avant toute action
  if (user.mustChangePassword) redirect("/changer-mot-de-passe");

  const now = new Date();

  // Rappel automatique si l'abonnement se termine dans 7 jours ou moins (envoyé une seule fois)
  await verifierExpirationAbonnement(user);

  // Notifications de l'adhérent (si la table n'existe pas encore : liste vide, la page s'affiche quand même)
  const rawNotifications = await prisma.notification
    .findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 30 })
    .catch(() => []);

  const [activeAlerts, rawSessions, rawReservations, coaches, rawBilans, rawTransactions] =
    await Promise.all([
      getActiveAlertMessages(now),
      prisma.session.findMany({
        include: {
          coach: { select: { id: true, name: true } },
          reservations: {
            where: { status: { in: ["CONFIRMED", "WAITLIST", "PRESENT"] } },
            select: { status: true, sessionDate: true },
          },
        },
        orderBy: { startTime: "asc" },
      }),
      prisma.reservation.findMany({
        where: { userId: user.id },
        include: {
          session: {
            include: {
              coach: { select: { name: true } },
            },
          },
        },
        orderBy: { sessionDate: "desc" },
      }),
      prisma.user.findMany({
        where: { role: "COACH" },
        select: { id: true, name: true, isOnFloor: true },
        orderBy: { name: "asc" },
      }),
      prisma.orientationBooking.findMany({
        where: { memberId: user.id },
        include: {
          coach: { select: { name: true } },
        },
        orderBy: { scheduledAt: "desc" },
      }),
      prisma.membershipTransaction.findMany({
        where: { userId: user.id },
        orderBy: { date: "desc" },
      }),
    ]);

  // Statut plateau réel des coachs (fin automatique, masqué pendant leurs cours)
  const floorStatuses = await getFloorStatuses();
  const coachesWithFloor = coaches.map((c) => {
    const f = floorStatuses.get(c.id);
    return { ...c, isOnFloor: f?.isOnFloor ?? false, floorUntil: f?.floorUntil ?? null, inClass: f?.inClass ?? false };
  });

  const serializedMember = {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    avatarUrl: user.avatarUrl,
    matricule: user.matricule,
    subscriptionEnd: user.subscriptionEnd ? user.subscriptionEnd.toISOString() : null,
    fairPlayBlockedUntil: user.fairPlayBlockedUntil ? user.fairPlayBlockedUntil.toISOString() : null,
    absencesCount: user.absencesCount,
  };

  // Durée d'un cours (gère un cours qui finit après minuit)
  const DAY_MS = 24 * 60 * 60 * 1000;
  const durationOf = (s: { startTime: Date; endTime: Date }) =>
    ((s.endTime.getTime() - s.startTime.getTime()) % DAY_MS + DAY_MS) % DAY_MS || DAY_MS;

  const serializedSessions = rawSessions.map((s) => {
    const sched = getRealTimeSessionStatus(
      s.dayOfWeek,
      s.startTime,
      s.endTime,
      now,
      s.status,
      s.cancelledWeekKey
    );

    // Séance que l'adhérent peut réserver maintenant (heure de Tunis) :
    // si le cours a commencé / est fini / est annulé cette semaine → semaine suivante
    const bookableDate = getBookableOccurrence(
      s.dayOfWeek,
      s.startTime,
      s.endTime,
      now,
      s.status,
      s.cancelledWeekKey
    );
    // Jauge comptée uniquement sur CETTE séance
    const sameSeance = s.reservations.filter(
      (r) => r.sessionDate?.getTime() === bookableDate.getTime()
    );

    return {
      id: s.id,
      title: s.title,
      dayOfWeek: s.dayOfWeek,
      startTime: s.startTime.toISOString(),
      endTime: s.endTime.toISOString(),
      capacity: s.capacity,
      // Si l'annulation appartenait à une semaine passée, on expose SCHEDULED
      status: sched.isCancelledThisWeek ? "CANCELLED" : "SCHEDULED",
      isCancelledThisWeek: sched.isCancelledThisWeek,
      canBook: sched.canBook,
      isOngoing: sched.isOngoing,
      isPastToday: sched.isPastToday,
      // Date de la séance annulée (pour l'afficher à l'adhérent)
      cancelledDate: sched.isCancelledThisWeek ? sched.occurrenceStart.toISOString() : null,
      bookableDate: bookableDate.toISOString(),
      coach: s.coach,
      confirmedCount: sameSeance.filter((r) => r.status === "CONFIRMED" || r.status === "PRESENT")
        .length,
      waitlistCount: sameSeance.filter((r) => r.status === "WAITLIST").length,
    };
  });

  const serializedReservations = rawReservations.map((r) => {
    const sched = getRealTimeSessionStatus(
      r.session.dayOfWeek,
      r.session.startTime,
      r.session.endTime,
      now,
      r.session.status,
      r.session.cancelledWeekKey
    );

    // Séance réservée annulée ? (annulation rattachée à la semaine de CETTE séance)
    const isSeanceCancelled =
      r.sessionDate !== null &&
      r.session.status === "CANCELLED" &&
      r.session.cancelledWeekKey === getWeekKey(r.sessionDate);

    return {
      id: r.id,
      sessionId: r.sessionId,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
      sessionDate: r.sessionDate ? r.sessionDate.toISOString() : null,
      sessionEnd: r.sessionDate
        ? new Date(r.sessionDate.getTime() + durationOf(r.session)).toISOString()
        : null,
      isSeanceCancelled,
      session: {
        id: r.session.id,
        title: r.session.title,
        dayOfWeek: r.session.dayOfWeek,
        startTime: r.session.startTime.toISOString(),
        endTime: r.session.endTime.toISOString(),
        status: sched.isCancelledThisWeek ? "CANCELLED" : "SCHEDULED",
        isCancelledThisWeek: sched.isCancelledThisWeek,
        isOngoing: sched.isOngoing,
        coach: r.session.coach,
      },
    };
  });

  const serializedBilans = rawBilans.map((b) => ({
    id: b.id,
    scheduledAt: b.scheduledAt.toISOString(),
    notes: b.notes,
    status: b.status,
    coach: b.coach,
  }));

  const serializedTransactions = rawTransactions.map((t) => ({
    id: t.id,
    amount: t.amount,
    date: t.date.toISOString(),
  }));

  const serializedNotifications = rawNotifications.map((n) => ({
    id: n.id,
    type: n.type,
    message: n.message,
    isRead: n.isRead,
    createdAt: n.createdAt.toISOString(),
  }));

  return (
    <>
      {/* Rafraîchissement automatique : la page suit l'heure réelle sans F5 */}
      <AutoRefresh intervalMs={30_000} />
      <MemberDashboardClient
        member={serializedMember}
        alertMessages={activeAlerts}
        sessions={serializedSessions}
        reservations={serializedReservations}
        coaches={coachesWithFloor}
        bilans={serializedBilans}
        transactions={serializedTransactions}
        notifications={serializedNotifications}
      />
    </>
  );
}