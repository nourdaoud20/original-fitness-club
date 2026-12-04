import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import Logo from "@/components/Logo";
import ChangePasswordForm from "@/components/ChangePasswordForm";
export const metadata = { title: "Nouveau mot de passe" };

export const dynamic = "force-dynamic";

export default async function ChangePasswordPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const user = await prisma.user.findUnique({
    where: { id: Number(session.userId) },
    select: { name: true, role: true, mustChangePassword: true },
  });
  if (!user) redirect("/login");

  // Rien à changer → retour à son espace
  if (!user.mustChangePassword) {
    redirect(
      user.role === "ADMIN"
        ? "/admin"
        : user.role === "COACH"
        ? "/coach"
        : user.role === "RECEPTIONIST"
        ? "/reception"
        : "/dashboard"
    );
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#121212] px-4 text-white">
      <div className="w-full max-w-md space-y-6 rounded-2xl border border-neutral-800 bg-[#1A1A1A] p-8">
        <div className="flex flex-col items-center text-center">
          <Logo size="lg" />
          <h1 className="mt-4 text-lg font-bold text-[#D4AF37]">Choisissez votre nouveau mot de passe</h1>
          <p className="mt-2 text-sm text-neutral-400">
            Bonjour {user.name}, vous êtes connecté(e) avec un mot de passe temporaire. Pour votre
            sécurité, remplacez-le avant de continuer.
          </p>
        </div>

        <ChangePasswordForm />
      </div>
    </main>
  );
}