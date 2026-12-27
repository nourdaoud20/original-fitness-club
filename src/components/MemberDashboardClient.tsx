"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import Logo from "@/components/Logo";
import LogoutButton from "@/components/LogoutButton";
import Pagination, { usePagination } from "@/components/Pagination";
import ChoixJour, { useJourChoisi } from "@/components/ChoixJour";
import NotificationBell, { type NotificationItem } from "@/components/NotificationBell";
import { getRealTimeSessionStatus } from "@/lib/schedule";
import { groupByDay } from "@/lib/planning";

interface MemberInfo {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  avatarUrl: string | null;
  matricule: string | null;
  subscriptionEnd: string | null;
  fairPlayBlockedUntil: string | null;
  absencesCount: number;
}

interface TransactionItem {
  id: number;
  amount: number;
  date: string;
}

interface ReservationItem {
  id: number;
  sessionId: number;
  status: string;
  createdAt: string;
  sessionDate: string | null; // début de la séance réservée (null = ancienne réservation)
  sessionEnd: string | null;
  isSeanceCancelled: boolean;
  session: {
    id: number;
    title: string;
    dayOfWeek: string | null;
    startTime: string;
    endTime: string;
    status: string;
    coach: { name: string };
  };
}

interface SessionItem {
  id: number;
  title: string;
  dayOfWeek: string | null;
  startTime: string;
  endTime: string;
  capacity: number;
  status: string;
  coach: { id: number; name: string };
  cancelledDate: string | null; // séance annulée (en cours ou prochaine)
  bookableDate: string; // prochaine séance réservable (heure de Tunis)
  confirmedCount: number; // jauge de la séance réservable uniquement
  waitlistCount: number;
}

/** "lun. 30/11 · 19:30" en heure de Tunis, quel que soit le navigateur */
function formatSeance(iso: string): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString("fr-FR", {
    timeZone: "Africa/Tunis",
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
  });
  const time = d.toLocaleTimeString("fr-FR", {
    timeZone: "Africa/Tunis",
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${day} · ${time}`;
}

interface CoachItem {
  id: number;
  name: string;
  isOnFloor: boolean;
  floorUntil: string | null; // fin automatique de la permanence
  inClass: boolean; // en cours collectif en ce moment
}

interface BilanItem {
  id: number;
  scheduledAt: string;
  notes: string | null;
  status: string;
  coach: { name: string };
}

interface Props {
  member: MemberInfo;
  alertMessages: string[]; // une entrée par alerte active
  sessions: SessionItem[];
  reservations: ReservationItem[];
  coaches: CoachItem[];
  bilans: BilanItem[];
  transactions: TransactionItem[];
  notifications: NotificationItem[]; // les 30 dernières, de la plus récente à la plus ancienne
}

export default function MemberDashboardClient({
  member,
  alertMessages,
  sessions,
  reservations,
  coaches,
  bilans,
  transactions,
  notifications,
}: Props) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTab, setActiveTab] = useState<"planning" | "account">("planning");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [loadingId, setLoadingId] = useState<number | null>(null);

  // QR Code fixe permanent du membre
  const [fixedQrDataUrl, setFixedQrDataUrl] = useState<string>("");

  // État QR Code Modal (par séance)
  const [qrModal, setQrModal] = useState<{
    dataUrl: string;
    sessionTitle: string;
    schedule: string;
    payloadText: string;
  } | null>(null);

  // États Gestion de compte / Profil
  const [profileName, setProfileName] = useState(member.name);
  const [profilePhone, setProfilePhone] = useState(member.phone || "");
  const [avatarPreview, setAvatarPreview] = useState<string | null>(member.avatarUrl);
  const [avatarLoading, setAvatarLoading] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);

  // États Changement mot de passe
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordLoading, setPasswordLoading] = useState(false);

  // État Formulaire Bilan Musculation
  const [selectedCoachId, setSelectedCoachId] = useState<string>(coaches[0]?.id?.toString() || "");
  const [bilanDate, setBilanDate] = useState("");
  const [bilanNotes, setBilanNotes] = useState("");
  const [bilanLoading, setBilanLoading] = useState(false);

  const now = new Date();
  const isSubscriptionActive = member.subscriptionEnd ? new Date(member.subscriptionEnd) >= now : false;
  // Réservations à venir (séance pas encore terminée) ; le reste = historique
  const upcomingReservations = reservations
    .filter(
      (r) =>
        r.sessionEnd !== null &&
        new Date(r.sessionEnd) > now &&
        ["CONFIRMED", "WAITLIST", "PRESENT"].includes(r.status)
    )
    .sort((a, b) => (a.sessionDate ?? "").localeCompare(b.sessionDate ?? ""));
  const pastReservations = reservations.filter((r) => !upcomingReservations.includes(r));

  // Pagination (listes qui s'allongent avec le temps)
  const pageHistorique = usePagination(pastReservations, 5);
  const pageTransactions = usePagination(transactions, 5);
  const pageBilans = usePagination(bilans, 5);

  const isFairPlayBlocked = member.fairPlayBlockedUntil
    ? new Date(member.fairPlayBlockedUntil) > now
    : false;

  const coachesOnFloor = coaches.filter((c) => c.isOnFloor);

  // Génération du QR Code fixe permanent de l'adhérent
  useEffect(() => {
    const codeValue = member.matricule || `MEM-${member.id}`;
    QRCode.toDataURL(codeValue, {
      width: 220,
      margin: 2,
      color: { dark: "#0a0a0a", light: "#ffffff" },
    })
      .then((url) => setFixedQrDataUrl(url))
      .catch(() => {});
  }, [member.id, member.matricule]);

  // Sauvegarde instantanée de la PDP
  const updateAvatarOnServer = async (newAvatarUrl: string | null) => {
    setAvatarLoading(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/member/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "avatar",
          avatarUrl: newAvatarUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Erreur photo." });
      } else {
        setAvatarPreview(newAvatarUrl);
        setFeedback({ type: "success", text: data.message });
        router.refresh();
      }
    } catch {
      setFeedback({ type: "error", text: "Erreur réseau." });
    } finally {
      setAvatarLoading(false);
    }
  };

  const handleAvatarFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1.5 * 1024 * 1024) {
      setFeedback({ type: "error", text: "L'image ne doit pas dépasser 1,5 Mo." });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        updateAvatarOnServer(reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setProfileLoading(true);
    try {
      const res = await fetch("/api/member/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "profile",
          name: profileName,
          phone: profilePhone,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Erreur lors de la mise à jour." });
      } else {
        setFeedback({ type: "success", text: data.message });
        router.refresh();
      }
    } catch {
      setFeedback({ type: "error", text: "Erreur réseau." });
    } finally {
      setProfileLoading(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (newPassword !== confirmPassword) {
      setFeedback({ type: "error", text: "Les deux nouveaux mots de passe ne correspondent pas." });
      return;
    }
    setPasswordLoading(true);
    try {
      const res = await fetch("/api/member/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "password",
          currentPassword,
          newPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Erreur lors du changement." });
      } else {
        setFeedback({ type: "success", text: data.message });
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
      }
    } catch {
      setFeedback({ type: "error", text: "Erreur réseau." });
    } finally {
      setPasswordLoading(false);
    }
  };

  const handleOpenQrPass = async (res: ReservationItem) => {
    try {
      const payload = JSON.stringify({
        club: "OFC",
        reservationId: res.id,
        matricule: member.matricule || `MEM-${member.id}`,
        memberName: member.name,
        sessionId: res.sessionId,
        sessionDate: res.sessionDate,
        issuedAt: new Date().toISOString(),
      });

      const dataUrl = await QRCode.toDataURL(payload, {
        width: 260,
        margin: 2,
        color: { dark: "#0a0a0a", light: "#ffffff" },
      });

      const sched = getRealTimeSessionStatus(
        res.session.dayOfWeek,
        res.session.startTime,
        res.session.endTime
      );

      setQrModal({
        dataUrl,
        sessionTitle: res.session.title,
        schedule: res.sessionDate
          ? `${formatSeance(res.sessionDate)} (${sched.timeRange})`
          : `${sched.dayLabel} · ${sched.timeRange}`,
        payloadText: `${member.matricule || `MEM-${member.id}`} | RES-#${res.id}`,
      });
    } catch {
      setFeedback({ type: "error", text: "Impossible de générer le Pass QR Code." });
    }
  };

  const handleBookSession = async (sessionId: number) => {
    setFeedback(null);
    setLoadingId(sessionId);
    try {
      const res = await fetch("/api/member/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Erreur lors de la réservation." });
      } else {
        setFeedback({ type: "success", text: data.message });
        router.refresh();
      }
    } catch {
      setFeedback({ type: "error", text: "Erreur réseau." });
    } finally {
      setLoadingId(null);
    }
  };

  const handleCancelReservation = async (reservationId: number) => {
    setFeedback(null);
    setLoadingId(reservationId);
    try {
      const res = await fetch(`/api/member/reservations?id=${reservationId}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Erreur lors de l'annulation." });
      } else {
        setFeedback({ type: "success", text: data.message });
        router.refresh();
      }
    } catch {
      setFeedback({ type: "error", text: "Erreur réseau." });
    } finally {
      setLoadingId(null);
    }
  };

  const handleBookBilan = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBilanLoading(true);
    try {
      const res = await fetch("/api/member/bilan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          coachId: Number(selectedCoachId),
          scheduledAt: bilanDate,
          notes: bilanNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Erreur lors de la prise de rendez-vous." });
      } else {
        setFeedback({
          type: "success",
          text: "Demande de bilan d'orientation enregistrée avec succès !",
        });
        setBilanDate("");
        setBilanNotes("");
        router.refresh();
      }
    } catch {
      setFeedback({ type: "error", text: "Erreur réseau." });
    } finally {
      setBilanLoading(false);
    }
  };

  // Planning sur téléphone : un jour à la fois (aujourd'hui par défaut)
  const groupesPlanning = groupByDay(sessions);
  const { jourVisible, setJour } = useJourChoisi(groupesPlanning);

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white flex flex-col lg:flex-row">
      {/* ================================================================= */}
      {/* SIDEBAR LATÉRALE MODERNE (GAUCHE)                                 */}
      {/* ================================================================= */}
      <aside className="w-full lg:w-72 shrink-0 border-b lg:border-b-0 lg:border-r border-zinc-800/80 bg-zinc-950/95 flex flex-col justify-between p-3 max-lg:sticky max-lg:top-0 max-lg:z-40 max-lg:backdrop-blur-md lg:p-5">
        <div className="space-y-3 lg:space-y-8">
          <div className="flex items-center justify-between lg:justify-start gap-3 px-1">
            <span className="lg:hidden"><Logo size="sm" /></span>
            <span className="hidden lg:inline-flex"><Logo /></span>
            {/* Téléphone : badge, avatar (Mon compte) et déconnexion dans la même barre */}
            <div className="flex items-center gap-2 lg:hidden">
              <span className="max-w-[6rem] truncate whitespace-nowrap rounded-full bg-amber-400/15 px-2.5 py-1 text-[11px] font-bold text-amber-400">
                {member.matricule || "Membre"}
              </span>
              <NotificationBell notifications={notifications} />
              <button
                type="button"
                onClick={() => {
                  setActiveTab("account");
                  setFeedback(null);
                }}
                aria-label="Mon compte"
                className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-amber-400 bg-zinc-800"
              >
                {avatarPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={avatarPreview}
                    alt={member.name}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="text-sm font-extrabold text-amber-400">
                    {member.name.charAt(0).toUpperCase()}
                  </span>
                )}
              </button>
              <LogoutButton compact />
            </div>
          </div>

          <nav className="grid grid-cols-2 gap-2 lg:flex lg:flex-col">
            <button
              onClick={() => {
                setActiveTab("planning");
                setFeedback(null);
              }}
              className={`flex items-center justify-center gap-1 whitespace-nowrap rounded-full px-2 py-2 text-center text-xs leading-tight font-semibold lg:rounded-xl transition-all duration-200 lg:flex-row lg:justify-start lg:gap-3.5 lg:px-4 lg:py-3.5 lg:text-left lg:text-sm ${
                activeTab === "planning"
                  ? "bg-amber-400 text-black shadow-lg shadow-amber-400/15"
                  : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white lg:bg-transparent lg:text-zinc-400"
              }`}
            >
              <svg className="hidden h-5 w-5 shrink-0 lg:block" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
                />
              </svg>
              <span className="lg:hidden">Planning</span>
              <span className="hidden lg:inline">Planning &amp; Réservations</span>
            </button>

            <button
              onClick={() => {
                setActiveTab("account");
                setFeedback(null);
              }}
              className={`flex items-center justify-center gap-1 whitespace-nowrap rounded-full px-2 py-2 text-center text-xs leading-tight font-semibold lg:rounded-xl transition-all duration-200 lg:flex-row lg:justify-start lg:gap-3.5 lg:px-4 lg:py-3.5 lg:text-left lg:text-sm ${
                activeTab === "account"
                  ? "bg-amber-400 text-black shadow-lg shadow-amber-400/15"
                  : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white lg:bg-transparent lg:text-zinc-400"
              }`}
            >
              <svg className="hidden h-5 w-5 shrink-0 lg:block" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
                />
              </svg>
              <span className="lg:hidden">Mon compte</span>
              <span className="hidden lg:inline">Mon Compte</span>
            </button>
          </nav>
        </div>

        <div className="hidden lg:block border-t border-zinc-800/80 pt-4">
          <div className="flex flex-col gap-3">
            <div className="px-2">
              <p className="text-xs text-zinc-500">Connecté en tant que</p>
              <p className="text-sm font-bold text-white truncate">{member.name}</p>
            </div>
            <LogoutButton />
          </div>
        </div>
      </aside>

      {/* ================================================================= */}
      {/* ZONE PRINCIPALE (HEADER EN HAUT + CONTENU)                        */}
      {/* ================================================================= */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="hidden border-b border-zinc-800/80 bg-zinc-950/85 backdrop-blur-md px-6 py-3.5 lg:sticky lg:top-0 lg:z-30 lg:block">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="hidden sm:block text-[11px] font-bold uppercase tracking-widest text-amber-400">
                Espace Adhérent · {member.matricule || "Membre"}
              </span>
              <h1 className="text-base sm:text-lg font-bold text-white">
                {activeTab === "planning" ? "Planning & Réservations" : "Mon Compte & Carte Membre"}
              </h1>
            </div>

            <div className="flex shrink-0 items-center gap-2 sm:gap-4">
              <NotificationBell notifications={notifications} />
              <Link
                href="/"
                className="hidden sm:inline-block rounded-xl border border-zinc-800 bg-zinc-900/90 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-amber-400 hover:text-amber-400 transition"
              >
                Vitrine du Club
              </Link>

              <button
                type="button"
                onClick={() => {
                  setActiveTab("account");
                  setFeedback(null);
                }}
                title="Accéder à Mon Compte"
                className="group flex items-center gap-3 rounded-full border border-zinc-800 bg-zinc-900/80 p-1 sm:py-1 sm:pl-1.5 sm:pr-3.5 hover:border-amber-400/60 transition"
              >
                <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-amber-400 bg-zinc-800 flex items-center justify-center">
                  {avatarPreview ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={avatarPreview}
                      alt={member.name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="text-sm font-extrabold text-amber-400">
                      {member.name.charAt(0).toUpperCase()}
                    </span>
                  )}
                </div>
                <div className="hidden sm:block text-left">
                  <p className="text-xs font-bold text-white group-hover:text-amber-400 transition leading-tight">
                    {member.name}
                  </p>
                  <p className="text-[10px] font-mono text-zinc-400 leading-tight">
                    {member.matricule || "Adhérent"}
                  </p>
                </div>
              </button>

            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-5 sm:space-y-8 sm:px-6 sm:py-8">
          {alertMessages.length > 0 && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-5 py-4 text-amber-300">
              <p className="text-sm font-bold uppercase tracking-wider">
                ⚠️ {alertMessages.length > 1 ? `Alertes du club (${alertMessages.length})` : "Alerte du club"}
              </p>
              <ul className="mt-2 space-y-1.5">
                {alertMessages.map((msg, i) => (
                  <li key={i} className="flex gap-2 text-sm font-medium">
                    <span className="text-amber-500">•</span>
                    <span>{msg}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {feedback && (
            <div
              className={`rounded-xl border px-5 py-3.5 text-sm font-medium ${
                feedback.type === "success"
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : "border-red-500/40 bg-red-500/10 text-red-300"
              }`}
            >
              {feedback.type === "success" ? "✓ " : "✕ "}
              {feedback.text}
            </div>
          )}

          {/* =============================================================== */}
          {/* VUE 2 : MON COMPTE (CARTE MEMBRE, PDP CAMÉRA, PROFIL & MDP)     */}
          {/* =============================================================== */}
          {activeTab === "account" && (
            <div className="space-y-8">
              <section className="rounded-2xl border border-amber-400/40 bg-gradient-to-br from-zinc-900 via-zinc-950 to-black p-6 shadow-xl">
                <div className="flex flex-col items-center justify-between gap-8 md:flex-row">
                  <div className="flex flex-col items-center gap-6 sm:flex-row text-center sm:text-left">
                    <div className="relative group">
                      <div className="h-28 w-28 shrink-0 overflow-hidden rounded-full border-2 border-amber-400 bg-zinc-800 flex items-center justify-center shadow-lg">
                        {avatarPreview ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={avatarPreview}
                            alt={member.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span className="text-4xl font-extrabold text-amber-400">
                            {member.name.charAt(0).toUpperCase()}
                          </span>
                        )}
                      </div>

                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleAvatarFileSelect}
                        className="hidden"
                      />

                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={avatarLoading}
                        title="Modifier la photo de profil"
                        className="absolute bottom-0 right-0 flex h-9 w-9 items-center justify-center rounded-full border-2 border-zinc-950 bg-amber-400 text-black shadow-md hover:bg-amber-300 transition disabled:opacity-50"
                      >
                        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"
                          />
                          <path strokeLinecap="round" strokeLinejoin="round" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
                        </svg>
                      </button>

                      {avatarPreview && (
                        <button
                          type="button"
                          onClick={() => updateAvatarOnServer(null)}
                          disabled={avatarLoading}
                          title="Supprimer la photo de profil"
                          className="absolute bottom-0 left-0 flex h-8 w-8 items-center justify-center rounded-full border-2 border-zinc-950 bg-red-500 text-white shadow-md hover:bg-red-400 transition disabled:opacity-50"
                        >
                          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                            />
                          </svg>
                        </button>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <span className="inline-block rounded-full bg-amber-400/20 px-3 py-0.5 text-xs font-bold uppercase tracking-wider text-amber-400">
                        Carte Membre Officielle
                      </span>
                      <h2 className="text-2xl font-extrabold text-white">{member.name}</h2>
                      <p className="text-sm text-zinc-400">{member.email}</p>
                      {member.phone && <p className="text-sm text-zinc-400">Tél : {member.phone}</p>}

                      <div className="pt-2 flex flex-wrap items-center justify-center sm:justify-start gap-3">
                        <span className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1 font-mono text-xs font-bold text-amber-400">
                          {member.matricule || `MEM-${member.id}`}
                        </span>
                        <span
                          className={`rounded-lg px-3 py-1 text-xs font-bold ${
                            isSubscriptionActive
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-red-500/20 text-red-300"
                          }`}
                        >
                          {member.subscriptionEnd
                            ? `${isSubscriptionActive ? "Actif" : "Expiré"} jusqu'au ${new Date(
                                member.subscriptionEnd
                              ).toLocaleDateString("fr-FR", { timeZone: "Africa/Tunis" })}`
                            : "Aucun abonnement"}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* QR Code Fixe Permanent */}
                  <div className="flex flex-col items-center rounded-2xl border border-zinc-800 bg-zinc-950/90 p-4 text-center">
                    <p className="mb-2 text-[11px] font-bold uppercase tracking-widest text-amber-400">
                      QR Code Membre
                    </p>
                    {fixedQrDataUrl ? (
                      <div className="rounded-xl bg-white p-2.5">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={fixedQrDataUrl}
                          alt="QR Code Membre Fixe"
                          className="h-36 w-36"
                        />
                      </div>
                    ) : (
                      <div className="h-36 w-36 animate-pulse rounded-xl bg-zinc-800" />
                    )}
                    <p className="mt-2 font-mono text-xs font-bold text-white">
                      {member.matricule || `MEM-${member.id}`}
                    </p>
                    <p className="text-[11px] text-zinc-400">Pass d&apos;accès permanent</p>
                  </div>
                </div>
              </section>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
                  <h3 className="text-lg font-bold text-amber-400">Mes Informations Personnelles</h3>
                  <p className="mt-1 text-xs text-zinc-400">
                    Cliquez sur l&apos;icône caméra sur votre photo pour la modifier ou la supprimer.
                  </p>

                  <form onSubmit={handleSaveProfile} className="mt-4 space-y-4">
                    <div>
                      <label className="block text-xs text-zinc-400 mb-1">Nom complet</label>
                      <input
                        type="text"
                        value={profileName}
                        onChange={(e) => setProfileName(e.target.value)}
                        required
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="flex items-center justify-between text-xs text-zinc-400 mb-1">
                        <span>Adresse Email</span>
                        <span className="text-[11px] text-zinc-500">Fixe (non modifiable)</span>
                      </label>
                      <input
                        type="email"
                        value={member.email}
                        disabled
                        readOnly
                        className="w-full cursor-not-allowed rounded-lg border border-zinc-800/70 bg-zinc-900/60 px-3 py-2.5 text-sm text-zinc-400"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-zinc-400 mb-1">Téléphone</label>
                      <input
                        type="tel"
                        placeholder="Ex: +216 20 000 000"
                        value={profilePhone}
                        onChange={(e) => setProfilePhone(e.target.value)}
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={profileLoading}
                      className="w-full rounded-lg bg-amber-400 py-2.5 text-sm font-bold text-black hover:bg-amber-300 transition disabled:opacity-50"
                    >
                      {profileLoading ? "Enregistrement..." : "Enregistrer mes informations"}
                    </button>
                  </form>
                </section>

                <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
                  <h3 className="text-lg font-bold text-amber-400">Sécurité · Changer mon Mot de Passe</h3>
                  <p className="mt-1 text-xs text-zinc-400">
                    Personnalisez votre mot de passe initial attribué lors de votre inscription au guichet.
                  </p>

                  <form onSubmit={handleChangePassword} className="mt-4 space-y-4">
                    <div>
                      <label className="block text-xs text-zinc-400 mb-1">Mot de passe actuel</label>
                      <input
                        type="password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        required
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-zinc-400 mb-1">
                        Nouveau mot de passe (6 caractères min.)
                      </label>
                      <input
                        type="password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        required
                        minLength={6}
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-zinc-400 mb-1">
                        Confirmer le nouveau mot de passe
                      </label>
                      <input
                        type="password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        required
                        minLength={6}
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={passwordLoading}
                      className="w-full rounded-lg border border-amber-400/50 bg-amber-400/10 py-2.5 text-sm font-bold text-amber-300 hover:bg-amber-400/20 transition disabled:opacity-50"
                    >
                      {passwordLoading ? "Mise à jour..." : "Mettre à jour le mot de passe"}
                    </button>
                  </form>
                </section>
              </div>

              <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
                <h3 className="text-lg font-bold text-amber-400">Historique de mes Paiements</h3>
                {transactions.length === 0 ? (
                  <p className="mt-3 text-sm text-zinc-500">Aucune transaction enregistrée.</p>
                ) : (
                  <>
                  <div className="mt-4 space-y-2">
                    {pageTransactions.elements.map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3 text-sm"
                      >
                        <span className="text-zinc-300">
                          Règlement adhésion du {new Date(t.date).toLocaleDateString("fr-FR", { timeZone: "Africa/Tunis" })}
                        </span>
                        <div className="flex items-center gap-3">
                          <span className="font-bold text-emerald-400">{t.amount} DT</span>
                          <a
                            href={`/recu/${t.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 text-xs font-semibold text-amber-300 hover:bg-amber-400/20"
                          >
                            🧾 Reçu
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                  <Pagination {...pageTransactions} />
                  </>
                )}
              </section>
            </div>
          )}

          {/* =============================================================== */}
          {/* VUE 1 : PLANNING, RÉSERVATIONS, PASS SÉANCE & PLATEAU           */}
          {/* =============================================================== */}
          {activeTab === "planning" && (
            <>
              {!isSubscriptionActive && (
                <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-5 py-4 text-red-300 text-sm">
                  Votre abonnement est actuellement expiré. Présentez-vous à la réception avec votre matricule{" "}
                  <strong className="text-white">{member.matricule}</strong> pour réactiver vos réservations.
                </div>
              )}

              {isFairPlayBlocked && (
                <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-5 py-4 text-red-300 text-sm">
                  <strong>Régulation Fair-Play active :</strong> Suite à 3 absences non scannées, vos
                  réservations sont temporairement suspendues jusqu&apos;au{" "}
                  {new Date(member.fairPlayBlockedUntil!).toLocaleDateString("fr-FR", { timeZone: "Africa/Tunis" })}.
                </div>
              )}

              {/* KPIs — téléphone : 3 petits chiffres sur une ligne (le matricule est déjà dans la barre du haut) */}
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
                <div className="hidden rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 sm:block">
                  <p className="text-xs uppercase tracking-wider text-zinc-400">Matricule</p>
                  <p className="mt-1 text-xl font-bold text-amber-400">
                    {member.matricule || "Non attribué"}
                  </p>
                </div>
                <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-2.5 sm:rounded-2xl sm:p-5">
                  <p className="text-[10px] uppercase leading-tight tracking-wider text-zinc-400 sm:text-xs">
                    <span className="sm:hidden">Abonnement</span>
                    <span className="hidden sm:inline">Validité Adhésion</span>
                  </p>
                  <p
                    className={`mt-1 text-xs font-bold leading-tight sm:text-lg ${
                      isSubscriptionActive ? "text-emerald-400" : "text-red-400"
                    }`}
                  >
                    {member.subscriptionEnd
                      ? `${isSubscriptionActive ? "Actif" : "Expiré"} · ${new Date(
                          member.subscriptionEnd
                        ).toLocaleDateString("fr-FR", { timeZone: "Africa/Tunis" })}`
                      : "Aucun abonnement"}
                  </p>
                </div>
                <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-2.5 sm:rounded-2xl sm:p-5">
                  <p className="text-[10px] uppercase leading-tight tracking-wider text-zinc-400 sm:text-xs">
                    <span className="sm:hidden">Séances</span>
                    <span className="hidden sm:inline">Mes Séances Actives</span>
                  </p>
                  <p className="mt-1 text-base font-bold text-white sm:text-xl">
                    {
                      upcomingReservations.filter((r) => r.status === "CONFIRMED" || r.status === "WAITLIST")
                        .length
                    }
                  </p>
                </div>
                <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-2.5 sm:rounded-2xl sm:p-5">
                  <p className="text-[10px] uppercase leading-tight tracking-wider text-zinc-400 sm:text-xs">
                    <span className="sm:hidden">Fair-Play</span>
                    <span className="hidden sm:inline">Score Fair-Play</span>
                  </p>
                  <p className="mt-1 text-base font-bold text-white sm:text-xl">
                    {member.absencesCount} / 3{" "}
                    <span className="hidden text-xs font-normal text-zinc-400 sm:inline">absences</span>
                  </p>
                </div>
              </div>

              {/* Mes Réservations & Pass QR (séances datées) */}
              <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
                <h2 className="text-lg font-bold text-amber-400">Mes Réservations &amp; Pass QR d&apos;Accès</h2>
                <p className="mt-1 text-sm text-zinc-400">
                  Présentez votre Pass QR Code (ou votre QR Code Membre) au coach à l&apos;entrée de la salle.
                </p>

                {upcomingReservations.length === 0 ? (
                  <p className="mt-4 text-sm text-zinc-500">Aucune séance à venir.</p>
                ) : (
                  <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                    {upcomingReservations.map((res) => {
                      const sched = getRealTimeSessionStatus(
                        res.session.dayOfWeek,
                        res.session.startTime,
                        res.session.endTime
                      );
                      const isCancelledSession = res.isSeanceCancelled;
                      const hasStarted = res.sessionDate !== null && new Date(res.sessionDate) <= now;
                      const isOngoing =
                        hasStarted && res.sessionEnd !== null && now < new Date(res.sessionEnd);

                      return (
                        <div
                          key={res.id}
                          className="flex flex-col justify-between rounded-xl border border-zinc-800 bg-zinc-950/80 p-4 gap-4"
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                                  {res.sessionDate ? formatSeance(res.sessionDate) : sched.dayLabel}
                                </span>
                                {isOngoing && !isCancelledSession && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-ping" />
                                    EN COURS
                                  </span>
                                )}
                              </div>

                              {isCancelledSession ? (
                                <span className="rounded-full bg-red-500/20 px-2.5 py-0.5 text-xs font-semibold text-red-400">
                                  Cours Annulé
                                </span>
                              ) : res.status === "CONFIRMED" ? (
                                <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-xs font-semibold text-emerald-400">
                                  Confirmé
                                </span>
                              ) : res.status === "WAITLIST" ? (
                                <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs font-semibold text-amber-300">
                                  File d&apos;attente
                                </span>
                              ) : (
                                <span className="rounded-full bg-sky-500/20 px-2.5 py-0.5 text-xs font-semibold text-sky-300">
                                  Présent (Scanné)
                                </span>
                              )}
                            </div>

                            <h3 className="mt-1 text-base font-bold text-white">{res.session.title}</h3>
                            <p className="text-xs text-zinc-400">
                              Coach {res.session.coach.name} · {sched.timeRange}
                            </p>
                          </div>

                          <div className="flex items-center gap-2">
                            {res.status === "CONFIRMED" && !isCancelledSession && (
                              <button
                                onClick={() => handleOpenQrPass(res)}
                                className="flex-1 rounded-lg bg-amber-400 px-3 py-2 text-xs font-bold text-black hover:bg-amber-300 transition"
                              >
                                Afficher Pass QR
                              </button>
                            )}

                            {/* Annulation possible uniquement avant le début de la séance */}
                            {(res.status === "CONFIRMED" || res.status === "WAITLIST") && !hasStarted && (
                              <button
                                onClick={() => handleCancelReservation(res.id)}
                                disabled={loadingId === res.id}
                                className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-300 hover:bg-red-500/20 transition disabled:opacity-50"
                              >
                                {loadingId === res.id ? "..." : "Annuler"}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Historique des séances passées */}
                {pastReservations.length > 0 && (
                  <details className="mt-5 border-t border-zinc-800 pt-4">
                    <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Historique ({pastReservations.length} séances)
                    </summary>
                    <div className="mt-3 space-y-2">
                      {pageHistorique.elements.map((res) => (
                        <div
                          key={res.id}
                          className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs"
                        >
                          <span className="text-zinc-300">
                            <strong className="text-white">{res.session.title}</strong>
                            {res.sessionDate ? ` · ${formatSeance(res.sessionDate)}` : ""}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 font-semibold ${
                              res.status === "PRESENT"
                                ? "bg-sky-500/20 text-sky-300"
                                : res.status === "ABSENT"
                                ? "bg-red-500/20 text-red-400"
                                : "bg-zinc-800 text-zinc-300"
                            }`}
                          >
                            {res.status === "PRESENT"
                              ? "Présent"
                              : res.status === "ABSENT"
                              ? "Absent"
                              : res.isSeanceCancelled
                              ? "Cours annulé"
                              : res.status === "EXPIRED"
                              ? "Liste d'attente"
                              : "Non pointé"}
                          </span>
                        </div>
                      ))}
                    </div>
                    <Pagination {...pageHistorique} />
                  </details>
                )}
              </section>

              {/* Planning des Cours Collectifs : chaque carte vise la prochaine séance réservable */}
              <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
                <h2 className="text-lg font-bold text-amber-400">Cours Collectifs Disponibles</h2>
                <p className="mt-1 text-sm text-zinc-400">
                  Heure de Tunis. Dès qu&apos;un cours commence, la réservation passe automatiquement à la
                  séance de la semaine suivante.
                </p>

                {sessions.length === 0 ? (
                  <p className="mt-4 text-sm text-zinc-500">Aucun cours collectif planifié pour le moment.</p>
                ) : (
                  <>
                  <ChoixJour groupes={groupesPlanning} jourVisible={jourVisible} setJour={setJour} />
                  <div className="mt-3 grid sm:mt-4 grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {/* Planning par jour : une colonne par jour (côte à côte), cours empilés par heure */}
                    {groupesPlanning.map((group) => (
                      <div
                        key={group.day}
                        className={`rounded-2xl border border-zinc-800 bg-zinc-950/40 p-3 ${
                          group.day === jourVisible ? "" : "hidden sm:block"
                        }`}
                      >
                        <h3 className="mb-3 flex items-center gap-2 text-sm font-black uppercase tracking-wider text-amber-400">
                          {group.label}
                          <span className="text-xs font-semibold normal-case tracking-normal text-zinc-500">
                            · {group.items.length} cours
                          </span>
                        </h3>
                        <div className="flex flex-col gap-3">
                          {group.items.map((s) => {
                            const sched = getRealTimeSessionStatus(s.dayOfWeek, s.startTime, s.endTime);
                            const remaining = Math.max(0, s.capacity - s.confirmedCount);
                            const isFull = remaining === 0;
                            const isCancelled = s.cancelledDate !== null;
                            // Déjà inscrit à la séance réservable (même cours, même date) ?
                            const myRes = reservations.find(
                              (r) =>
                                r.sessionId === s.id &&
                                r.sessionDate === s.bookableDate &&
                                ["CONFIRMED", "WAITLIST"].includes(r.status)
                            );
                            // L'adhésion doit couvrir la date de la séance
                            const coversSeance = member.subscriptionEnd
                              ? new Date(member.subscriptionEnd) >= new Date(s.bookableDate)
                              : false;

                            return (
                              <div
                                key={s.id}
                                className={`flex flex-col justify-between rounded-xl border p-4 gap-4 ${
                                  sched.isOngoing && !isCancelled
                                    ? "border-emerald-500/50 bg-emerald-950/15"
                                    : "border-zinc-800 bg-zinc-950/80"
                                }`}
                              >
                                <div>
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                      <span className="text-xs font-semibold uppercase text-amber-400">
                                        {sched.timeRange}
                                      </span>
                                      {sched.isOngoing && !isCancelled && (
                                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-ping" />
                                          EN COURS
                                        </span>
                                      )}
                                      {sched.isToday && !sched.isOngoing && !sched.isPastToday && !isCancelled && (
                                        <span className="rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                                          Aujourd&apos;hui
                                        </span>
                                      )}
                                    </div>

                                    <span
                                      className={`text-xs font-semibold ${
                                        isFull ? "text-amber-300" : "text-emerald-400"
                                      }`}
                                    >
                                      {isFull
                                        ? `Complet (${s.waitlistCount} en attente)`
                                        : `${remaining} / ${s.capacity} places`}
                                    </span>
                                  </div>

                                  <h3 className="mt-1 text-base font-bold text-white">{s.title}</h3>
                                  <p className="text-xs text-zinc-400">Coach {s.coach.name}</p>
                                  <p className="mt-1 text-xs font-semibold text-zinc-200">
                                    Prochaine séance : {formatSeance(s.bookableDate)}
                                  </p>
                                  {isCancelled && s.cancelledDate && (
                                    <p className="mt-2 rounded-lg bg-red-500/10 px-2 py-1 text-[11px] font-semibold text-red-300">
                                      Séance du {formatSeance(s.cancelledDate)} annulée
                                    </p>
                                  )}
                                </div>

                                <div>
                                  {myRes ? (
                                    <div className="w-full rounded-lg border border-zinc-700 bg-zinc-800/70 py-2 text-center text-xs font-semibold text-zinc-300">
                                      {myRes.status === "WAITLIST" ? "En file d'attente" : "Déjà inscrit(e)"}
                                    </div>
                                  ) : (
                                    <button
                                      onClick={() => handleBookSession(s.id)}
                                      disabled={
                                        !isSubscriptionActive ||
                                        !coversSeance ||
                                        isFairPlayBlocked ||
                                        loadingId === s.id
                                      }
                                      className={`w-full rounded-lg py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                                        isFull
                                          ? "border border-amber-400/50 bg-amber-400/10 text-amber-300 hover:bg-amber-400/20"
                                          : "bg-amber-400 text-black hover:bg-amber-300"
                                      }`}
                                    >
                                      {loadingId === s.id
                                        ? "Traitement..."
                                        : isSubscriptionActive && !coversSeance
                                        ? "Adhésion expirée à cette date"
                                        : isFull
                                        ? "Rejoindre la file d'attente"
                                        : `Réserver · ${formatSeance(s.bookableDate)}`}
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                  </>
                )}
              </section>

              {/* Plateau Musculation & Bilan d'Orientation */}
              <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
                  <h2 className="text-lg font-bold text-amber-400">Plateau Musculation · Coachs en Salle</h2>
                  <p className="mt-1 text-sm text-zinc-400">
                    Consultez en direct les coachs présents sur le plateau musculation &amp; cardio.
                  </p>

                  <div className="mt-4 space-y-3">
                    {coaches.length === 0 ? (
                      <p className="text-sm text-zinc-500">Aucun coach enregistré.</p>
                    ) : (
                      coaches.map((coach) => (
                        <div
                          key={coach.id}
                          className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/80 px-4 py-3"
                        >
                          <span className="text-sm font-semibold text-white">Coach {coach.name}</span>
                          {coach.isOnFloor ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-semibold text-emerald-300">
                              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                              En salle
                              {coach.floorUntil &&
                                ` jusqu'à ${new Date(coach.floorUntil).toLocaleTimeString("fr-FR", {
                                  timeZone: "Africa/Tunis",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}`}
                            </span>
                          ) : coach.inClass ? (
                            <span className="rounded-full bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-300">
                              En cours collectif
                            </span>
                          ) : (
                            <span className="rounded-full bg-zinc-800 px-3 py-1 text-xs text-zinc-400">
                              Hors plateau
                            </span>
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  {coachesOnFloor.length > 0 && (
                    <p className="mt-4 text-xs text-emerald-400">
                      {coachesOnFloor.length} coach(s) disponible(s) actuellement sur le plateau.
                    </p>
                  )}
                </div>

                <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
                  <h2 className="text-lg font-bold text-amber-400">Bilan d&apos;Orientation Initial</h2>
                  <p className="mt-1 text-sm text-zinc-400">
                    Réservez un créneau individuel avec un coach pour définir votre programme sur le plateau.
                  </p>

                  <form onSubmit={handleBookBilan} className="mt-4 space-y-3">
                    <div>
                      <label className="block text-xs text-zinc-400 mb-1">Coach souhaité</label>
                      <select
                        value={selectedCoachId}
                        onChange={(e) => setSelectedCoachId(e.target.value)}
                        required
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                      >
                        {coaches.map((c) => (
                          <option key={c.id} value={c.id}>
                            Coach {c.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs text-zinc-400 mb-1">Date et heure souhaitées</label>
                      <input
                        type="datetime-local"
                        value={bilanDate}
                        onChange={(e) => setBilanDate(e.target.value)}
                        required
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-zinc-400 mb-1">Objectif (optionnel)</label>
                      <input
                        type="text"
                        placeholder="Ex: Prise de masse, remise en forme, cardio..."
                        value={bilanNotes}
                        onChange={(e) => setBilanNotes(e.target.value)}
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={bilanLoading || !isSubscriptionActive || coaches.length === 0}
                      className="w-full rounded-lg bg-amber-400 py-2.5 text-sm font-bold text-black hover:bg-amber-300 transition disabled:opacity-40"
                    >
                      {bilanLoading ? "Envoi..." : "Demander mon Bilan d'Orientation"}
                    </button>
                  </form>

                  {bilans.length > 0 && (
                    <div className="mt-5 border-t border-zinc-800 pt-4 space-y-2">
                      <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                        Mes demandes de bilan
                      </p>
                      {pageBilans.elements.map((b) => (
                        <div
                          key={b.id}
                          className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs"
                        >
                          <div>
                            <span className="font-semibold text-white">Coach {b.coach.name}</span> ·{" "}
                            <span className="text-zinc-400">
                              {new Date(b.scheduledAt).toLocaleString("fr-FR", {
                                timeZone: "Africa/Tunis",
                                dateStyle: "short",
                                timeStyle: "short",
                              })}
                            </span>
                          </div>
                          <span
                            className={`rounded-full px-2 py-0.5 font-semibold ${
                              b.status === "CONFIRMED"
                                ? "bg-emerald-500/20 text-emerald-300"
                                : b.status === "DONE"
                                ? "bg-sky-500/20 text-sky-300"
                                : b.status === "CANCELLED"
                                ? "bg-red-500/20 text-red-300"
                                : "bg-amber-500/20 text-amber-300"
                            }`}
                          >
                            {b.status === "CONFIRMED"
                              ? "Confirmé"
                              : b.status === "DONE"
                              ? "Réalisé"
                              : b.status === "CANCELLED"
                              ? "Annulé"
                              : "En attente"}
                          </span>
                        </div>
                      ))}
                      <Pagination {...pageBilans} />
                    </div>
                  )}
                </div>
              </section>
            </>
          )}
        </main>
      </div>

      {/* Modal Pass QR Code (Séance spécifique) */}
      {qrModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setQrModal(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-amber-400/50 bg-zinc-950 p-6 text-center shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-xs font-bold uppercase tracking-widest text-amber-400">
              ORIGINAL FITNESS CLUB · PASS SÉANCE
            </p>
            <h3 className="mt-2 text-xl font-extrabold text-white">{qrModal.sessionTitle}</h3>
            <p className="mt-1 text-xs text-zinc-400">{qrModal.schedule}</p>

            <div className="my-5 inline-block rounded-2xl bg-white p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qrModal.dataUrl} alt="Pass QR Code Adhérent" className="h-56 w-56" />
            </div>

            <p className="text-sm font-bold text-white">{member.name}</p>
            <p className="text-xs font-mono text-amber-400">{qrModal.payloadText}</p>

            <button
              onClick={() => setQrModal(null)}
              className="mt-5 w-full rounded-lg bg-zinc-800 py-2.5 text-sm font-semibold text-white hover:bg-zinc-700 transition"
            >
              Fermer le Pass
            </button>
          </div>
        </div>
      )}
    </div>
  );
}