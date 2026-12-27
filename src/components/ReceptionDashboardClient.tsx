"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Html5Qrcode } from "html5-qrcode";
import Logo from "@/components/Logo";
import LogoutButton from "@/components/LogoutButton";
import Pagination, { usePagination } from "@/components/Pagination";
import ChoixJour, { useJourChoisi } from "@/components/ChoixJour";
import { getRealTimeSessionStatus } from "@/lib/schedule";
import AttendanceSupervision from "@/components/AttendanceSupervision";
import ResetPasswordButton from "@/components/ResetPasswordButton";
import { groupByDay } from "@/lib/planning";

interface StaffProfile {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  avatarUrl: string | null;
}

interface PlanItem {
  id: number;
  name: string;
  price: number;
  durationDays: number;
}

interface MemberRow {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  matricule: string | null;
  subscriptionEnd: string | null;
  fairPlayBlockedUntil: string | null;
  absencesCount: number;
}

interface SessionSummary {
  id: number;
  title: string;
  dayOfWeek: string | null;
  startTime: string;
  endTime: string;
  capacity: number;
  status: string;
  coachName: string;
  confirmedCount: number;
}

interface CoachSummary {
  id: number;
  name: string;
  isOnFloor: boolean;
  floorUntil: string | null;
  inClass: boolean;
}

interface CheckinResult {
  authorized: boolean;
  member: {
    id: number;
    name: string;
    email: string;
    phone: string | null;
    avatarUrl: string | null;
    matricule: string | null;
    subscriptionEnd: string | null;
    fairPlayBlockedUntil: string | null;
    absencesCount: number;
    isSubscriptionValid: boolean;
    isFairPlayBlocked: boolean;
    upcomingSessions: { id: number; title: string; dayOfWeek: string | null }[];
  };
}

interface Props {
  staff: StaffProfile;
  plans: PlanItem[];
  members: MemberRow[];
  sessions: SessionSummary[];
  coaches: CoachSummary[];
  todayRevenue: number;
}

export default function ReceptionDashboardClient({
  staff,
  plans,
  members,
  sessions,
  coaches,
  todayRevenue,
}: Props) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTab, setActiveTab] = useState<"checkin" | "register" | "planning" | "account">(
    "checkin"
  );
  // receiptId : lien "Imprimer le reçu" après un encaissement
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
    receiptId?: number | null;
  } | null>(null);

  // Contrôle d'accès / Check-in
  const [searchQuery, setSearchQuery] = useState("");
  const [checkinLoading, setCheckinLoading] = useState(false);
  const [checkinResult, setCheckinResult] = useState<CheckinResult | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastScannedRef = useRef<string>("");

  // Renouvellement rapide depuis Check-in ou Liste
  const [renewMemberId, setRenewMemberId] = useState<string>(members[0]?.id?.toString() || "");
  const [renewPlanId, setRenewPlanId] = useState<string>(plans[0]?.id?.toString() || "");
  const [renewLoading, setRenewLoading] = useState(false);

  // Inscription Nouvel Adhérent
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newPassword, setNewPassword] = useState("Member1234!");
  const [newPlanId, setNewPlanId] = useState<string>(plans[0]?.id?.toString() || "");
  const [registerLoading, setRegisterLoading] = useState(false);

  // Filtre annuaire adhérents
  const [memberFilter, setMemberFilter] = useState("");

  // Profil Réceptionniste
  const [profileName, setProfileName] = useState(staff.name);
  const [profilePhone, setProfilePhone] = useState(staff.phone || "");
  const [avatarPreview, setAvatarPreview] = useState<string | null>(staff.avatarUrl);
  const [avatarLoading, setAvatarLoading] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);

  // Mot de passe
  const [currentPassword, setCurrentPassword] = useState("");
  const [passwordNew, setPasswordNew] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [passwordLoading, setPasswordLoading] = useState(false);

  useEffect(() => {
    return () => {
      if (scannerRef.current && scannerRef.current.isScanning) {
        scannerRef.current.stop().catch(() => {});
      }
    };
  }, []);

  const runCheckin = async (queryValue: string) => {
    if (!queryValue.trim()) return;
    setCheckinLoading(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/reception/checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: queryValue }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCheckinResult(null);
        setFeedback({ type: "error", text: data.error || "Adhérent introuvable." });
      } else {
        setCheckinResult(data);
        setRenewMemberId(String(data.member.id));
      }
    } catch {
      setFeedback({ type: "error", text: "Erreur réseau lors du contrôle d'accès." });
    } finally {
      setCheckinLoading(false);
    }
  };

  const toggleCamera = async () => {
    setFeedback(null);
    if (cameraActive) {
      if (scannerRef.current && scannerRef.current.isScanning) {
        await scannerRef.current.stop();
      }
      setCameraActive(false);
      return;
    }

    setCameraActive(true);
    setTimeout(async () => {
      try {
        const html5QrCode = new Html5Qrcode("reception-qr-reader");
        scannerRef.current = html5QrCode;
        await html5QrCode.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decodedText) => {
            if (decodedText !== lastScannedRef.current) {
              lastScannedRef.current = decodedText;
              runCheckin(decodedText);
              setTimeout(() => {
                lastScannedRef.current = "";
              }, 3000);
            }
          },
          () => {}
        );
      } catch {
        setCameraActive(false);
        setFeedback({
          type: "error",
          text: "Caméra inaccessible. Utilisez la recherche par matricule ou nom ci-dessous.",
        });
      }
    }, 100);
  };

  const handleRegisterMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setRegisterLoading(true);
    try {
      const res = await fetch("/api/reception/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName,
          email: newEmail,
          phone: newPhone,
          password: newPassword,
          planId: Number(newPlanId),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Erreur lors de l'inscription." });
      } else {
        setFeedback({ type: "success", text: data.message, receiptId: data.receiptId });
        setNewName("");
        setNewEmail("");
        setNewPhone("");
        router.refresh();
      }
    } catch {
      setFeedback({ type: "error", text: "Erreur réseau." });
    } finally {
      setRegisterLoading(false);
    }
  };

  const handleRenewSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setRenewLoading(true);
    try {
      const res = await fetch("/api/reception/members", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          memberId: Number(renewMemberId),
          planId: Number(renewPlanId),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Erreur lors du renouvellement." });
      } else {
        setFeedback({ type: "success", text: data.message, receiptId: data.receiptId });
        if (checkinResult && checkinResult.member.id === Number(renewMemberId)) {
          runCheckin(checkinResult.member.matricule || checkinResult.member.email);
        }
        router.refresh();
      }
    } catch {
      setFeedback({ type: "error", text: "Erreur réseau." });
    } finally {
      setRenewLoading(false);
    }
  };

  // Profil Réceptionniste
  const updateAvatarOnServer = async (newAvatarUrl: string | null) => {
    setAvatarLoading(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/reception/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "avatar", avatarUrl: newAvatarUrl }),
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
      const res = await fetch("/api/reception/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "profile", name: profileName, phone: profilePhone }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Erreur." });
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
    if (passwordNew !== passwordConfirm) {
      setFeedback({ type: "error", text: "Les mots de passe ne correspondent pas." });
      return;
    }
    setPasswordLoading(true);
    try {
      const res = await fetch("/api/reception/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "password",
          currentPassword,
          newPassword: passwordNew,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Erreur." });
      } else {
        setFeedback({ type: "success", text: data.message });
        setCurrentPassword("");
        setPasswordNew("");
        setPasswordConfirm("");
      }
    } catch {
      setFeedback({ type: "error", text: "Erreur réseau." });
    } finally {
      setPasswordLoading(false);
    }
  };

  const now = new Date();
  const activeMembersCount = members.filter(
    (m) => m.subscriptionEnd && new Date(m.subscriptionEnd) >= now
  ).length;

  const filteredMembers = members.filter((m) => {
    const q = memberFilter.toLowerCase();
    return (
      m.name.toLowerCase().includes(q) ||
      m.email.toLowerCase().includes(q) ||
      (m.matricule && m.matricule.toLowerCase().includes(q))
    );
  });
  // Pagination du répertoire (5 par page, plus lisible sur téléphone ; retour page 1 quand on tape une recherche)
  const pageMembres = usePagination(filteredMembers, 5, memberFilter);

  // Planning sur téléphone : un jour à la fois (aujourd'hui par défaut)
  const groupesPlanning = groupByDay(sessions);
  const { jourVisible, setJour } = useJourChoisi(groupesPlanning);

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white flex flex-col lg:flex-row">
      {/* SIDEBAR LATÉRALE MODERNE */}
      <aside className="w-full lg:w-72 shrink-0 border-b lg:border-b-0 lg:border-r border-zinc-800/80 bg-zinc-950/95 flex flex-col justify-between p-3 max-lg:sticky max-lg:top-0 max-lg:z-40 max-lg:backdrop-blur-md lg:p-5">
        <div className="space-y-3 lg:space-y-8">
          <div className="flex items-center justify-between lg:justify-start gap-3 px-1">
            <span className="lg:hidden"><Logo size="sm" /></span>
            <span className="hidden lg:inline-flex"><Logo /></span>
            {/* Téléphone : badge, avatar (Mon compte) et déconnexion dans la même barre */}
            <div className="flex items-center gap-2 lg:hidden">
              <span className="max-w-[7rem] truncate whitespace-nowrap rounded-full bg-amber-400/15 px-2.5 py-1 text-[11px] font-bold text-amber-400">
                Accueil
              </span>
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
                  <img src={avatarPreview} alt={staff.name} className="h-full w-full object-cover" />
                ) : (
                  <span className="text-sm font-extrabold text-amber-400">
                    {staff.name.charAt(0).toUpperCase()}
                  </span>
                )}
              </button>
              <LogoutButton compact />
            </div>
          </div>

          <nav className="grid grid-cols-4 gap-1.5 lg:flex lg:flex-col lg:gap-2">
            <button
              onClick={() => {
                setActiveTab("checkin");
                setFeedback(null);
              }}
              className={`flex items-center justify-center gap-1 whitespace-nowrap rounded-full px-2 py-2 text-center text-xs leading-tight font-semibold lg:rounded-xl transition-all duration-200 lg:flex-row lg:justify-start lg:gap-3.5 lg:px-4 lg:py-3.5 lg:text-left lg:text-sm ${
                activeTab === "checkin"
                  ? "bg-amber-400 text-black shadow-lg shadow-amber-400/15"
                  : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white lg:bg-transparent lg:text-zinc-400"
              }`}
            >
              <svg className="hidden h-5 w-5 shrink-0 lg:block" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
                />
              </svg>
              <span className="lg:hidden">Accès</span>
              <span className="hidden lg:inline">Contrôle d&apos;Accès</span>
            </button>

            <button
              onClick={() => {
                setActiveTab("register");
                setFeedback(null);
              }}
              className={`flex items-center justify-center gap-1 whitespace-nowrap rounded-full px-2 py-2 text-center text-xs leading-tight font-semibold lg:rounded-xl transition-all duration-200 lg:flex-row lg:justify-start lg:gap-3.5 lg:px-4 lg:py-3.5 lg:text-left lg:text-sm ${
                activeTab === "register"
                  ? "bg-amber-400 text-black shadow-lg shadow-amber-400/15"
                  : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white lg:bg-transparent lg:text-zinc-400"
              }`}
            >
              <svg className="hidden h-5 w-5 shrink-0 lg:block" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z"
                />
              </svg>
              <span className="lg:hidden">Caisse</span>
              <span className="hidden lg:inline">Inscriptions &amp; Caisse</span>
            </button>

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
              <span className="hidden lg:inline">Pointage &amp; Planning</span>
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
              <span className="lg:hidden">Compte</span>
              <span className="hidden lg:inline">Mon Compte</span>
            </button>
          </nav>
        </div>

        <div className="hidden lg:block border-t border-zinc-800/80 pt-4">
          <div className="flex flex-col gap-3">
            <div className="px-2">
              <p className="text-xs text-zinc-500">Guichet Réception</p>
              <p className="text-sm font-bold text-white truncate">{staff.name}</p>
            </div>
            <LogoutButton />
          </div>
        </div>
      </aside>

      {/* ZONE PRINCIPALE */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="hidden border-b border-zinc-800/80 bg-zinc-950/85 backdrop-blur-md px-6 py-3.5 lg:sticky lg:top-0 lg:z-30 lg:block">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="hidden sm:block text-[11px] font-bold uppercase tracking-widest text-amber-400">
                Espace Réception &amp; Accueil
              </span>
              <h1 className="text-base sm:text-lg font-bold text-white">
                {activeTab === "checkin"
                  ? "Contrôle d'Accès & Check-in Guichet"
                  : activeTab === "register"
                  ? "Inscriptions, Renouvellements & Encaissements"
                  : activeTab === "planning"
                  ? "Supervision du Pointage & Planning"
                  : "Mon Compte Réception"}
              </h1>
            </div>

            <div className="flex shrink-0 items-center gap-2 sm:gap-4">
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
                title="Mon Compte"
                className="group flex items-center gap-3 rounded-full border border-zinc-800 bg-zinc-900/80 p-1 sm:py-1 sm:pl-1.5 sm:pr-3.5 hover:border-amber-400/60 transition"
              >
                <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-amber-400 bg-zinc-800 flex items-center justify-center">
                  {avatarPreview ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={avatarPreview} alt={staff.name} className="h-full w-full object-cover" />
                  ) : (
                    <span className="text-sm font-extrabold text-amber-400">
                      {staff.name.charAt(0).toUpperCase()}
                    </span>
                  )}
                </div>
                <div className="hidden sm:block text-left">
                  <p className="text-xs font-bold text-white group-hover:text-amber-400 transition leading-tight">
                    {staff.name}
                  </p>
                  <p className="text-[10px] text-amber-400 leading-tight">Réceptionniste</p>
                </div>
              </button>

            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-5 sm:space-y-8 sm:px-6 sm:py-8">
          {/* KPIs Guichet */}
          <div className="grid grid-cols-3 gap-2 sm:gap-4">
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3 sm:p-5">
              <p className="text-[10px] sm:text-xs uppercase tracking-wider text-zinc-400">Adhérents Actifs</p>
              <p className="mt-1 text-2xl font-extrabold text-emerald-400">
                {activeMembersCount}{" "}
                <span className="text-xs font-normal text-zinc-400">/ {members.length} inscrits</span>
              </p>
            </div>
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3 sm:p-5">
              <p className="text-[10px] sm:text-xs uppercase tracking-wider text-zinc-400">Encaissements du Jour</p>
              <p className="mt-1 text-2xl font-extrabold text-amber-400">{todayRevenue} DT</p>
            </div>
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3 sm:p-5">
              <p className="text-[10px] sm:text-xs uppercase tracking-wider text-zinc-400">Coachs sur le Plateau</p>
              <p className="mt-1 text-2xl font-extrabold text-white">
                {coaches.filter((c) => c.isOnFloor).length}{" "}
                <span className="text-xs font-normal text-zinc-400">en salle</span>
              </p>
            </div>
          </div>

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
              {feedback.receiptId && (
                <a
                  href={`/recu/${feedback.receiptId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ml-3 inline-block rounded-lg bg-emerald-500 px-3 py-1 text-xs font-bold text-black hover:bg-emerald-400"
                >
                  🧾 Imprimer le reçu
                </a>
              )}
            </div>
          )}

          {/* =============================================================== */}
          {/* VUE 1 : CONTRÔLE D'ACCÈS & CHECK-IN GUICHET                     */}
          {/* =============================================================== */}
          {activeTab === "checkin" && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6 space-y-5">
                <div>
                  <h2 className="text-lg font-bold text-amber-400">Vérification d&apos;Accès Adhérent</h2>
                  <p className="mt-1 text-sm text-zinc-400">
                    Scannez le QR Code Membre ou saisissez son matricule / nom pour contrôler son droit
                    d&apos;entrée.
                  </p>
                </div>

                <div>
                  <button
                    type="button"
                    onClick={toggleCamera}
                    className={`w-full rounded-lg py-2.5 text-sm font-bold transition ${
                      cameraActive
                        ? "border border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20"
                        : "bg-amber-400 text-black hover:bg-amber-300"
                    }`}
                  >
                    {cameraActive ? "Arrêter la caméra" : "Scanner QR Code Membre (Caméra)"}
                  </button>

                  {cameraActive && (
                    <div
                      id="reception-qr-reader"
                      className="mt-4 overflow-hidden rounded-xl border border-amber-400/40 bg-black"
                    />
                  )}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    runCheckin(searchQuery);
                  }}
                  className="border-t border-zinc-800 pt-4"
                >
                  <label className="block text-xs text-zinc-400 mb-1.5">
                    Recherche par Matricule (ex: OFC-2026-001), Nom ou Email
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="OFC-2026-001 ou Nom..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={checkinLoading || !searchQuery.trim()}
                      className="rounded-lg bg-amber-400 px-5 py-2.5 text-xs font-bold text-black hover:bg-amber-300 transition disabled:opacity-40"
                    >
                      {checkinLoading ? "..." : "Contrôler"}
                    </button>
                  </div>
                </form>
              </section>

              {/* Résultat du Contrôle d'Accès */}
              <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6 flex flex-col justify-center">
                {!checkinResult ? (
                  <div className="text-center py-10 space-y-2">
                    <p className="text-sm font-semibold text-zinc-300">En attente d&apos;un contrôle</p>
                    <p className="text-xs text-zinc-500">
                      Le statut d&apos;accès (Autorisé / Expiré / Fair-Play) s&apos;affichera ici.
                    </p>
                  </div>
                ) : (
                  <div
                    className={`rounded-2xl border p-6 space-y-4 ${
                      checkinResult.authorized
                        ? "border-emerald-500/50 bg-emerald-950/20"
                        : "border-red-500/50 bg-red-950/20"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`rounded-full px-3.5 py-1 text-xs font-extrabold uppercase tracking-wider ${
                          checkinResult.authorized
                            ? "bg-emerald-500 text-black"
                            : "bg-red-500 text-white"
                        }`}
                      >
                        {checkinResult.authorized ? "✓ ACCÈS AUTORISÉ" : "✕ ACCÈS REFUSÉ"}
                      </span>
                      <span className="font-mono text-xs font-bold text-amber-400">
                        {checkinResult.member.matricule}
                      </span>
                    </div>

                    <div>
                      <h3 className="text-xl font-extrabold text-white">{checkinResult.member.name}</h3>
                      <p className="text-xs text-zinc-400">
                        {checkinResult.member.email}
                        {checkinResult.member.phone ? ` · ${checkinResult.member.phone}` : ""}
                      </p>
                    </div>

                    <div className="space-y-1.5 text-xs">
                      <p
                        className={
                          checkinResult.member.isSubscriptionValid
                            ? "text-emerald-300 font-semibold"
                            : "text-red-300 font-semibold"
                        }
                      >
                        Abonnement :{" "}
                        {checkinResult.member.subscriptionEnd
                          ? `${
                              checkinResult.member.isSubscriptionValid ? "Valide jusqu'au" : "Expiré depuis le"
                            } ${new Date(checkinResult.member.subscriptionEnd).toLocaleDateString("fr-FR", {
                              timeZone: "Africa/Tunis",
                            })}`
                          : "Aucun abonnement enregistré"}
                      </p>

                      {checkinResult.member.isFairPlayBlocked && (
                        <p className="text-red-300 font-semibold">
                          ⚠️ Suspension Fair-Play active jusqu&apos;au{" "}
                          {new Date(checkinResult.member.fairPlayBlockedUntil!).toLocaleDateString("fr-FR", {
                            timeZone: "Africa/Tunis",
                          })}
                        </p>
                      )}
                    </div>

                    {!checkinResult.member.isSubscriptionValid && (
                      <button
                        type="button"
                        onClick={() => {
                          setRenewMemberId(String(checkinResult.member.id));
                          setActiveTab("register");
                        }}
                        className="w-full rounded-lg bg-amber-400 py-2.5 text-xs font-bold text-black hover:bg-amber-300 transition"
                      >
                        Renouveler l&apos;abonnement maintenant →
                      </button>
                    )}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* =============================================================== */}
          {/* VUE 2 : INSCRIPTIONS, RENOUVELLEMENTS & ANNUAIRE                */}
          {/* =============================================================== */}
          {activeTab === "register" && (
            <div className="space-y-8">
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                {/* Inscription Nouvel Adhérent */}
                <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
                  <h2 className="text-lg font-bold text-amber-400">Nouvelle Inscription au Guichet</h2>
                  <p className="mt-1 text-xs text-zinc-400">
                    Génère automatiquement le matricule officiel et active l&apos;abonnement après règlement.
                  </p>

                  <form onSubmit={handleRegisterMember} className="mt-4 space-y-3.5">
                    <div>
                      <label className="block text-xs text-zinc-400 mb-1">Nom complet</label>
                      <input
                        type="text"
                        required
                        placeholder="Ex: Sarra Ben Ali"
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-zinc-400 mb-1">Email</label>
                      <input
                        type="email"
                        required
                        placeholder="sarra@exemple.tn"
                        value={newEmail}
                        onChange={(e) => setNewEmail(e.target.value)}
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs text-zinc-400 mb-1">Téléphone</label>
                        <input
                          type="tel"
                          placeholder="+216 20 000 000"
                          value={newPhone}
                          onChange={(e) => setNewPhone(e.target.value)}
                          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs text-zinc-400 mb-1">Mot de passe initial</label>
                        <input
                          type="text"
                          required
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs text-zinc-400 mb-1">Formule d&apos;abonnement</label>
                      <select
                        value={newPlanId}
                        onChange={(e) => setNewPlanId(e.target.value)}
                        required
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                      >
                        {plans.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} — {p.price} DT ({p.durationDays} jours)
                          </option>
                        ))}
                      </select>
                    </div>

                    <button
                      type="submit"
                      disabled={registerLoading}
                      className="w-full rounded-lg bg-amber-400 py-2.5 text-sm font-bold text-black hover:bg-amber-300 transition disabled:opacity-50"
                    >
                      {registerLoading ? "Création..." : "Créer le compte & Encaisser"}
                    </button>
                  </form>
                </section>

                {/* Renouvellement & Encaissement Rapide */}
                <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
                  <h2 className="text-lg font-bold text-amber-400">Renouvellement &amp; Encaissement</h2>
                  <p className="mt-1 text-xs text-zinc-400">
                    Prolonge la date de validité d&apos;un adhérent et enregistre le paiement en caisse.
                  </p>

                  <form onSubmit={handleRenewSubscription} className="mt-4 space-y-4">
                    <div>
                      <label className="block text-xs text-zinc-400 mb-1">Adhérent</label>
                      <select
                        value={renewMemberId}
                        onChange={(e) => setRenewMemberId(e.target.value)}
                        required
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                      >
                        {members.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.matricule || `ID #${m.id}`} · {m.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs text-zinc-400 mb-1">Formule choisie</label>
                      <select
                        value={renewPlanId}
                        onChange={(e) => setRenewPlanId(e.target.value)}
                        required
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                      >
                        {plans.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} — {p.price} DT ({p.durationDays} jours)
                          </option>
                        ))}
                      </select>
                    </div>

                    <button
                      type="submit"
                      disabled={renewLoading || members.length === 0 || plans.length === 0}
                      className="w-full rounded-lg bg-emerald-500 py-2.5 text-sm font-bold text-black hover:bg-emerald-400 transition disabled:opacity-50"
                    >
                      {renewLoading ? "Traitement..." : "Valider l'encaissement & Activer"}
                    </button>
                  </form>
                </section>
              </div>

              {/* Annuaire Adhérents */}
              <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <h2 className="text-lg font-bold text-amber-400">Répertoire des Adhérents</h2>
                  <input
                    type="text"
                    placeholder="Filtrer par nom, matricule ou email..."
                    value={memberFilter}
                    onChange={(e) => setMemberFilter(e.target.value)}
                    className="w-full sm:w-72 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                  />
                </div>

                {/* Téléphone : une carte par adhérent (pas de tableau qui déborde) */}
                <ul className="mt-4 space-y-2 sm:hidden">
                  {pageMembres.elements.map((m) => {
                    const valid = m.subscriptionEnd && new Date(m.subscriptionEnd) >= now;
                    return (
                      <li key={m.id} className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-white">{m.name}</p>
                            <p className="font-mono text-[11px] font-bold text-amber-400">
                              {m.matricule || `MEM-${m.id}`}
                              <span className="font-sans font-normal text-zinc-500"> · {m.phone || "—"}</span>
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              valid ? "bg-emerald-500/20 text-emerald-300" : "bg-red-500/20 text-red-300"
                            }`}
                          >
                            {m.subscriptionEnd
                              ? new Date(m.subscriptionEnd).toLocaleDateString("fr-FR", { timeZone: "Africa/Tunis" })
                              : "Expiré"}
                          </span>
                        </div>
                        <div className="mt-2.5 flex gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => setRenewMemberId(String(m.id))}
                            className="flex-1 rounded-lg border border-amber-400/40 bg-amber-400/10 px-2.5 py-1.5 font-semibold text-amber-300 hover:bg-amber-400/20"
                          >
                            Sélectionner
                          </button>
                          <ResetPasswordButton userId={m.id} userName={m.name} />
                        </div>
                      </li>
                    );
                  })}
                </ul>

                <div className="mt-4 hidden overflow-x-auto sm:block">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-zinc-800 text-zinc-400 uppercase">
                        <th className="py-2.5 px-3">Matricule</th>
                        <th className="py-2.5 px-3">Adhérent</th>
                        <th className="py-2.5 px-3">Téléphone</th>
                        <th className="py-2.5 px-3">Validité</th>
                        <th className="py-2.5 px-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/60">
                      {pageMembres.elements.map((m) => {
                        const valid = m.subscriptionEnd && new Date(m.subscriptionEnd) >= now;
                        return (
                          <tr key={m.id} className="hover:bg-zinc-950/60">
                            <td className="py-3 px-3 font-mono font-bold text-amber-400">
                              {m.matricule || `MEM-${m.id}`}
                            </td>
                            <td className="py-3 px-3">
                              <p className="font-semibold text-white">{m.name}</p>
                              <p className="text-zinc-500">{m.email}</p>
                            </td>
                            <td className="py-3 px-3 text-zinc-400">{m.phone || "—"}</td>
                            <td className="py-3 px-3">
                              <span
                                className={`rounded-full px-2.5 py-0.5 font-semibold ${
                                  valid
                                    ? "bg-emerald-500/20 text-emerald-300"
                                    : "bg-red-500/20 text-red-300"
                                }`}
                              >
                                {m.subscriptionEnd
                                  ? new Date(m.subscriptionEnd).toLocaleDateString("fr-FR", { timeZone: "Africa/Tunis" })
                                  : "Expiré"}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-right">
                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setRenewMemberId(String(m.id))}
                                  className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 font-semibold text-amber-300 hover:bg-amber-400/20"
                                >
                                  Sélectionner
                                </button>
                                <ResetPasswordButton userId={m.id} userName={m.name} />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <Pagination {...pageMembres} />
              </section>
            </div>
          )}

          {/* =============================================================== */}
          {/* VUE 3 : PLANNING & COACHS EN SALLE                              */}
          {/* =============================================================== */}
          {activeTab === "planning" && (
            <div className="space-y-6">
            {/* Pointage des coachs en direct (rafraîchi toutes les 10 s) */}
            <AttendanceSupervision />

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <section className="lg:col-span-2 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
                <h2 className="text-lg font-bold text-amber-400">Planning des Cours Collectifs</h2>
                <>
                <ChoixJour groupes={groupesPlanning} jourVisible={jourVisible} setJour={setJour} />
                <div className="mt-3 grid sm:mt-4 grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
                          return (
                            <div
                              key={s.id}
                              className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-4 space-y-1"
                            >
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-amber-400">{sched.timeRange}</span>
                                {sched.isOngoing && s.status === "SCHEDULED" && (
                                  <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                                    EN COURS
                                  </span>
                                )}
                                {s.status === "CANCELLED" && (
                                  <span className="rounded-full bg-red-500/20 px-2 py-0.5 text-[10px] font-bold text-red-300">
                                    ANNULÉ CETTE SEMAINE
                                  </span>
                                )}
                              </div>
                              <p className="text-sm font-bold text-white">{s.title}</p>
                              <p className="text-xs text-zinc-400">
                                Coach {s.coachName}
                              </p>
                              <p className="text-xs text-emerald-400">
                                {s.confirmedCount} / {s.capacity} inscrits
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
                </>
              </section>

              <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
                <h2 className="text-lg font-bold text-amber-400">Coachs sur le Plateau</h2>
                <div className="mt-4 space-y-2.5">
                  {coaches.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3"
                    >
                      <span className="text-sm font-semibold text-white">Coach {c.name}</span>
                      {c.isOnFloor ? (
                        <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
                          En salle
                          {c.floorUntil &&
                            ` · ${new Date(c.floorUntil).toLocaleTimeString("fr-FR", {
                              timeZone: "Africa/Tunis",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}`}
                        </span>
                      ) : c.inClass ? (
                        <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold text-amber-300">
                          En cours
                        </span>
                      ) : (
                        <span className="rounded-full bg-zinc-800 px-2.5 py-0.5 text-xs text-zinc-400">
                          Hors plateau
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* VUE 4 : MON COMPTE RÉCEPTION                                    */}
          {/* =============================================================== */}
          {activeTab === "account" && (
            <div className="space-y-8">
              <section className="rounded-2xl border border-amber-400/40 bg-gradient-to-br from-zinc-900 via-zinc-950 to-black p-6 shadow-xl">
                <div className="flex flex-col items-center gap-6 sm:flex-row text-center sm:text-left">
                  <div className="relative group">
                    <div className="h-28 w-28 shrink-0 overflow-hidden rounded-full border-2 border-amber-400 bg-zinc-800 flex items-center justify-center shadow-lg">
                      {avatarPreview ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={avatarPreview} alt={staff.name} className="h-full w-full object-cover" />
                      ) : (
                        <span className="text-4xl font-extrabold text-amber-400">
                          {staff.name.charAt(0).toUpperCase()}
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
                      title="Modifier la photo"
                      className="absolute bottom-0 right-0 flex h-9 w-9 items-center justify-center rounded-full border-2 border-zinc-950 bg-amber-400 text-black shadow-md hover:bg-amber-300 transition"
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
                        title="Supprimer la photo"
                        className="absolute bottom-0 left-0 flex h-8 w-8 items-center justify-center rounded-full border-2 border-zinc-950 bg-red-500 text-white shadow-md hover:bg-red-400 transition"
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
                      Réception · Original Fitness Club
                    </span>
                    <h2 className="text-2xl font-extrabold text-white">{staff.name}</h2>
                    <p className="text-sm text-zinc-400">{staff.email}</p>
                    {staff.phone && <p className="text-sm text-zinc-400">Tél : {staff.phone}</p>}
                  </div>
                </div>
              </section>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
                  <h3 className="text-lg font-bold text-amber-400">Mes Informations</h3>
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
                        value={staff.email}
                        disabled
                        readOnly
                        className="w-full cursor-not-allowed rounded-lg border border-zinc-800/70 bg-zinc-900/60 px-3 py-2.5 text-sm text-zinc-400"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-zinc-400 mb-1">Téléphone</label>
                      <input
                        type="tel"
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
                      {profileLoading ? "Enregistrement..." : "Enregistrer"}
                    </button>
                  </form>
                </section>

                <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
                  <h3 className="text-lg font-bold text-amber-400">Changer mon Mot de Passe</h3>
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
                      <label className="block text-xs text-zinc-400 mb-1">Nouveau mot de passe</label>
                      <input
                        type="password"
                        value={passwordNew}
                        onChange={(e) => setPasswordNew(e.target.value)}
                        required
                        minLength={6}
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-zinc-400 mb-1">Confirmer le mot de passe</label>
                      <input
                        type="password"
                        value={passwordConfirm}
                        onChange={(e) => setPasswordConfirm(e.target.value)}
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
            </div>
          )}
        </main>
      </div>
    </div>
  );
}