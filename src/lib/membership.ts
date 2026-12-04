// =====================================================================
// Adhésions : UNE seule logique, utilisée par la Réception ET par l'Admin
// (création d'adhérent, renouvellement, encaissement).
// Avant, chaque route avait sa propre version (durées et dates différentes).
// =====================================================================
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { nextMatricule } from "@/lib/matricule";

/** Erreur "métier" : message lisible + code HTTP, renvoyée telle quelle au client. */
export class MembershipError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export interface Duration {
  months: number; // mois calendaires (Mensuel = 1, Trimestriel = 3…)
  days: number; // jours (formule "séance" / "journée")
}

/**
 * Durée + prix d'une formule tarifaire à partir de son nom et de son prix (ex : "Trimestriel", "220 DT").
 * Mots entiers uniquement : l'ancienne version prenait "an" dans n'importe quel mot
 * (ex : "Standard" → annuel) et "3" dans "Pack 30 jours".
 */
export function planMetrics(plan: { name: string; price: string }): Duration & { amount: number } {
  const amount = parseFloat(plan.price.replace(/[^0-9.,]/g, "").replace(",", ".")) || 0;
  const name = plan.name.toLowerCase();

  if (/\b(annuel|annuelle|1 an|12 mois)\b/.test(name)) return { months: 12, days: 0, amount };
  if (/\b(semestriel|semestrielle|6 mois)\b/.test(name)) return { months: 6, days: 0, amount };
  if (/\b(trimestriel|trimestrielle|3 mois)\b/.test(name)) return { months: 3, days: 0, amount };
  if (/(séance|seance|journée|journee|jour)/.test(name)) return { months: 0, days: 1, amount };
  return { months: 1, days: 0, amount }; // par défaut : mensuel
}

/** Ajoute une durée à une date (mois calendaires puis jours). */
function addDuration(base: Date, { months, days }: Duration): Date {
  const d = new Date(base);
  if (months) d.setMonth(d.getMonth() + months);
  if (days) d.setTime(d.getTime() + days * 24 * 60 * 60 * 1000);
  return d;
}

function formatDate(date: Date): string {
  return date.toLocaleDateString("fr-FR", { timeZone: "Africa/Tunis" });
}

/** Durée + montant : depuis une formule (réception) ou depuis "x mois / y DT" (admin). */
async function resolveDuration(input: {
  planId?: number;
  months?: number;
  amountPaid?: number;
}): Promise<Duration & { amount: number; label: string }> {
  if (input.planId) {
    const plan = await prisma.pricingPlan.findUnique({ where: { id: input.planId } });
    if (!plan) throw new MembershipError("Formule tarifaire introuvable.", 404);
    return { ...planMetrics(plan), label: plan.name };
  }
  const months = input.months && input.months > 0 ? input.months : 1;
  return {
    months,
    days: 0,
    amount: input.amountPaid && input.amountPaid > 0 ? input.amountPaid : 0,
    label: `Abonnement ${months} mois`,
  };
}

/** Inscription d'un nouvel adhérent + encaissement initial. */
export async function createMember(input: {
  name: string;
  email: string;
  phone?: string | null;
  password: string;
  matricule?: string | null; // vide → généré automatiquement
  planId?: number;
  months?: number;
  amountPaid?: number;
}) {
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  if (!name || !email) throw new MembershipError("Nom et email obligatoires.");
  if (!input.password || input.password.length < 6) {
    throw new MembershipError("Mot de passe : 6 caractères minimum.");
  }

  const matricule = input.matricule?.trim().toUpperCase() || (await nextMatricule());

  const existing = await prisma.user.findFirst({
    where: { OR: [{ email }, { matricule }] },
  });
  if (existing) {
    throw new MembershipError(
      existing.email === email
        ? "Un compte existe déjà avec cet email."
        : `Le matricule ${matricule} est déjà attribué.`,
      409
    );
  }

  const duration = await resolveDuration(input);
  const subscriptionEnd = addDuration(new Date(), duration);

  const member = await prisma.user.create({
    data: {
      name,
      email,
      phone: input.phone?.trim() || null,
      password: await bcrypt.hash(input.password, 10),
      role: "MEMBER",
      matricule,
      subscriptionEnd,
    },
    select: { id: true, name: true, email: true, phone: true, matricule: true, subscriptionEnd: true },
  });

  // Transaction tracée uniquement s'il y a eu un paiement → elle sert de reçu
  const transaction =
    duration.amount > 0
      ? await prisma.membershipTransaction.create({
          data: {
            userId: member.id,
            amount: duration.amount,
            label: duration.label,
            validUntil: subscriptionEnd,
          },
        })
      : null;

  return {
    member,
    receiptId: transaction?.id ?? null,
    message: `Adhérent créé (${matricule}) · Abonnement actif jusqu'au ${formatDate(subscriptionEnd)}.`,
  };
}

/** Renouvellement : prolonge à partir de l'échéance actuelle si elle n'est pas dépassée. */
export async function renewMember(input: {
  memberId: number;
  planId?: number;
  months?: number;
  amountPaid?: number;
}) {
  const member = await prisma.user.findUnique({ where: { id: input.memberId } });
  if (!member || member.role !== "MEMBER") {
    throw new MembershipError("Adhérent introuvable.", 404);
  }

  const duration = await resolveDuration(input);
  const now = new Date();
  const base = member.subscriptionEnd && member.subscriptionEnd > now ? member.subscriptionEnd : now;
  const newEnd = addDuration(base, duration);

  await prisma.user.update({
    where: { id: member.id },
    data: {
      subscriptionEnd: newEnd,
      fairPlayBlockedUntil: null,
      absencesCount: 0,
    },
  });

  const transaction =
    duration.amount > 0
      ? await prisma.membershipTransaction.create({
          data: {
            userId: member.id,
            amount: duration.amount,
            date: now,
            label: duration.label,
            validUntil: newEnd,
          },
        })
      : null;

  return {
    receiptId: transaction?.id ?? null,
    message: `Renouvellement encaissé (${duration.amount} DT) pour ${member.name} · Valide jusqu'au ${formatDate(
      newEnd
    )}.`,
  };
}