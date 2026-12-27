import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";

// PATCH : l'adhérent ouvre la cloche → toutes ses notifications passent en « lues »
export async function PATCH() {
  try {
    const session = await getSession();
    if (!session || session.role !== "MEMBER") {
      return NextResponse.json({ error: "Accès réservé aux adhérents." }, { status: 403 });
    }

    const result = await prisma.notification.updateMany({
      where: { userId: Number(session.userId), isRead: false },
      data: { isRead: true },
    });

    return NextResponse.json({ updated: result.count });
  } catch (error) {
    console.error("Erreur PATCH /api/member/notifications :", error);
    return NextResponse.json({ error: "Erreur serveur." }, { status: 500 });
  }
}