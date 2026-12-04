import { prisma } from "@/lib/prisma";
import { planMetrics } from "@/lib/membership";

/**
 * Calcule, pour chaque adhérent ACTIF, les 11 features attendues par le modèle ML
 * (mêmes noms et même sens que dans ml/data/adherents_features.csv).
 * Ces données sont envoyées à l'API Flask, qui renvoie le risque de départ.
 *
 * Le modèle a été entraîné à la FIN des périodes ; ici on observe la période EN COURS
 * jusqu'à aujourd'hui, pour prévenir AVANT la fin de l'abonnement.
 */

export type Formule = "Mensuel" | "Trimestriel" | "Semestriel" | "Annuel";

export type FeaturesAdherent = {
  seances_par_semaine: number;
  jours_sans_presence_fin: number;
  taux_file_attente: number;
  nb_blocages_fair_play: number;
  taux_presence: number;
  nb_renouvellements: number;
  a_fait_bilan: number;
  fin_ramadan_ou_ete: number;
  nb_presences: number;
  montant_total_paye: number;
  formule: Formule;
};

export type AdherentPourML = {
  matricule: string;
  nom: string;
  formule: Formule;
  fin_abonnement: string; // AAAA-MM-JJ (heure de Tunis)
  features: FeaturesAdherent;
};

const JOUR = 24 * 60 * 60 * 1000;

// Ramadan (dates approximatives : elles dépendent de l'observation de la lune)
const RAMADAN = [
  ["2026-02-18", "2026-03-19"],
  ["2027-02-08", "2027-03-09"],
  ["2028-01-28", "2028-02-26"],
];

/** Date AAAA-MM-JJ en heure de Tunis. */
function jourTunis(date: Date): string {
  return date.toLocaleDateString("en-CA", { timeZone: "Africa/Tunis" });
}

/** L'abonnement se termine-t-il pendant le Ramadan ou en juillet-août ? */
function finEnPeriodeCreuse(fin: Date): number {
  const jour = jourTunis(fin);
  const mois = Number(jour.slice(5, 7));
  if (mois === 7 || mois === 8) return 1;
  return RAMADAN.some(([debut, finR]) => jour >= debut && jour <= finR) ? 1 : 0;
}

/** Nom de formule du modèle à partir du libellé payé (ex. "Trimestriel", "Abonnement 3 mois"). */
function formuleDuModele(mois: number): Formule {
  if (mois >= 12) return "Annuel";
  if (mois >= 6) return "Semestriel";
  if (mois >= 3) return "Trimestriel";
  return "Mensuel"; // 1 mois, ou séance / journée (le plus proche)
}

const arrondi = (x: number, decimales: number) => Number(x.toFixed(decimales));

export async function getFeaturesAdherentsActifs(now = new Date()): Promise<AdherentPourML[]> {
  const adherents = await prisma.user.findMany({
    where: { role: "MEMBER", subscriptionEnd: { gte: now } },
    select: {
      name: true,
      matricule: true,
      createdAt: true,
      subscriptionEnd: true,
      fairPlayBlockedUntil: true,
      transactions: { orderBy: { date: "asc" }, select: { amount: true, date: true, label: true, validUntil: true } },
      reservations: { where: { sessionDate: { not: null } }, select: { status: true, sessionDate: true } },
      bilanAsMember: { where: { status: { not: "CANCELLED" } }, select: { id: true } },
    },
  });

  return adherents.map((a) => {
    const fin = a.subscriptionEnd!;
    const derniere = a.transactions.at(-1);

    // --- Période en cours : du début de la formule payée jusqu'à aujourd'hui ---
    const duree = planMetrics({ name: derniere?.label ?? "", price: "0" });
    const finPayee = derniere?.validUntil ?? fin;
    let debut = new Date(finPayee);
    debut.setMonth(debut.getMonth() - duree.months);
    debut = new Date(debut.getTime() - duree.days * JOUR);
    if (!derniere?.label) debut = derniere?.date ?? a.createdAt; // ancien paiement sans libellé
    if (debut > now) debut = now;

    // --- Réservations de la période ---
    const dansPeriode = a.reservations.filter((r) => r.sessionDate! >= debut);
    const passees = dansPeriode.filter((r) => r.sessionDate! <= now);
    const presences = passees.filter((r) => r.status === "PRESENT");
    const nbPresences = presences.length;
    const nbReservations = nbPresences + passees.filter((r) => r.status === "ABSENT").length;
    // Fois où le cours était complet : en liste d'attente (encore, ou jamais promu)
    const nbFileAttente = dansPeriode.filter((r) => r.status === "WAITLIST" || r.status === "EXPIRED").length;

    const semaines = Math.max(1, (now.getTime() - debut.getTime()) / (7 * JOUR));
    const dernierePresence = presences.reduce<Date | null>(
      (max, r) => (!max || r.sessionDate! > max ? r.sessionDate! : max), null);
    const joursSansVenir = Math.floor((now.getTime() - (dernierePresence ?? debut).getTime()) / JOUR);

    const formule = formuleDuModele(duree.months);

    return {
      matricule: a.matricule ?? "—",
      nom: a.name,
      formule,
      fin_abonnement: jourTunis(fin),
      features: {
        seances_par_semaine: arrondi(nbPresences / semaines, 2),
        jours_sans_presence_fin: Math.max(0, joursSansVenir),
        taux_file_attente: nbReservations ? arrondi(nbFileAttente / nbReservations, 3) : 0,
        // L'appli garde seulement le blocage en cours : 1 si bloqué pendant la période
        nb_blocages_fair_play: a.fairPlayBlockedUntil && a.fairPlayBlockedUntil >= debut ? 1 : 0,
        taux_presence: nbReservations ? arrondi(nbPresences / nbReservations, 3) : 0,
        nb_renouvellements: Math.max(0, a.transactions.length - 1),
        a_fait_bilan: a.bilanAsMember.length > 0 ? 1 : 0,
        fin_ramadan_ou_ete: finEnPeriodeCreuse(fin),
        nb_presences: nbPresences,
        montant_total_paye: a.transactions.reduce((s, t) => s + t.amount, 0),
        formule,
      },
    };
  });
}