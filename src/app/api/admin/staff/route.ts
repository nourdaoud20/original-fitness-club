import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { parseBody, staffSchema } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    const session = await getSession();
    if (!session || session.role !== "ADMIN") {
      return NextResponse.json({ error: "Accès réservé à l'administrateur." }, { status: 403 });
    }

    const parsed = await parseBody(request, staffSchema);
    if (!parsed.success) return parsed.response;
    const { name, email, phone, password, role } = parsed.data;

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return NextResponse.json({ error: "Cet email est déjà utilisé." }, { status: 409 });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const created = await prisma.user.create({
      data: {
        name,
        email,
        phone: phone || null,
        password: hashedPassword,
        role,
      },
    });

    return NextResponse.json(
      {
        staff: { id: created.id, name: created.name, email: created.email, role: created.role },
        message: `${role === "COACH" ? "Coach" : "Réceptionniste"} ${name} ajouté(e) avec succès !`,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Erreur POST /api/admin/staff :", error);
    return NextResponse.json({ error: "Erreur serveur." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const session = await getSession();
    if (!session || session.role !== "ADMIN") {
      return NextResponse.json({ error: "Accès réservé à l'administrateur." }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const id = Number(searchParams.get("id"));
    if (!id) {
      return NextResponse.json({ error: "ID manquant." }, { status: 400 });
    }

    const sessionsCount = await prisma.session.count({ where: { coachId: id } });
    if (sessionsCount > 0) {
      return NextResponse.json(
        { error: "Impossible de supprimer ce coach tant qu'il a des cours assignés." },
        { status: 400 }
      );
    }

    await prisma.user.delete({ where: { id } });
    return NextResponse.json({ message: "Membre du personnel supprimé." });
  } catch (error) {
    console.error("Erreur DELETE /api/admin/staff :", error);
    return NextResponse.json({ error: "Erreur serveur lors de la suppression." }, { status: 500 });
  }
}