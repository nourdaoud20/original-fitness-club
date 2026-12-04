import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import PrintButton from "@/components/PrintButton";

export const metadata = { title: "Reçu de paiement" };
export const dynamic = "force-dynamic";

function formatDate(date: Date): string {
  return date.toLocaleDateString("fr-FR", { timeZone: "Africa/Tunis" });
}

function formatDateTime(date: Date): string {
  return date.toLocaleString("fr-FR", { timeZone: "Africa/Tunis", dateStyle: "long", timeStyle: "short" });
}

// Reçu de paiement imprimable (le navigateur permet aussi "Enregistrer en PDF")
// - Admin / Réception : tous les reçus
// - Adhérent : uniquement ses propres reçus
export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) redirect("/login");

  const { id } = await params;
  const transaction = await prisma.membershipTransaction.findUnique({
    where: { id: Number(id) || 0 },
    include: { user: { select: { id: true, name: true, email: true, phone: true, matricule: true } } },
  });

  const canSee =
    transaction &&
    (session.role === "ADMIN" ||
      session.role === "RECEPTIONIST" ||
      (session.role === "MEMBER" && transaction.user.id === Number(session.userId)));
  if (!transaction || !canSee) notFound();

  const year = transaction.date.toLocaleDateString("fr-FR", { timeZone: "Africa/Tunis", year: "numeric" });
  const receiptNumber = `REC-${year}-${String(transaction.id).padStart(5, "0")}`;
  const amount = transaction.amount.toFixed(3).replace(".", ","); // 3 décimales (millimes)

  return (
    <main className="min-h-screen bg-zinc-200 px-4 py-10 print:bg-white print:p-0">
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="flex justify-end print:hidden">
          <PrintButton />
        </div>

        {/* Le reçu (fond blanc : prêt à imprimer) */}
        <article className="rounded-xl bg-white p-10 text-zinc-900 shadow-xl print:rounded-none print:shadow-none">
          <header className="flex items-start justify-between border-b-2 border-zinc-900 pb-6">
            <div>
              <p className="text-2xl font-black tracking-wider">
                ORIGINAL <span className="text-amber-500">FIT</span>
              </p>
              <p className="text-xs text-zinc-500">Original Fitness Club</p>
              <p className="mt-2 text-xs text-zinc-600">
                24 Avenue de la Paix, Dar-Chaabane El Fehri, Nabeul 8011
                <br />
                Tél : 20 328 516
              </p>
            </div>
            <div className="text-right">
              <p className="text-lg font-black uppercase">Reçu de paiement</p>
              <p className="mt-1 font-mono text-sm font-bold">{receiptNumber}</p>
              <p className="text-xs text-zinc-500">{formatDateTime(transaction.date)}</p>
            </div>
          </header>

          <section className="mt-6 grid grid-cols-2 gap-6 text-sm">
            <div>
              <p className="text-xs font-bold uppercase text-zinc-500">Adhérent</p>
              <p className="mt-1 font-bold">{transaction.user.name}</p>
              <p className="font-mono text-xs">{transaction.user.matricule ?? "—"}</p>
              <p className="text-xs text-zinc-600">{transaction.user.email}</p>
              {transaction.user.phone && <p className="text-xs text-zinc-600">{transaction.user.phone}</p>}
            </div>
            <div className="text-right">
              <p className="text-xs font-bold uppercase text-zinc-500">Validité de l&apos;adhésion</p>
              <p className="mt-1 font-bold">
                {transaction.validUntil ? `Jusqu'au ${formatDate(transaction.validUntil)}` : "—"}
              </p>
            </div>
          </section>

          <table className="mt-8 w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-300 text-left text-xs uppercase text-zinc-500">
                <th className="py-2">Désignation</th>
                <th className="py-2 text-right">Montant</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-zinc-200">
                <td className="py-3">{transaction.label ?? "Adhésion / renouvellement"}</td>
                <td className="py-3 text-right font-semibold">{amount} DT</td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td className="pt-4 text-right font-bold uppercase">Total payé</td>
                <td className="pt-4 text-right text-lg font-black">{amount} DT</td>
              </tr>
            </tfoot>
          </table>

          <footer className="mt-10 border-t border-zinc-200 pt-4 text-center text-xs text-zinc-500">
            Merci pour votre confiance · Fit Yourself and Love Your Body 💪
          </footer>
        </article>
      </div>
    </main>
  );
}