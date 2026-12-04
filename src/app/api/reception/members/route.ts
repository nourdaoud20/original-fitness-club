import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { MembershipError, createMember, renewMember } from "@/lib/membership";
import { parseBody, receptionMemberSchema, receptionRenewSchema } from "@/lib/validation";

async function isDeskStaff() {
  const session = await getSession();
  return !!session && (session.role === "RECEPTIONIST" || session.role === "ADMIN");
}

function errorResponse(error: unknown, context: string) {
  if (error instanceof MembershipError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(`Erreur ${context} :`, error);
  return NextResponse.json({ error: "Erreur serveur." }, { status: 500 });
}

// POST : Enregistrer un nouvel adhérent au guichet + Encaissement initial
export async function POST(request: Request) {
  try {
    if (!(await isDeskStaff())) {
      return NextResponse.json({ error: "Accès réservé à la réception." }, { status: 403 });
    }

    const parsed = await parseBody(request, receptionMemberSchema);
    if (!parsed.success) return parsed.response;
    const { name, email, phone, password, planId } = parsed.data;

    const result = await createMember({
      name,
      email,
      phone,
      password: password || "Member1234!",
      planId,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return errorResponse(error, "POST /api/reception/members");
  }
}

// PATCH : Renouvellement d'abonnement + Encaissement guichet
export async function PATCH(request: Request) {
  try {
    if (!(await isDeskStaff())) {
      return NextResponse.json({ error: "Accès réservé à la réception." }, { status: 403 });
    }

    const parsed = await parseBody(request, receptionRenewSchema);
    if (!parsed.success) return parsed.response;

    return NextResponse.json(await renewMember(parsed.data));
  } catch (error) {
    return errorResponse(error, "PATCH /api/reception/members");
  }
}