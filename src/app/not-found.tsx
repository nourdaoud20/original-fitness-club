import Link from "next/link";

export const metadata = { title: "Page introuvable" };

// Affiché automatiquement par Next.js pour toute adresse qui n'existe pas (404)
export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#0a0a0a] px-6 text-center text-white">
      <p className="text-7xl font-black text-amber-400">404</p>
      <h1 className="mt-3 text-2xl font-black">Page introuvable</h1>
      <p className="mt-2 max-w-md text-sm text-zinc-400">
        Cette page n&apos;existe pas ou a été déplacée.
      </p>
      <Link
        href="/"
        className="mt-6 rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-bold text-black hover:bg-amber-300"
      >
        Retour à l&apos;accueil
      </Link>
    </main>
  );
}