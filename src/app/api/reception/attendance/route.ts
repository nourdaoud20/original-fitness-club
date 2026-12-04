import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { getRealTimeSessionStatus, getWeekKey } from "@/lib/schedule";
import { closeEndedSeances, sessionDurationMs } from "@/lib/reservations";

export const dynamic = "force-dynamic";

// GET : supervision du pointage en direct
// → toutes les séances d'AUJOURD'HUI (heure de Tunis) avec l'état d'émargement de chaque inscrit.
// L'interface de la réception appelle cette route toutes les 10 secondes.
export async function GET() {
  const session = await getSession();
  if (!session || (session.role !== "RECEPTIONIST" && session.role !== "ADMIN")) {
    return NextResponse.json({ error: "Accès réservé à la réception." }, { status: 403 });
  }

  const now = new Date();
  await closeEndedSeances(now); // les séances terminées passent en Absent automatiquement

  const sessions = await prisma.session.findMany({
    include: { coach: { select: { name: true } } },
  });

  // On garde uniquement les cours qui ont lieu aujourd'hui
  const today = sessions
    .map((s) => ({
      s,
      sched: getRealTimeSessionStatus(s.dayOfWeek, s.startTime, s.endTime, now),
    }))
    .filter(({ sched }) => sched.isToday)
    .sort((a, b) => a.sched.currentOccurrenceStart.getTime() - b.sched.currentOccurrenceStart.getTime());

  const seances = await Promise.all(
    today.map(async ({ s, sched }) => {
      const start = sched.currentOccurrenceStart;
      const end = new Date(start.getTime() + sessionDurationMs(s));
      const isCancelled = s.status === "CANCELLED" && s.cancelledWeekKey === getWeekKey(start);

      const roster = await prisma.reservation.findMany({
        where: { sessionId: s.id, sessionDate: start, status: { not: "EXPIRED" } },
        include: { user: { select: { name: true, matricule: true } } },
        orderBy: { createdAt: "asc" },
      });

      return {
        sessionId: s.id,
        title: s.title,
        coachName: s.coach.name,
        start: start.toISOString(),
        end: end.toISOString(),
        capacity: s.capacity,
        phase: isCancelled
          ? "CANCELLED"
          : now < start
          ? "UPCOMING"
          : now < end
          ? "ONGOING"
          : "FINISHED",
        counts: {
          present: roster.filter((r) => r.status === "PRESENT").length,
          expected: roster.filter((r) => r.status === "CONFIRMED").length,
          absent: roster.filter((r) => r.status === "ABSENT").length,
          waitlist: roster.filter((r) => r.status === "WAITLIST").length,
        },
        roster: roster.map((r) => ({
          id: r.id,
          status: r.status,
          name: r.user.name,
          matricule: r.user.matricule,
        })),
      };
    })
  );

  return NextResponse.json({ generatedAt: now.toISOString(), seances });
}