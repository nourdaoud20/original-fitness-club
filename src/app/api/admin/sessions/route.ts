import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { getRealTimeSessionStatus } from "@/lib/schedule";
import { createCancellationAlert, removeCancellationAlert } from "@/lib/alerts";
import { freeReservations, restoreReservations } from "@/lib/reservations";
import { parseBody, sessionSchema, sessionUpdateSchema } from "@/lib/validation";
import { notifierAdherentsActifs, notifierPlaceConfirmee, notifierPlusieurs } from "@/lib/notifications";

export async function POST(req: Request) {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
  }

  const parsed = await parseBody(req, sessionSchema);
  if (!parsed.success) return parsed.response;
  const { title, dayOfWeek, startTime, endTime, capacity, coachId } = parsed.data;

  const coach = await prisma.user.findUnique({ where: { id: coachId } });
  if (!coach || coach.role !== "COACH") {
    return NextResponse.json({ error: "Coach introuvable." }, { status: 400 });
  }

  const newSession = await prisma.session.create({
    data: {
      title,
      dayOfWeek,
      startTime: new Date(startTime),
      endTime: new Date(endTime),
      capacity: Number(capacity),
      coachId: Number(coachId),
      status: "SCHEDULED",
      cancelledWeekKey: null,
    },
  });

  // Notification : tous les adhérents actifs découvrent le nouveau cours
  await notifierAdherentsActifs(
    "NOUVEAU_COURS",
    `Nouveau cours au planning : ${title} avec ${coach.name}, le ${dayOfWeek.toLowerCase()} de ${tunisHHMM(
      newSession.startTime
    )} à ${tunisHHMM(newSession.endTime)}. Réserve ta place !`
  );

  return NextResponse.json({ session: newSession }, { status: 201 });
}

// Heure "HH:MM" d'une date, lue à l'heure de Tunis
function tunisHHMM(date: Date): string {
  return date.toLocaleTimeString("fr-FR", {
    timeZone: "Africa/Tunis",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// PUT : modifier un cours (titre, jour, horaires, capacité, coach)
export async function PUT(req: Request) {
  try {
    const session = await getSession();
    if (!session || session.role !== "ADMIN") {
      return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
    }

    const parsed = await parseBody(req, sessionUpdateSchema);
    if (!parsed.success) return parsed.response;
    const { id, title, dayOfWeek, capacity, coachId } = parsed.data;
    const startTime = new Date(parsed.data.startTime);
    const endTime = new Date(parsed.data.endTime);

    const existing = await prisma.session.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Cours introuvable." }, { status: 404 });
    }

    const coach = await prisma.user.findUnique({ where: { id: coachId } });
    if (!coach || coach.role !== "COACH") {
      return NextResponse.json({ error: "Coach introuvable." }, { status: 400 });
    }

    // Le créneau (jour / début / fin) a-t-il changé ?
    const slotChanged =
      (existing.dayOfWeek ?? "").toUpperCase() !== dayOfWeek.toUpperCase() ||
      tunisHHMM(existing.startTime) !== tunisHHMM(startTime) ||
      tunisHHMM(existing.endTime) !== tunisHHMM(endTime);

    await prisma.session.update({
      where: { id },
      data: {
        title,
        dayOfWeek,
        startTime,
        endTime,
        capacity,
        coachId,
        // Nouveau créneau : une annulation prévue sur l'ancien horaire n'a plus de sens
        ...(slotChanged ? { status: "SCHEDULED", cancelledWeekKey: null } : {}),
      },
    });

    const now = new Date();
    let freed = 0;

    if (slotChanged) {
      // Les réservations à venir portaient sur l'ancien horaire → libérées
      const aVenir = { sessionId: id, sessionDate: { gt: now }, status: { in: ["CONFIRMED", "WAITLIST"] } };
      const concernees = await prisma.reservation.findMany({ where: aVenir, select: { userId: true } });
      const result = await prisma.reservation.updateMany({
        where: aVenir,
        data: { status: "CANCELLED" },
      });
      freed = result.count;

      // Notification : les inscrits doivent réserver à nouveau sur le nouvel horaire
      await notifierPlusieurs(
        concernees.map((r) => r.userId),
        "COURS_MODIFIE",
        `Le cours ${title} change d'horaire : désormais le ${dayOfWeek.toLowerCase()} de ${tunisHHMM(
          startTime
        )} à ${tunisHHMM(endTime)}. Ta réservation a été libérée : réserve à nouveau ta place.`
      );

      // On remplace une éventuelle alerte d'annulation par une alerte "changement d'horaire" (7 jours)
      await removeCancellationAlert(id);
      await prisma.alert.create({
        data: {
          message: `Le cours ${title} change d'horaire : désormais le ${dayOfWeek.toLowerCase()} de ${tunisHHMM(
            startTime
          )} à ${tunisHHMM(endTime)}.${freed > 0 ? " Merci de réserver à nouveau votre place." : ""}`,
          isActive: true,
          expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
          sessionId: id,
        },
      });
    } else if (capacity > existing.capacity) {
      // Capacité augmentée → on promeut la file d'attente des séances à venir (FIFO)
      const waiting = await prisma.reservation.findMany({
        where: { sessionId: id, sessionDate: { gt: now }, status: "WAITLIST" },
        orderBy: { createdAt: "asc" },
      });
      for (const r of waiting) {
        const seats = await prisma.reservation.count({
          where: { sessionId: id, sessionDate: r.sessionDate, status: { in: ["CONFIRMED", "PRESENT"] } },
        });
        if (seats < capacity) {
          await prisma.reservation.update({ where: { id: r.id }, data: { status: "CONFIRMED" } });
          await notifierPlaceConfirmee(r.id);
        }
      }
    }

    return NextResponse.json({
      message: slotChanged
        ? `Cours « ${title} » modifié : nouvel horaire publié${
            freed > 0 ? `, ${freed} réservation(s) à venir libérée(s)` : ""
          }.`
        : `Cours « ${title} » modifié.`,
    });
  } catch (error) {
    console.error("Erreur PUT /api/admin/sessions :", error);
    return NextResponse.json({ error: "Erreur serveur." }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const session = await getSession();
    if (!session || session.role !== "ADMIN") {
      return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
    }

    const body = await req.json();
    const id = Number(body.id);
    const isCancelling = body.status === "CANCELLED";

    if (!id) {
      return NextResponse.json({ error: "ID séance manquant." }, { status: 400 });
    }

    const target = await prisma.session.findUnique({ where: { id } });
    if (!target) {
      return NextResponse.json({ error: "Séance introuvable." }, { status: 404 });
    }

    // On annule la séance concernée (en cours, sinon la prochaine) et pas "la semaine d'aujourd'hui"
    const sched = getRealTimeSessionStatus(target.dayOfWeek, target.startTime, target.endTime, new Date());
    const dateLabel = sched.occurrenceStart.toLocaleDateString("fr-FR", {
      timeZone: "Africa/Tunis",
      weekday: "long",
      day: "numeric",
      month: "long",
    });

    await prisma.session.update({
      where: { id },
      data: {
        status: isCancelling ? "CANCELLED" : "SCHEDULED",
        cancelledWeekKey: isCancelling ? sched.weekKey : null,
      },
    });

    // Alerte automatique : publiée à l'annulation, retirée à la réactivation
    // + libération des inscrits à l'annulation, restauration à la réactivation
    let count = 0;
    if (isCancelling) {
      count = await freeReservations(id, sched.occurrenceStart);
      await createCancellationAlert(target, sched.occurrenceStart);
    } else {
      count = await restoreReservations(id, sched.occurrenceStart, target.capacity);
      await removeCancellationAlert(id);
    }

    return NextResponse.json({
      message: isCancelling
        ? `Séance du ${dateLabel} annulée : ${count} adhérent(s) libéré(s), alerte publiée (réactivation automatique la semaine suivante).`
        : `Séance du ${dateLabel} réactivée (${count} réservation(s) restaurée(s)).`,
    });
  } catch (error) {
    console.error("Erreur PATCH /api/admin/sessions :", error);
    return NextResponse.json({ error: "Erreur serveur." }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const id = Number(searchParams.get("id"));

  // Notification : les inscrits aux séances à venir sont prévenus de la suppression
  const cours = await prisma.session.findUnique({ where: { id }, select: { title: true } });
  const aVenir = await prisma.reservation.findMany({
    where: { sessionId: id, sessionDate: { gt: new Date() }, status: { in: ["CONFIRMED", "WAITLIST"] } },
    select: { userId: true },
  });
  if (cours) {
    await notifierPlusieurs(
      aVenir.map((r) => r.userId),
      "COURS_ANNULE",
      `Le cours ${cours.title} a été retiré du planning. Tes réservations à venir pour ce cours sont annulées.`
    );
  }

  await prisma.reservation.deleteMany({ where: { sessionId: id } });
  await prisma.session.delete({ where: { id } });

  return NextResponse.json({ ok: true });
}