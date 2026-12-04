import ExcelJS from "exceljs";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

const STATUS_FR: Record<string, string> = {
  CONFIRMED: "Confirmé (à venir)",
  WAITLIST: "File d'attente",
  PRESENT: "Présent",
  ABSENT: "Absent",
  CANCELLED: "Séance annulée",
  EXPIRED: "Non promu (file d'attente)",
};

const SHEET_NAMES: Record<string, string> = {
  attendance: "Registre des présences",
  members: "Adhérents",
  transactions: "Encaissements",
};

// Formats d'affichage Excel
const FMT_DATETIME = "dd/mm/yyyy hh:mm";
const FMT_DATE = "dd/mm/yyyy";
const FMT_DT = '#,##0.000 "DT"';

/**
 * Excel n'a pas de fuseau horaire : il affiche l'heure telle qu'elle est écrite (en UTC).
 * On décale donc de +1h pour que la cellule affiche l'heure de Tunis
 * (la Tunisie est en UTC+1 toute l'année, sans heure d'été).
 */
function tunis(date: Date | null | undefined): Date | null {
  return date ? new Date(date.getTime() + 60 * 60 * 1000) : null;
}

/** Ligne d'en-tête : gras, fond ambre, figée en haut, avec filtres. */
function styleHeader(sheet: ExcelJS.Worksheet) {
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: "FF000000" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFBBF24" } };
  header.alignment = { vertical: "middle" };
  header.height = 22;
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.columnCount } };
}

// GET /api/admin/export?type=attendance | members | transactions
// → vrai fichier Excel (.xlsx) : colonnes larges, en-tête en gras, vraies dates et vrais nombres
export async function GET(req: Request) {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    return new Response("Accès refusé", { status: 403 });
  }

  const type = new URL(req.url).searchParams.get("type") ?? "";
  if (!SHEET_NAMES[type]) {
    return new Response("Type d'export invalide", { status: 400 });
  }

  const now = new Date();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Original Fitness Club";
  workbook.created = now;
  const sheet = workbook.addWorksheet(SHEET_NAMES[type]);

  if (type === "attendance") {
    // Registre d'émargement : toutes les séances passées
    sheet.columns = [
      { header: "Date séance", key: "date", width: 18, style: { numFmt: FMT_DATETIME } },
      { header: "Cours", key: "course", width: 22 },
      { header: "Coach", key: "coach", width: 20 },
      { header: "Matricule", key: "matricule", width: 15 },
      { header: "Adhérent", key: "member", width: 24 },
      { header: "Statut", key: "status", width: 26 },
    ];
    const rows = await prisma.reservation.findMany({
      where: { sessionDate: { not: null, lte: now } },
      include: {
        user: { select: { name: true, matricule: true } },
        session: { select: { title: true, coach: { select: { name: true } } } },
      },
      orderBy: { sessionDate: "desc" },
    });
    for (const r of rows) {
      const row = sheet.addRow({
        date: tunis(r.sessionDate),
        course: r.session.title,
        coach: r.session.coach.name,
        matricule: r.user.matricule ?? "",
        member: r.user.name,
        status: STATUS_FR[r.status] ?? r.status,
      });
      // Couleur du statut : vert = présent, rouge = absent
      const statusCell = row.getCell("status");
      if (r.status === "PRESENT") statusCell.font = { color: { argb: "FF15803D" }, bold: true };
      if (r.status === "ABSENT") statusCell.font = { color: { argb: "FFB91C1C" }, bold: true };
    }
  } else if (type === "members") {
    sheet.columns = [
      { header: "Matricule", key: "matricule", width: 15 },
      { header: "Nom", key: "name", width: 24 },
      { header: "Email", key: "email", width: 30 },
      { header: "Téléphone", key: "phone", width: 15 },
      { header: "Fin d'adhésion", key: "end", width: 16, style: { numFmt: FMT_DATE } },
      { header: "Statut", key: "status", width: 10 },
      { header: "Présences", key: "present", width: 11 },
      { header: "Absences", key: "absent", width: 11 },
      { header: "Suspendu jusqu'au", key: "blocked", width: 19, style: { numFmt: FMT_DATETIME } },
    ];
    const rows = await prisma.user.findMany({
      where: { role: "MEMBER" },
      include: { reservations: { select: { status: true } } },
      orderBy: { matricule: "asc" },
    });
    for (const m of rows) {
      const active = !!m.subscriptionEnd && m.subscriptionEnd >= now;
      const row = sheet.addRow({
        matricule: m.matricule ?? "",
        name: m.name,
        email: m.email,
        phone: m.phone ?? "",
        end: tunis(m.subscriptionEnd),
        status: active ? "Actif" : "Expiré",
        present: m.reservations.filter((r) => r.status === "PRESENT").length,
        absent: m.reservations.filter((r) => r.status === "ABSENT").length,
        blocked: m.fairPlayBlockedUntil && m.fairPlayBlockedUntil > now ? tunis(m.fairPlayBlockedUntil) : null,
      });
      row.getCell("status").font = { color: { argb: active ? "FF15803D" : "FFB91C1C" }, bold: true };
    }
  } else {
    // type === "transactions"
    sheet.columns = [
      { header: "N° reçu", key: "receipt", width: 16 },
      { header: "Date", key: "date", width: 18, style: { numFmt: FMT_DATETIME } },
      { header: "Matricule", key: "matricule", width: 15 },
      { header: "Adhérent", key: "member", width: 24 },
      { header: "Formule", key: "label", width: 22 },
      { header: "Valable jusqu'au", key: "validUntil", width: 17, style: { numFmt: FMT_DATE } },
      { header: "Montant", key: "amount", width: 15, style: { numFmt: FMT_DT } },
    ];
    const rows = await prisma.membershipTransaction.findMany({
      include: { user: { select: { name: true, matricule: true } } },
      orderBy: { date: "desc" },
    });
    for (const t of rows) {
      const year = t.date.toLocaleDateString("en-CA", { timeZone: "Africa/Tunis" }).slice(0, 4);
      sheet.addRow({
        receipt: `REC-${year}-${String(t.id).padStart(5, "0")}`,
        date: tunis(t.date),
        matricule: t.user.matricule ?? "",
        member: t.user.name,
        label: t.label ?? "Adhésion / renouvellement",
        validUntil: tunis(t.validUntil),
        amount: t.amount, // vrai nombre → Excel peut faire des sommes
      });
    }
    // Ligne TOTAL calculée par Excel lui-même (formule SOMME)
    if (rows.length > 0) {
      const last = rows.length + 1;
      const total = sheet.addRow({
        label: "TOTAL",
        amount: { formula: `SUM(G2:G${last})`, result: rows.reduce((s, t) => s + t.amount, 0) },
      });
      total.font = { bold: true };
      total.getCell("amount").numFmt = FMT_DT;
    }
  }

  styleHeader(sheet);

  const buffer = await workbook.xlsx.writeBuffer();
  const day = now.toLocaleDateString("en-CA", { timeZone: "Africa/Tunis" });
  return new Response(buffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="ofc-${type}-${day}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}