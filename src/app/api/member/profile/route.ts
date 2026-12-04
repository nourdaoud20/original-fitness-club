import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";

export async function PATCH(request: Request) {
  try {
    const session = await getSession();
    if (!session || session.role !== "MEMBER") {
      return NextResponse.json({ error: "Accès réservé aux adhérents." }, { status: 403 });
    }

    const userId = Number(session.userId);
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return NextResponse.json({ error: "Utilisateur introuvable." }, { status: 404 });
    }

    const body = await request.json();

    // Cas 1 : Changement de mot de passe
    if (body.action === "password") {
      const currentPassword = String(body.currentPassword || "");
      const newPassword = String(body.newPassword || "");

      if (!currentPassword || newPassword.length < 6) {
        return NextResponse.json(
          { error: "Le nouveau mot de passe doit contenir au moins 6 caractères." },
          { status: 400 }
        );
      }

      const isValid = await bcrypt.compare(currentPassword, user.password);
      if (!isValid) {
        return NextResponse.json(
          { error: "Le mot de passe actuel est incorrect." },
          { status: 401 }
        );
      }

      const hashedPassword = await bcrypt.hash(newPassword, 10);
      await prisma.user.update({
        where: { id: userId },
        data: { password: hashedPassword, mustChangePassword: false },
      });

      return NextResponse.json({ message: "Mot de passe modifié avec succès !" });
    }

    // Cas 2 : Mise à jour instantanée de la photo de profil (ajout / remplacement / suppression)
    if (body.action === "avatar") {
      const avatarUrl = typeof body.avatarUrl === "string" ? body.avatarUrl : null;
      await prisma.user.update({
        where: { id: userId },
        data: { avatarUrl },
      });
      return NextResponse.json({
        message: avatarUrl ? "Photo de profil mise à jour !" : "Photo de profil supprimée.",
      });
    }

    // Cas 3 : Mise à jour des coordonnées (Email strictement fixe)
    const name = typeof body.name === "string" ? body.name.trim() : user.name;
    const phone = typeof body.phone === "string" ? body.phone.trim() : user.phone;

    if (!name) {
      return NextResponse.json({ error: "Le nom est obligatoire." }, { status: 400 });
    }

    await prisma.user.update({
      where: { id: userId },
      data: {
        name,
        phone: phone || null,
      },
    });

    return NextResponse.json({ message: "Informations mises à jour !" });
  } catch (error) {
    console.error("Erreur PATCH /api/member/profile :", error);
    return NextResponse.json({ error: "Erreur serveur lors de la mise à jour." }, { status: 500 });
  }
}