import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";

export async function POST(request: Request) {
  try {
    const session = await getSession();
    if (!session || (session.role !== "ADMIN" && session.role !== "RECEPTIONIST")) {
      return NextResponse.json({ error: "Accès non autorisé." }, { status: 403 });
    }

    const body = await request.json();
    const { name, email, matricule, password, durationMonths, amountPaid } = body;

    if (!name || !email || !matricule || !password) {
      return NextResponse.json(
        { error: "Nom, email, matricule et mot de passe sont obligatoires." },
        { status: 400 }
      );
    }

    const existing = await prisma.user.findFirst({
      where: {
        OR: [{ email: email.trim().toLowerCase() }, { matricule: matricule.trim() }],
      },
    });

    if (existing) {
      return NextResponse.json(
        { error: "Cet email ou ce matricule est déjà utilisé par un autre compte." },
        { status: 400 }
      );
    }

    const months = Number(durationMonths) || 1;
    const subscriptionEnd = new Date();
    subscriptionEnd.setMonth(subscriptionEnd.getMonth() + months);

    const hashedPassword = await bcrypt.hash(password, 10);

    const member = await prisma.user.create({
      data: {
        name: name.trim(),
        email: email.trim().toLowerCase(),
        matricule: matricule.trim(),
        password: hashedPassword,
        role: "MEMBER",
        subscriptionEnd,
        transactions: {
          create: {
            amount: Number(amountPaid) || 0,
          },
        },
      },
      select: {
        id: true,
        name: true,
        email: true,
        matricule: true,
        subscriptionEnd: true,
      },
    }); 

    return NextResponse.json({ member }, { status: 201 });
  } catch (error: unknown) {
    console.error("Erreur POST /api/admin/members :", error);
    const message =
      error instanceof Error ? error.message : "Erreur serveur lors de la création de l'adhérent.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}