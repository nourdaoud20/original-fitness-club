import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { MembershipError, createMember, renewMember } from "@/lib/membership";
import { adminMemberSchema, adminRenewSchema, parseBody } from "@/lib/validation";

// Même logique que la réception (src/lib/membership.ts)

function errorResponse(error: unknown, context: string) {
  if (error instanceof MembershipError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(`Erreur ${context} :`, error);
  // On ne renvoie jamais le message technique de l'erreur au navigateur
  return NextResponse.json({ error: "Erreur serveur." }, { status: 500 });
}

async function isDeskStaff() {
  const session = await getSession();
  return !!session && (session.role === "ADMIN" || session.role === "RECEPTIONIST");
}

export async function POST(request: Request) {
  try {
    if (!(await isDeskStaff())) {
      return NextResponse.json({ error: "Accès non autorisé." }, { status: 403 });
    }

    const parsed = await parseBody(request, adminMemberSchema);
    if (!parsed.success) return parsed.response;
    // Durée + montant + libellé viennent de la formule (catalogue des tarifs)
    const result = await createMember(parsed.data);

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return errorResponse(error, "POST /api/admin/members");
  }
}

export async function PUT(request: Request) {
  try {
    if (!(await isDeskStaff())) {
      return NextResponse.json({ error: "Accès non autorisé." }, { status: 403 });
    }

    const parsed = await parseBody(request, adminRenewSchema);
    if (!parsed.success) return parsed.response;
    return NextResponse.json(await renewMember(parsed.data));
  } catch (error) {
    return errorResponse(error, "PUT /api/admin/members");
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await getSession();
    if (!session || session.role !== "ADMIN") {
      return NextResponse.json({ error: "Accès réservé à l'administrateur." }, { status: 403 });
    }

    const body = await request.json();
    const memberId = Number(body.memberId);
    if (!memberId) {
      return NextResponse.json({ error: "ID adhérent manquant." }, { status: 400 });
    }

    await prisma.user.update({
      where: { id: memberId },
      data: {
        fairPlayBlockedUntil: null,
        absencesCount: 0,
      },
    });

    return NextResponse.json({ message: "Sanction Fair-Play levée et compteur remis à 0." });
  } catch (error) {
    console.error("Erreur PATCH /api/admin/members :", error);
    return NextResponse.json({ error: "Erreur serveur." }, { status: 500 });
  }
}