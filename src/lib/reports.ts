// =====================================================================
// Statistiques d'émargement & rapports de l'admin (calculés à l'heure de Tunis)
// =====================================================================
import { prisma } from "@/lib/prisma";

export interface CourseStat {
  sessionId: number;
  title: string;
  present: number;
  absent: number;
  rate: number; // taux de présence en %
}

export interface Reports {
  periodDays: number;
  totalPresent: number;
  totalAbsent: number;
  attendanceRate: number | null; // null si aucune séance clôturée sur la période
  scansToday: number;
  monthRevenue: number;
  activeMembers: number;
  blockedMembers: number;
  perCourse: CourseStat[];
}

/** Minuit (heure de Tunis) du jour donné, décalé de `dayOffset` jours. */
function tunisMidnight(now: Date, dayOffset = 0): Date {
  const day = now.toLocaleDateString("en-CA", { timeZone: "Africa/Tunis" }); // "2026-11-29"
  const d = new Date(`${day}T00:00:00+01:00`);
  return new Date(d.getTime() + dayOffset * 24 * 60 * 60 * 1000);
}

export async function getReports(now: Date = new Date(), periodDays = 30): Promise<Reports> {
  const todayStart = tunisMidnight(now);
  const periodStart = tunisMidnight(now, -periodDays);
  const monthLabel = now.toLocaleDateString("en-CA", { timeZone: "Africa/Tunis" }).slice(0, 7); // "2026-11"
  const monthStart = new Date(`${monthLabel}-01T00:00:00+01:00`);

  const [grouped, sessions, scansToday, monthTx, activeMembers, blockedMembers] = await Promise.all([
    // Présents / absents par cours sur la période (séances déjà passées)
    prisma.reservation.groupBy({
      by: ["sessionId", "status"],
      where: {
        sessionDate: { gte: periodStart, lte: now },
        status: { in: ["PRESENT", "ABSENT"] },
      },
      _count: { _all: true },
    }),
    prisma.session.findMany({ select: { id: true, title: true } }),
    prisma.reservation.count({
      where: { status: "PRESENT", sessionDate: { gte: todayStart, lte: now } },
    }),
    prisma.membershipTransaction.aggregate({
      where: { date: { gte: monthStart } },
      _sum: { amount: true },
    }),
    prisma.user.count({ where: { role: "MEMBER", subscriptionEnd: { gte: now } } }),
    prisma.user.count({ where: { role: "MEMBER", fairPlayBlockedUntil: { gt: now } } }),
  ]);

  const titles = new Map(sessions.map((s) => [s.id, s.title]));
  const byCourse = new Map<number, { present: number; absent: number }>();
  for (const g of grouped) {
    const entry = byCourse.get(g.sessionId) ?? { present: 0, absent: 0 };
    if (g.status === "PRESENT") entry.present += g._count._all;
    else entry.absent += g._count._all;
    byCourse.set(g.sessionId, entry);
  }

  const perCourse: CourseStat[] = [...byCourse.entries()]
    .map(([sessionId, c]) => ({
      sessionId,
      title: titles.get(sessionId) ?? `Cours #${sessionId}`,
      present: c.present,
      absent: c.absent,
      rate: Math.round((100 * c.present) / (c.present + c.absent)),
    }))
    .sort((a, b) => b.present + b.absent - (a.present + a.absent));

  const totalPresent = perCourse.reduce((sum, c) => sum + c.present, 0);
  const totalAbsent = perCourse.reduce((sum, c) => sum + c.absent, 0);

  return {
    periodDays,
    totalPresent,
    totalAbsent,
    attendanceRate:
      totalPresent + totalAbsent > 0
        ? Math.round((100 * totalPresent) / (totalPresent + totalAbsent))
        : null,
    scansToday,
    monthRevenue: monthTx._sum.amount ?? 0,
    activeMembers,
    blockedMembers,
    perCourse,
  };
}