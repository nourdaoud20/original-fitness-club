import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";

// POST : changement OBLIGATOIRE après un mot de passe temporaire (réinitialisation)
export async function POST(request: Request) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Session expirée, reconnectez-vous." }, { status: 401 });
    }

    const user = await prisma.user.findUnique({ where: { id: Number(session.userId) } });
    if (!user) {
      return NextResponse.json({ error: "Utilisateur introuvable." }, { status: 404 });
    }
    if (!user.mustChangePassword) {
      return NextResponse.json(
        { error: "Utilisez « Mon Compte » pour modifier votre mot de passe." },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => null);
    const newPassword = typeof body?.newPassword === "string" ? body.newPassword : "";

    if (newPassword.length < 6) {
      return NextResponse.json(
        { error: "Le nouveau mot de passe doit contenir au moins 6 caractères." },
        { status: 400 }
      );
    }

    // Interdit de garder le mot de passe temporaire (connu de l'accueil)
    if (await bcrypt.compare(newPassword, user.password)) {
      return NextResponse.json(
        { error: "Choisissez un mot de passe différent du mot de passe temporaire." },
        { status: 400 }
      );
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { password: await bcrypt.hash(newPassword, 10), mustChangePassword: false },
    });

    const home =
      user.role === "ADMIN"
        ? "/admin"
        : user.role === "COACH"
        ? "/coach"
        : user.role === "RECEPTIONIST"
        ? "/reception"
        : "/dashboard";

    return NextResponse.json({ message: "Mot de passe enregistré !", redirectTo: home });
  } catch (error) {
    console.error("Erreur POST /api/auth/change-password :", error);
    return NextResponse.json({ error: "Erreur serveur." }, { status: 500 });
  }
}