// Affiché automatiquement par Next.js pendant le chargement d'une page (Server Components)
export default function Loading() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#0a0a0a] text-white">
      <div className="h-12 w-12 animate-spin rounded-full border-4 border-zinc-800 border-t-amber-400" />
      <p className="text-sm font-semibold tracking-wider text-zinc-400">
        ORIGINAL <span className="text-amber-400">FIT</span> · Chargement...
      </p>
    </main>
  );
}