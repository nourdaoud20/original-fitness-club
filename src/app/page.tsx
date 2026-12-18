import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import Logo from "@/components/Logo";
import { getRealTimeSessionStatus } from "@/lib/schedule";
import AutoRefresh from "@/components/AutoRefresh";
import { groupByDay } from "@/lib/planning";
import PlanningVitrine, { type JourVitrine } from "@/components/PlanningVitrine";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const session = await getSession();
  const now = new Date();

  const [activities, pricingPlans, rawSessions, coachesCount, openingHours] =
    await Promise.all([
      prisma.activity.findMany({ orderBy: { id: "asc" } }),
      prisma.pricingPlan.findMany({ orderBy: { id: "asc" } }),
      prisma.session.findMany({
        orderBy: { startTime: "asc" },
        include: { coach: { select: { name: true } } },
      }),
      prisma.user.count({ where: { role: "COACH" } }),
      prisma.openingHour.findMany({ orderBy: { order: "asc" } }),
    ]);

  // Vitrine publique : planning hebdomadaire habituel du club.
  // Les annulations ponctuelles et les jauges sont des infos internes (espace adhérent),
  // donc on ne passe ni le statut ni la semaine annulée : aucun cours n'apparaît "annulé" ici.
  const sessionsWithSchedule = rawSessions.map((s) => ({
    ...s,
    sched: getRealTimeSessionStatus(s.dayOfWeek, s.startTime, s.endTime, now),
  }));

  // Planning groupé par jour, en données simples pour le composant (téléphone / ordinateur)
  const jours: JourVitrine[] = groupByDay(sessionsWithSchedule).map((g) => ({
    day: g.day,
    label: g.label,
    items: g.items.map((s) => ({
      id: s.id,
      title: s.title,
      coachName: s.coach.name,
      capacity: s.capacity,
      timeRange: s.sched.timeRange,
      isOngoing: s.sched.isOngoing,
    })),
  }));
  // Jour actuel à Tunis ("Lundi"…) : sélectionné par défaut sur téléphone
  const jourTunis = now.toLocaleDateString("fr-FR", { weekday: "long", timeZone: "Africa/Tunis" });
  const jourActuel = jourTunis.charAt(0).toUpperCase() + jourTunis.slice(1);

  const dashboardHref =
    session?.role === "ADMIN"
      ? "/admin"
      : session?.role === "COACH"
      ? "/coach"
      : session?.role === "RECEPTIONIST"
      ? "/reception"
      : "/dashboard";

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white selection:bg-amber-400 selection:text-black">
      {/* Le badge "EN COURS" du planning suit l'heure réelle */}
      <AutoRefresh intervalMs={60_000} />

      {/* ================================================================= */}
      {/* NAVBAR STICKY MODERNE                                             */}
      {/* ================================================================= */}
      <header className="sticky top-0 z-50 border-b border-zinc-800/80 bg-[#0a0a0a]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:gap-4 sm:px-6 sm:py-4">
          <div className="shrink-0">
            <Logo size="md" />
          </div>

          <nav className="hidden md:flex items-center gap-7 text-sm font-semibold text-zinc-300">
            <a href="#disciplines" className="hover:text-amber-400 transition">
              Disciplines
            </a>
            <a href="#planning" className="hover:text-amber-400 transition">
              Planning
            </a>
            <a href="#tarifs" className="hover:text-amber-400 transition">
              Tarifs
            </a>
            <a href="#contact" className="hover:text-amber-400 transition">
              Contact
            </a>
          </nav>

          <div className="flex items-center gap-3">
            <a
              href="tel:+21620328516"
              className="hidden sm:inline-flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3.5 py-2 text-xs font-bold text-zinc-200 hover:border-amber-400 hover:text-amber-400 transition"
            >
              <span>📞 20 328 516</span>
            </a>

            {session ? (
              <Link
                href={dashboardHref}
                className="whitespace-nowrap rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-extrabold text-black shadow-lg sm:px-5 shadow-amber-400/20 hover:bg-amber-300 transition"
              >
                Mon Espace →
              </Link>
            ) : (
              <Link
                href="/login"
                className="whitespace-nowrap rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-extrabold text-black shadow-lg sm:px-5 shadow-amber-400/20 hover:bg-amber-300 transition"
              >
                Se connecter
              </Link>
            )}
          </div>
        </div>

        {/* Menu téléphone : les liens de la navbar sont cachés sous 768px, on les met ici */}
        <nav className="flex justify-around border-t border-zinc-800/60 px-2 py-2 text-xs font-semibold text-zinc-300 md:hidden">
          <a href="#disciplines" className="rounded-lg px-2 py-1.5 hover:text-amber-400">
            Disciplines
          </a>
          <a href="#planning" className="rounded-lg px-2 py-1.5 hover:text-amber-400">
            Planning
          </a>
          <a href="#tarifs" className="rounded-lg px-2 py-1.5 hover:text-amber-400">
            Tarifs
          </a>
          <a href="tel:+21620328516" className="rounded-lg px-2 py-1.5 text-amber-400">
            📞 Appeler
          </a>
        </nav>
      </header>

      <main className="mx-auto max-w-6xl space-y-16 px-4 py-8 sm:space-y-24 sm:px-6 sm:py-14">
        {/* ================================================================= */}
        {/* HERO SECTION HAUTE ÉNERGIE (NOIR / BLANC / JAUNE OR)              */}
        {/* ================================================================= */}
        <section className="relative overflow-hidden rounded-2xl border border-zinc-800/90 bg-gradient-to-br from-zinc-900/90 via-[#0d0d0d] to-black p-5 shadow-2xl sm:rounded-3xl sm:p-12">
          <div className="pointer-events-none absolute -top-24 -right-24 h-80 w-80 rounded-full bg-amber-400/15 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 -left-24 h-72 w-72 rounded-full bg-amber-400/10 blur-3xl" />

          <div className="relative grid gap-8 lg:grid-cols-12 lg:items-center lg:gap-10">
            <div className="space-y-5 lg:col-span-7 sm:space-y-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-amber-400/40 bg-amber-400/10 px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-amber-400 sm:px-4 sm:text-xs">
                <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
                Club Mixte · Dar-Chaabane El Fehri, Nabeul
              </div>

              <h1 className="text-[2rem] font-black uppercase leading-[1.05] tracking-tight sm:text-6xl sm:leading-[1.08]">
                Fit Yourself and{" "}
                <span className="text-amber-400">Love Your Body.</span>
              </h1>

              <p className="max-w-xl text-sm leading-relaxed text-zinc-300 sm:text-base">
                Plateau musculation &amp; cardio haute performance et cours collectifs à jauge
                limitée encadrés par{" "}
                <span className="font-bold text-white">{coachesCount} coachs certifiés</span>.
                Réservez vos séances et accédez à la salle avec votre Pass QR personnel.
              </p>

              {/* Boutons d'action principaux */}
              <div className="grid grid-cols-2 gap-3 pt-1 sm:flex sm:flex-wrap sm:items-center sm:gap-4 sm:pt-2">
                <Link
                  href={session ? dashboardHref : "/login"}
                  className="rounded-xl bg-amber-400 px-4 py-3 text-center text-xs font-extrabold uppercase tracking-wide text-black shadow-lg shadow-amber-400/20 transition hover:bg-amber-300 sm:px-7 sm:py-3.5 sm:text-sm"
                >
                  {session ? "Ouvrir mon espace" : "Se connecter"}
                </Link>
                <a
                  href="#planning"
                  className="rounded-xl border border-zinc-700 bg-zinc-900/80 px-4 py-3 text-center text-xs font-bold text-white transition hover:border-amber-400 hover:text-amber-400 sm:px-6 sm:py-3.5 sm:text-sm"
                >
                  Voir le planning ({sessionsWithSchedule.length})
                </a>
              </div>

              {/* Bandeau Stats Club */}
              <div className="grid max-w-lg grid-cols-3 gap-3 border-t border-zinc-800/80 pt-5 sm:gap-4 sm:pt-6">
                <div>
                  <p className="text-2xl font-black text-amber-400">{coachesCount}</p>
                  <p className="text-[11px] leading-tight text-zinc-400 sm:text-xs">Coachs certifiés</p>
                </div>
                <div>
                  <p className="text-2xl font-black text-white">{sessionsWithSchedule.length}</p>
                  <p className="text-[11px] leading-tight text-zinc-400 sm:text-xs">Cours / semaine</p>
                </div>
                <div>
                  <p className="whitespace-nowrap text-xl font-black text-amber-400 sm:text-2xl">6h–00h</p>
                  <p className="text-[11px] leading-tight text-zinc-400 sm:text-xs">Lun – Ven</p>
                </div>
              </div>
            </div>

            {/* Carte Horaires & Adresse */}
            <div className="grid gap-3 sm:gap-4 lg:col-span-5">
              {/* Horaires dynamiques */}
              <div className="rounded-2xl border border-zinc-800 bg-zinc-950/90 p-5 sm:p-6">
                <p className="text-xs font-extrabold uppercase tracking-wider text-amber-400">
                  Horaires d&apos;Ouverture
                </p>
                {openingHours.length === 0 ? (
                  <ul className="mt-4 space-y-2 text-sm text-zinc-300">
                    <li className="flex justify-between">
                      <span>Lundi – Vendredi</span>
                      <span className="font-bold text-white">06h00 – 00h00</span>
                    </li>
                    <li className="flex justify-between">
                      <span>Samedi</span>
                      <span className="font-bold text-white">08h00 – 19h00</span>
                    </li>
                    <li className="flex justify-between">
                      <span>Dimanche</span>
                      <span className="font-bold text-white">08h00 – 14h00</span>
                    </li>
                  </ul>
                ) : (
                  <ul className="mt-4 space-y-2 text-sm text-zinc-300">
                    {openingHours.map((item) => (
                      <li key={item.id} className="flex justify-between gap-2">
                        <span>{item.days}</span>
                        <span className="font-bold text-white">{item.hours}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Adresse & Téléphone */}
              <div className="rounded-2xl border border-zinc-800 bg-zinc-950/90 p-5 sm:p-6">
                <p className="text-xs font-extrabold uppercase tracking-wider text-amber-400">
                  Adresse &amp; Accueil
                </p>
                <p className="mt-2 text-sm font-semibold text-white">
                  24 Avenue de la Paix, Dar-Chaabane El Fehri, Nabeul 8011
                </p>
                <a
                  href="tel:+21620328516"
                  className="mt-2 inline-block text-sm font-extrabold text-amber-400 hover:underline"
                >
                  📞 +216 20 328 516
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* ================================================================= */}
        {/* NOS DISCIPLINES (TABLE ACTIVITY)                                  */}
        {/* ================================================================= */}
        <section id="disciplines" className="scroll-mt-32 space-y-6">
          <div>
            <span className="text-xs font-extrabold uppercase tracking-widest text-amber-400">
              Entraînement &amp; Performance
            </span>
            <h2 className="mt-1 text-2xl sm:text-3xl font-black text-white">Nos Disciplines</h2>
          </div>

          {activities.length === 0 ? (
            <p className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6 text-sm text-zinc-400">
              Aucune discipline enregistrée pour le moment.
            </p>
          ) : (
            // Téléphone : cartes qui défilent à l'horizontale (on voit le début de la suivante)
            <div className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-4">
              {activities.map((act) => (
                <div
                  key={act.id}
                  className="w-[78%] shrink-0 snap-start rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 transition hover:border-amber-400/50 sm:w-auto sm:p-6"
                >
                  <div className="mb-3 h-1.5 w-10 rounded-full bg-amber-400" />
                  <h3 className="text-base font-extrabold uppercase tracking-wide text-white">
                    {act.title}
                  </h3>
                  <p className="mt-2 text-sm text-zinc-400 leading-relaxed">{act.description}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* ================================================================= */}
        {/* PLANNING HEBDOMADAIRE EN TEMPS RÉEL                               */}
        {/* ================================================================= */}
        <section id="planning" className="scroll-mt-32 space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <span className="text-xs font-extrabold uppercase tracking-widest text-amber-400">
                Cours Collectifs
              </span>
              <h2 className="mt-1 text-2xl sm:text-3xl font-black text-white">
                Planning Hebdomadaire
              </h2>
            </div>
            <Link
              href={session ? dashboardHref : "/login"}
              className="hidden rounded-xl border border-amber-400/50 bg-amber-400/10 px-4 py-2 text-xs font-bold text-amber-400 transition hover:bg-amber-400 hover:text-black sm:inline-block"
            >
              Réserver une séance →
            </Link>
          </div>

          {sessionsWithSchedule.length === 0 ? (
            <p className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6 text-sm text-zinc-400">
              Aucune séance programmée pour le moment.
            </p>
          ) : (
            <PlanningVitrine jours={jours} jourActuel={jourActuel} />
          )}
        </section>

        {/* ================================================================= */}
        {/* TARIFS & ABONNEMENTS                                              */}
        {/* ================================================================= */}
        <section id="tarifs" className="scroll-mt-32 space-y-6">
          <div>
            <span className="text-xs font-extrabold uppercase tracking-widest text-amber-400">
              Formules &amp; Adhésions
            </span>
            <h2 className="mt-1 text-2xl sm:text-3xl font-black text-white">
              Tarifs &amp; Abonnements
            </h2>
          </div>

          {pricingPlans.length === 0 ? (
            <p className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6 text-sm text-zinc-400">
              Aucune formule tarifaire enregistrée pour le moment.
            </p>
          ) : (
            // Téléphone : formules qui défilent à l'horizontale, comme sur une appli
            <div className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 pb-3 pt-3 md:mx-0 md:grid md:grid-cols-3 md:gap-6 md:overflow-visible md:px-0 md:pb-0 md:pt-0">
              {pricingPlans.map((t) => (
                <div
                  key={t.id}
                  className={`relative flex w-[82%] shrink-0 snap-center flex-col justify-between rounded-2xl border p-6 md:w-auto md:p-7 ${
                    t.popular
                      ? "border-amber-400 bg-gradient-to-b from-amber-400/15 to-zinc-950 shadow-xl shadow-amber-400/10"
                      : "border-zinc-800 bg-zinc-900/60"
                  }`}
                >
                  {t.popular && (
                    <span className="absolute -top-3 right-5 rounded-full bg-amber-400 px-3 py-0.5 text-[11px] font-black uppercase tracking-wider text-black">
                      Populaire
                    </span>
                  )}

                  <div>
                    <p className="text-sm font-extrabold uppercase tracking-wider text-amber-400">
                      {t.name}
                    </p>
                    <p className="mt-3 text-3xl font-black text-white sm:text-4xl">{t.price}</p>
                    <p className="mt-4 text-sm text-zinc-300 leading-relaxed">{t.description}</p>
                  </div>

                  <div className="mt-6 pt-4 border-t border-zinc-800/80">
                    <a
                      href="tel:+21620328516"
                      className={`block w-full rounded-xl py-2.5 text-center text-xs font-extrabold uppercase tracking-wider transition ${
                        t.popular
                          ? "bg-amber-400 text-black hover:bg-amber-300"
                          : "border border-zinc-700 bg-zinc-950 text-white hover:border-amber-400 hover:text-amber-400"
                      }`}
                    >
                      S&apos;inscrire au guichet · 20 328 516
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* ================================================================= */}
      {/* FOOTER OFFICIEL AVEC INSTAGRAM, FACEBOOK & TÉLÉPHONE              */}
      {/* ================================================================= */}
      <footer id="contact" className="mt-12 border-t border-zinc-800 bg-zinc-950 sm:mt-20">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-12">
          <div className="grid gap-8 md:grid-cols-3 md:items-start md:gap-10">
            <div className="space-y-3">
              <Logo size="md" />
              <p className="text-sm font-bold text-amber-400">
                Fit Yourself and Love Your Body 💪
              </p>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Club de sport mixte à Dar-Chaabane El Fehri, Nabeul. Musculation, cardio-training et
                cours collectifs encadrés.
              </p>
            </div>

            <div className="space-y-2.5">
              <h3 className="text-xs font-extrabold uppercase tracking-widest text-amber-400">
                Contact &amp; Localisation
              </h3>
              <p className="text-sm text-zinc-300">
                📍 24 Avenue de la Paix, Dar-Chaabane El Fehri, Nabeul 8011
              </p>
              <p className="text-sm text-zinc-300">
                📞 Téléphone salle :{" "}
                <a
                  href="tel:+21620328516"
                  className="font-extrabold text-white hover:text-amber-400 transition"
                >
                  20 328 516
                </a>
              </p>
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-extrabold uppercase tracking-widest text-amber-400">
                Suivez Original Fitness Club
              </h3>
              <div className="flex flex-wrap gap-3">
                <a
                  href="https://www.instagram.com/original.fitness.club/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-2.5 text-xs font-bold text-white hover:border-amber-400 hover:text-amber-400 transition"
                >
                  <svg className="h-4 w-4 text-amber-400" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z" />
                  </svg>
                  <span>@original.fitness.club</span>
                </a>

                <a
                  href="https://www.facebook.com/Original.Fitness.Club"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-2.5 text-xs font-bold text-white hover:border-amber-400 hover:text-amber-400 transition"
                >
                  <svg className="h-4 w-4 text-amber-400" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M22.675 0h-21.35c-.732 0-1.325.593-1.325 1.325v21.351c0 .731.593 1.324 1.325 1.324h11.495v-9.294h-3.128v-3.622h3.128v-2.671c0-3.1 1.893-4.788 4.659-4.788 1.325 0 2.463.099 2.795.143v3.24l-1.918.001c-1.504 0-1.795.715-1.795 1.763v2.313h3.587l-.467 3.622h-3.12v9.293h6.116c.73 0 1.323-.593 1.323-1.325v-21.35c0-.732-.593-1.325-1.325-1.325z" />
                  </svg>
                  <span>Original.Fitness Club</span>
                </a>
              </div>
            </div>
          </div>

          <div className="mt-8 flex flex-col items-center justify-between gap-2 border-t border-zinc-800/80 pt-6 text-center text-xs text-zinc-500 sm:mt-10 sm:flex-row sm:text-left">
            <p>© {new Date().getFullYear()} Original Fitness Club · Tous droits réservés.</p>
            <p>Dar-Chaabane El Fehri, Nabeul · Tél : 20 328 516</p>
          </div>
        </div>
      </footer>
    </div>
  );
}