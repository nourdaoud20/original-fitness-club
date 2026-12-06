import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";

export async function POST(request: Request) {
  try {
    const session = await getSession();
    if (!session || (session.role !== "RECEPTIONIST" && session.role !== "ADMIN")) {
      return NextResponse.json({ error: "Accès réservé à la réception." }, { status: 403 });
    }

    const body = await request.json();
    const rawQuery = typeof body.query === "string" ? body.query.trim() : "";

    if (!rawQuery) {
      return NextResponse.json({ error: "Veuillez scanner un QR ou saisir un matricule." }, { status: 400 });
    }

    let extractedMatricule: string | null = null;
    try {
      const parsed = JSON.parse(rawQuery);
      if (parsed.matricule) extractedMatricule = String(parsed.matricule).trim().toUpperCase();
    } catch {
      extractedMatricule = rawQuery.toUpperCase();
    }

    const member = await prisma.user.findFirst({
      where: {
        role: "MEMBER",
        OR: [
          { matricule: extractedMatricule || "" },
          { email: rawQuery.toLowerCase() },
          { name: { contains: rawQuery, mode: "insensitive" } }, // PostgreSQL : sans tenir compte des majuscules
        ],
      },
      include: {
        reservations: {
          where: { status: { in: ["CONFIRMED", "PRESENT"] } },
          include: { session: { select: { title: true, dayOfWeek: true } } },
          take: 3,
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!member) {
      return NextResponse.json(
        { error: "Aucun adhérent trouvé pour ce code ou nom." },
        { status: 404 }
      );
    }

    const now = new Date();
    const isSubscriptionValid = member.subscriptionEnd
      ? new Date(member.subscriptionEnd) >= now
      : false;
    const isFairPlayBlocked = member.fairPlayBlockedUntil
      ? new Date(member.fairPlayBlockedUntil) > now
      : false;

    const authorized = isSubscriptionValid && !isFairPlayBlocked;

    return NextResponse.json({
      authorized,
      member: {
        id: member.id,
        name: member.name,
        email: member.email,
        phone: member.phone,
        avatarUrl: member.avatarUrl,
        matricule: member.matricule,
        subscriptionEnd: member.subscriptionEnd,
        fairPlayBlockedUntil: member.fairPlayBlockedUntil,
        absencesCount: member.absencesCount,
        isSubscriptionValid,
        isFairPlayBlocked,
        upcomingSessions: member.reservations.map((r) => ({
          id: r.id,
          title: r.session.title,
          dayOfWeek: r.session.dayOfWeek,
        })),
      },
    });
  } catch (error) {
    console.error("Erreur POST /api/reception/checkin :", error);
    return NextResponse.json({ error: "Erreur serveur lors du contrôle d'accès." }, { status: 500 });
  }
}