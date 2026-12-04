import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { generateTempPassword } from "@/lib/password";

// Qui peut réinitialiser le mot de passe de qui :
// - Réception → adhérents uniquement
// - Admin     → adhérents, coachs et réceptionnistes (jamais un autre admin)
const ALLOWED_TARGETS: Record<string, string[]> = {
  RECEPTIONIST: ["MEMBER"],
  ADMIN: ["MEMBER", "COACH", "RECEPTIONIST"],
};

// POST : génère un mot de passe temporaire (affiché UNE seule fois) et oblige
// l'utilisateur à le changer à sa prochaine connexion.
export async function POST(request: Request) {
  try {
    const session = await getSession();
    const allowed = session ? ALLOWED_TARGETS[session.role] : undefined;
    if (!session || !allowed) {
      return NextResponse.json({ error: "Accès non autorisé." }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    const userId = Number(body?.userId);
    if (!userId) {
      return NextResponse.json({ error: "Utilisateur invalide." }, { status: 400 });
    }

    const target = await prisma.user.findUnique({ where: { id: userId } });
    if (!target) {
      return NextResponse.json({ error: "Utilisateur introuvable." }, { status: 404 });
    }
    if (!allowed.includes(target.role)) {
      return NextResponse.json(
        { error: "Vous n'avez pas le droit de réinitialiser ce compte." },
        { status: 403 }
      );
    }

    const tempPassword = generateTempPassword();
    await prisma.user.update({
      where: { id: target.id },
      data: {
        password: await bcrypt.hash(tempPassword, 10),
        mustChangePassword: true,
      },
    });

    // Le mot de passe en clair n'est jamais stocké : il est renvoyé ici une seule fois
    return NextResponse.json({
      tempPassword,
      message: `Mot de passe de ${target.name} réinitialisé.`,
    });
  } catch (error) {
    console.error("Erreur POST /api/password-reset :", error);
    return NextResponse.json({ error: "Erreur serveur." }, { status: 500 });
  }
}