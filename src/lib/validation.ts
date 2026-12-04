import { z } from "zod";
import { NextResponse } from "next/server";

// =====================================================================
// Schémas Zod : validation de TOUTES les données envoyées aux routes API.
// Une donnée invalide est refusée (400) avec un message clair, avant
// d'arriver à Prisma.
// =====================================================================

// ---------- Briques réutilisables ----------
const id = (label: string) =>
  z.coerce.number({ message: `${label} invalide` }).int(`${label} invalide`).positive(`${label} invalide`);

const name = z.string().trim().min(2, "Nom : 2 caractères minimum").max(80, "Nom : 80 caractères maximum");
const email = z.string().trim().toLowerCase().email("Email invalide");
const password = z.string().min(6, "Mot de passe : 6 caractères minimum").max(100);

/** Texte facultatif : "" → null */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `${max} caractères maximum`)
    .nullish()
    .transform((v) => (v ? v : null));

/** Date ISO valide (ex : "2026-01-05T18:30:00+01:00") */
const isoDate = z
  .string()
  .refine((v) => !isNaN(new Date(v).getTime()), "Date / heure invalide");

const DAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];

// ---------- Authentification ----------
export const registerSchema = z.object({
  name,
  email,
  password: z.string().min(8, "Mot de passe : 8 caractères minimum"),
});

export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Mot de passe requis"),
});

// ---------- Adhérent ----------
export const reservationSchema = z.object({
  sessionId: id("Séance"),
});

export const bilanSchema = z.object({
  coachId: id("Coach"),
  // <input type="datetime-local"> : "2026-12-01T10:00"
  scheduledAt: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Veuillez choisir une date et une heure valides"),
  notes: optionalText(300),
});

// ---------- Admin : planning ----------
export const sessionSchema = z.object({
  title: z.string().trim().min(2, "Titre : 2 caractères minimum").max(60, "Titre : 60 caractères maximum"),
  dayOfWeek: z
    .string()
    .trim()
    .refine((v) => DAYS.includes(v.toLowerCase()), "Jour de la semaine invalide"),
  startTime: isoDate,
  endTime: isoDate,
  capacity: z.coerce
    .number({ message: "Capacité invalide" })
    .int("Capacité invalide")
    .min(1, "Capacité minimum : 1")
    .max(200, "Capacité maximum : 200"),
  coachId: id("Coach"),
});

export const sessionUpdateSchema = sessionSchema.extend({ id: id("Cours") });

// ---------- Admin : équipe ----------
export const staffSchema = z.object({
  name,
  email,
  phone: optionalText(30),
  password,
  role: z.enum(["COACH", "RECEPTIONIST"], { message: "Rôle invalide" }),
});

// ---------- Adhésions ----------
/** Inscription au guichet (réception) : formule choisie dans la liste */
export const receptionMemberSchema = z.object({
  name,
  email,
  phone: optionalText(30),
  password: z.union([password, z.literal("")]).optional(),
  // "" ou absent → aucune formule choisie (abonnement mensuel par défaut)
  planId: z.preprocess((v) => (v === "" || v === null ? undefined : v), id("Formule").optional()),
});

export const receptionRenewSchema = z.object({
  memberId: id("Adhérent"),
  planId: id("Formule"),
});

/** Inscription par l'admin : formule choisie dans le catalogue des tarifs (même source que la réception) */
export const adminMemberSchema = z.object({
  name,
  email,
  phone: optionalText(30),
  password,
  matricule: optionalText(30),
  planId: id("Formule"),
});

export const adminRenewSchema = z.object({
  memberId: id("Adhérent"),
  planId: id("Formule"),
});

// ---------- Outil commun ----------
/**
 * Lit le JSON de la requête et le valide avec un schéma Zod.
 * Usage :
 *   const parsed = await parseBody(request, reservationSchema);
 *   if (!parsed.success) return parsed.response;   // 400 + premier message d'erreur
 *   const { sessionId } = parsed.data;
 */
export async function parseBody<T extends z.ZodType>(
  request: Request,
  schema: T
): Promise<{ success: true; data: z.infer<T> } | { success: false; response: NextResponse }> {
  const body = await request.json().catch(() => null);
  const result = schema.safeParse(body);
  if (!result.success) {
    return {
      success: false,
      response: NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Données invalides" },
        { status: 400 }
      ),
    };
  }
  return { success: true, data: result.data };
}