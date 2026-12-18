"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Html5Qrcode } from "html5-qrcode";
import Logo from "@/components/Logo";
import LogoutButton from "@/components/LogoutButton";
import Pagination, { usePagination } from "@/components/Pagination";
import { getRealTimeSessionStatus } from "@/lib/schedule";

interface CoachProfile {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  avatarUrl: string | null;
  isOnFloor: boolean; // visible "En salle" en ce moment (calculé par le serveur)
  floorUntil: string | null; // fin automatique de la permanence
  inClass: boolean; // en train d'animer un cours collectif
}

/** "20:30" à l'heure de Tunis */
function hhmm(iso: string): string {
  return new Date(iso).toLocaleTimeString("fr-FR", {
    timeZone: "Africa/Tunis",
    hour: "2-digit",
    minute: "2-digit",
  });
}

interface ReservationRow {
  id: number;
  status: string;
  user: {
    id: number;
    name: string;
    matricule: string | null;
  };
}

interface CoachSessionItem {
  id: number;
  title: string;
  dayOfWeek: string | null;
  startTime: string;
  endTime: string;
  capacity: number;
  status: string;
  rosterLabel: string; // date de la séance affichée dans le registre (ex : "jeudi 26 novembre à 19:00")
  canMark: boolean; // pointage (scan / boutons P-A) ouvert en ce moment
  reservations: ReservationRow[]; // inscrits de CETTE séance uniquement
}

interface BilanRow {
  id: number;
  scheduledAt: string;
  notes: string | null;
  status: string;
  member: {
    name: string;
    matricule: string | null;
  };
}

interface Props {
  coach: CoachProfile;
  sessions: CoachSessionItem[];
  bilans: BilanRow[];
}

export default function CoachDashboardClient({ coach, sessions, bilans }: Props) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTab, setActiveTab] = useState<"attendance" | "floor" | "account">("attendance");
  // Statut plateau fourni par le serveur (rafraîchi automatiquement par AutoRefresh)
  const isOnFloor = coach.isOnFloor;
  const floorUntil = coach.floorUntil;
  const [floorLoading, setFloorLoading] = useState(false);

  const [selectedSessionId, setSelectedSessionId] = useState<number>(
    sessions.find((s) => s.status === "SCHEDULED")?.id || sessions[0]?.id || 0
  );

  // États Scanner QR
  const [cameraActive, setCameraActive] = useState(false);
  const [manualCode, setManualCode] = useState("");
  const [scanLoading, setScanLoading] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastScannedRef = useRef<string>("");

  // États Profil Coach
  const [profileName, setProfileName] = useState(coach.name);
  const [profilePhone, setProfilePhone] = useState(coach.phone || "");
  const [avatarPreview, setAvatarPreview] = useState<string | null>(coach.avatarUrl);
  const [avatarLoading, setAvatarLoading] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);

  // États Mot de passe
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordLoading, setPasswordLoading] = useState(false);

  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [actionLoadingId, setActionLoadingId] = useState<number | null>(null);
  const [markingId, setMarkingId] = useState<number | null>(null); // réservation en cours de pointage

  const activeSession = sessions.find((s) => s.id === selectedSessionId) || null;

  // Pagination : appel (10 inscrits par page, page 1 quand on change de cours) et bilans (5 par page)
  const pageAppel = usePagination(activeSession?.reservations ?? [], 10, String(selectedSessionId));
  const pageBilans = usePagination(bilans, 5);

  useEffect(() => {
    return () => {
      if (scannerRef.current && scannerRef.current.isScanning) {
        scannerRef.current.stop().catch(() => {});
      }
    };
  }, []);

  // Pointage manuel depuis le registre : P = Présent, A = Absent
  const handleMark = async (reservationId: number, status: "PRESENT" | "ABSENT") => {
    setMarkingId(reservationId);
    setFeedback(null);
    try {
      const res = await fetch("/api/coach/attendance", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reservationId, status }),
      });
      const data = await res.json();
      setFeedback({ type: res.ok ? "success" : "error", text: data.message || data.error });
      if (res.ok) router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Erreur réseau lors du pointage." });
    } finally {
      setMarkingId(null);
    }
  };

  const submitQrScan = async (qrPayload: string) => {
    if (!qrPayload.trim()) return;
    setScanLoading(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/coach/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          qrData: qrPayload,
          sessionId: selectedSessionId || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Pass QR invalide." });
      } else {
        setFeedback({ type: "success", text: data.message });
        setManualCode("");
        router.refresh();
      }
    } catch {
      setFeedback({ type: "error", text: "Erreur réseau lors de la validation du scan." });
    } finally {
      setScanLoading(false);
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
        const html5QrCode = new Html5Qrcode("qr-reader-container");
        scannerRef.current = html5QrCode;
        await html5QrCode.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decodedText) => {
            if (decodedText !== lastScannedRef.current) {
              lastScannedRef.current = decodedText;
              submitQrScan(decodedText);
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
          text: "Caméra inaccessible. Utilisez la saisie rapide par matricule ci-dessous.",
        });
      }
    }, 100);
  };

  // Permanence plateau : "start" (1h → 4h), "extend" (+1h) ou "stop"
  const handleFloor = async (action: "start" | "extend" | "stop", hours?: number) => {
    setFloorLoading(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/coach/floor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, hours }),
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
      setFloorLoading(false);
    }
  };

  const handleCloseAttendance = async (sessionId: number) => {
    setActionLoadingId(sessionId);
    setFeedback(null);
    try {
      const res = await fetch("/api/coach/attendance", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Erreur lors de la clôture." });
      } else {
        setFeedback({ type: "success", text: data.message });
        router.refresh();
      }
    } catch {
      setFeedback({ type: "error", text: "Erreur réseau." });
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleCancelSession = async (sessionId: number) => {
    setActionLoadingId(sessionId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/coach/sessions/${sessionId}`, {
        method: "PATCH",
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Annulation refusée." });
      } else {
        setFeedback({ type: "success", text: data.message });
        router.refresh();
      }
    } catch {
      setFeedback({ type: "error", text: "Erreur réseau." });
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleUpdateBilan = async (bookingId: number, status: string) => {
    setActionLoadingId(bookingId);
    setFeedback(null);
    try {
      const res = await fetch("/api/coach/floor", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId, status }),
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
      setActionLoadingId(null);
    }
  };

  // Profil Coach
  const updateAvatarOnServer = async (newAvatarUrl: string | null) => {
    setAvatarLoading(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/coach/profile", {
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
      const res = await fetch("/api/coach/profile", {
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
    if (newPassword !== confirmPassword) {
      setFeedback({ type: "error", text: "Les mots de passe ne correspondent pas." });
      return;
    }
    setPasswordLoading(true);
    try {
      const res = await fetch("/api/coach/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "password", currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Erreur." });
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
                Coach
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
                  <img src={avatarPreview} alt={coach.name} className="h-full w-full object-cover" />
                ) : (
                  <span className="text-sm font-extrabold text-amber-400">
                    {coach.name.charAt(0).toUpperCase()}
                  </span>
                )}
              </button>
              <LogoutButton compact />
            </div>
          </div>

          <nav className="grid grid-cols-3 gap-2 lg:flex lg:flex-col">
            <button
              onClick={() => {
                setActiveTab("attendance");
                setFeedback(null);
              }}
              className={`flex items-center justify-center gap-1 whitespace-nowrap rounded-full px-2 py-2 text-center text-xs leading-tight font-semibold lg:rounded-xl transition-all duration-200 lg:flex-row lg:justify-start lg:gap-3.5 lg:px-4 lg:py-3.5 lg:text-left lg:text-sm ${
                activeTab === "attendance"
                  ? "bg-amber-400 text-black shadow-lg shadow-amber-400/15"
                  : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white lg:bg-transparent lg:text-zinc-400"
              }`}
            >
              <svg className="hidden h-5 w-5 shrink-0 lg:block" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z"
                />
              </svg>
              <span className="lg:hidden">Cours</span>
              <span className="hidden lg:inline">Émargement &amp; Cours</span>
            </button>

            <button
              onClick={() => {
                setActiveTab("floor");
                setFeedback(null);
              }}
              className={`flex items-center justify-center gap-1 whitespace-nowrap rounded-full px-2 py-2 text-center text-xs leading-tight font-semibold lg:rounded-xl transition-all duration-200 lg:flex-row lg:justify-start lg:gap-3.5 lg:px-4 lg:py-3.5 lg:text-left lg:text-sm ${
                activeTab === "floor"
                  ? "bg-amber-400 text-black shadow-lg shadow-amber-400/15"
                  : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white lg:bg-transparent lg:text-zinc-400"
              }`}
            >
              <svg className="hidden h-5 w-5 shrink-0 lg:block" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
                />
              </svg>
              <span className="lg:hidden">Plateau</span>
              <span className="hidden lg:inline">Plateau &amp; Bilans</span>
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
              <p className="text-xs text-zinc-500">Espace Coach Terrain</p>
              <p className="text-sm font-bold text-white truncate">Coach {coach.name}</p>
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
                Espace Coach Terrain
              </span>
              <h1 className="text-base sm:text-lg font-bold text-white">
                {activeTab === "attendance"
                  ? "Scanner QR & Cours Collectifs"
                  : activeTab === "floor"
                  ? "Plateau Musculation & Bilans"
                  : "Mon Compte Coach"}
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
                title="Mon Compte Coach"
                className="group flex items-center gap-3 rounded-full border border-zinc-800 bg-zinc-900/80 p-1 sm:py-1 sm:pl-1.5 sm:pr-3.5 hover:border-amber-400/60 transition"
              >
                <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-amber-400 bg-zinc-800 flex items-center justify-center">
                  {avatarPreview ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={avatarPreview} alt={coach.name} className="h-full w-full object-cover" />
                  ) : (
                    <span className="text-sm font-extrabold text-amber-400">
                      {coach.name.charAt(0).toUpperCase()}
                    </span>
                  )}
                </div>
                <div className="hidden sm:block text-left">
                  <p className="text-xs font-bold text-white group-hover:text-amber-400 transition leading-tight">
                    Coach {coach.name}
                  </p>
                  <p className="text-[10px] text-emerald-400 leading-tight">
                    {isOnFloor
                      ? `● En salle · ${floorUntil ? hhmm(floorUntil) : ""}`
                      : coach.inClass
                      ? "En cours collectif"
                      : "Hors plateau"}
                  </p>
                </div>
              </button>

            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-5 sm:space-y-8 sm:px-6 sm:py-8">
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
          {/* VUE 1 : ÉMARGEMENT QR, APPEL EN DIRECT & RÈGLE 24H              */}
          {/* =============================================================== */}
          {activeTab === "attendance" && (
            <>
              <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                {/* Scanner QR Code */}
                <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
                  <h2 className="text-lg font-bold text-amber-400">Émargement Sans Contact · Scanner QR</h2>
                  <p className="mt-1 text-sm text-zinc-400">
                    Scannez le Pass Séance ou la Carte Membre QR de l&apos;adhérent pour valider sa présence.
                  </p>

                  <div className="mt-4">
                    <label className="block text-xs text-zinc-400 mb-1">Cours sélectionné</label>
                    <select
                      value={selectedSessionId}
                      onChange={(e) => setSelectedSessionId(Number(e.target.value))}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                    >
                      {sessions.length === 0 && <option value={0}>Aucun cours assigné</option>}
                      {sessions.map((s) => {
                        const sched = getRealTimeSessionStatus(s.dayOfWeek, s.startTime, s.endTime);
                        return (
                          <option key={s.id} value={s.id}>
                            {s.title} · {sched.dayLabel} ({sched.timeRange})
                            {sched.isOngoing ? " [EN COURS]" : ""}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={toggleCamera}
                      disabled={!selectedSessionId}
                      className={`w-full rounded-lg py-2.5 text-sm font-bold transition disabled:opacity-40 ${
                        cameraActive
                          ? "border border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20"
                          : "bg-amber-400 text-black hover:bg-amber-300"
                      }`}
                    >
                      {cameraActive ? "Arrêter la caméra" : "Activer le Scanner QR Caméra"}
                    </button>

                    {cameraActive && (
                      <div
                        id="qr-reader-container"
                        className="mt-4 overflow-hidden rounded-xl border border-amber-400/40 bg-black"
                      />
                    )}
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      submitQrScan(manualCode);
                    }}
                    className="mt-5 border-t border-zinc-800 pt-4"
                  >
                    <label className="block text-xs text-zinc-400 mb-1.5">
                      Validation rapide par Matricule (ex: OFC-2026-001) ou code QR
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder="OFC-2026-001"
                        value={manualCode}
                        onChange={(e) => setManualCode(e.target.value)}
                        className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={scanLoading || !selectedSessionId || !manualCode.trim()}
                        className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-black hover:bg-emerald-400 transition disabled:opacity-40"
                      >
                        {scanLoading ? "..." : "Valider"}
                      </button>
                    </div>
                  </form>
                </div>

                {/* Registre d'émargement en direct */}
                <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-lg font-bold text-amber-400">Registre d&apos;Émargement en Direct</h2>
                      {activeSession && (
                        <span className="text-xs font-semibold text-zinc-400">
                          {activeSession.reservations.filter((r) => r.status === "PRESENT").length} /{" "}
                          {
                            activeSession.reservations.filter((r) =>
                              ["CONFIRMED", "PRESENT", "ABSENT"].includes(r.status)
                            ).length
                          }{" "}
                          présents
                        </span>
                      )}
                    </div>

                    {activeSession && (
                      <p className="mt-1 text-xs text-zinc-400">
                        Séance du {activeSession.rosterLabel}
                        {!activeSession.canMark && " · pointage ouvert 30 min avant le cours"}
                      </p>
                    )}

                    {!activeSession ? (
                      <p className="mt-4 text-sm text-zinc-500">Aucun cours sélectionné.</p>
                    ) : activeSession.reservations.length === 0 ? (
                      <p className="mt-4 text-sm text-zinc-500">Aucun adhérent inscrit sur cette séance.</p>
                    ) : (
                      <>
                      <div className="mt-4 space-y-2">
                        {pageAppel.elements.map((r) => (
                          <div
                            key={r.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-2.5 sm:px-4"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="break-words text-sm font-semibold text-white">{r.user.name}</p>
                              <p className="text-xs font-mono text-zinc-400">
                                {r.user.matricule || `ID #${r.user.id}`}
                              </p>
                            </div>

                            <div className="flex items-center gap-2">
                              <span
                                className={`rounded-full px-3 py-1 text-xs font-bold ${
                                  r.status === "PRESENT"
                                    ? "bg-emerald-500/20 text-emerald-300"
                                    : r.status === "ABSENT"
                                    ? "bg-red-500/20 text-red-300"
                                    : r.status === "WAITLIST"
                                    ? "bg-amber-500/20 text-amber-300"
                                    : "bg-zinc-800 text-zinc-300"
                                }`}
                              >
                                {r.status === "PRESENT"
                                  ? "✓ Présent"
                                  : r.status === "ABSENT"
                                  ? "✕ Absent"
                                  : r.status === "WAITLIST"
                                  ? "File d'attente"
                                  : r.status === "CANCELLED"
                                  ? "Libéré"
                                  : "Attendu"}
                              </span>

                              {/* Pointage manuel : P = Présent, A = Absent */}
                              {activeSession.canMark &&
                                ["CONFIRMED", "PRESENT", "ABSENT"].includes(r.status) && (
                                  <>
                                    <button
                                      onClick={() => handleMark(r.id, "PRESENT")}
                                      disabled={markingId === r.id || r.status === "PRESENT"}
                                      title="Marquer présent"
                                      className="h-11 w-11 sm:h-8 sm:w-8 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-xs font-black text-emerald-300 hover:bg-emerald-500/25 transition disabled:opacity-30"
                                    >
                                      P
                                    </button>
                                    <button
                                      onClick={() => handleMark(r.id, "ABSENT")}
                                      disabled={markingId === r.id || r.status === "ABSENT"}
                                      title="Marquer absent"
                                      className="h-11 w-11 sm:h-8 sm:w-8 rounded-lg border border-red-500/40 bg-red-500/10 text-xs font-black text-red-300 hover:bg-red-500/25 transition disabled:opacity-30"
                                    >
                                      A
                                    </button>
                                  </>
                                )}
                            </div>
                          </div>
                        ))}
                      </div>
                      <Pagination {...pageAppel} />
                      </>
                    )}
                  </div>

                  {activeSession && activeSession.status === "SCHEDULED" && (
                    <div className="mt-6 border-t border-zinc-800 pt-4">
                      <button
                        onClick={() => handleCloseAttendance(activeSession.id)}
                        disabled={actionLoadingId === activeSession.id}
                        className="w-full rounded-lg border border-amber-400/50 bg-amber-400/10 py-2.5 text-xs font-bold text-amber-300 hover:bg-amber-400/20 transition disabled:opacity-40"
                      >
                        {actionLoadingId === activeSession.id
                          ? "Clôture en cours..."
                          : "Clôturer l'appel (Basculer les non-scannés en Absent)"}
                      </button>
                    </div>
                  )}
                </div>
              </section>

              {/* Mes Cours Collectifs & Règle des 24h (Temps réel, sans date fixe) */}
              <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
                <h2 className="text-lg font-bold text-amber-400">
                  Mes Cours Collectifs · Règle d&apos;Annulation 24h
                </h2>
                <p className="mt-1 text-sm text-zinc-400">
                  Annulation autonome autorisée jusqu&apos;à 24h avant le cours. En deçà de 24h, l&apos;option
                  est verrouillée (contacter l&apos;Admin).
                </p>

                {sessions.length === 0 ? (
                  <p className="mt-4 text-sm text-zinc-500">Aucun cours planifié.</p>
                ) : (
                  <div className="mt-4 grid grid-cols-1 gap-2 sm:gap-4 md:grid-cols-2 lg:grid-cols-3">
                    {sessions.map((s) => {
                      const sched = getRealTimeSessionStatus(s.dayOfWeek, s.startTime, s.endTime);
                      const hoursUntilStart =
                        (sched.nextOccurrenceStart.getTime() - Date.now()) / (1000 * 60 * 60);
                      const canCancelAutonomously =
                        s.status === "SCHEDULED" && !sched.isOngoing && hoursUntilStart > 24;

                      return (
                        <div
                          key={s.id}
                          className={`flex flex-col justify-between gap-3 rounded-xl border p-3 sm:gap-4 sm:p-4 ${
                            sched.isOngoing && s.status === "SCHEDULED"
                              ? "border-emerald-500/50 bg-emerald-950/15"
                              : "border-zinc-800 bg-zinc-950/80"
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold uppercase text-amber-400">
                                  {sched.dayLabel}
                                </span>
                                {sched.isOngoing && s.status === "SCHEDULED" && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-ping" />
                                    EN COURS
                                  </span>
                                )}
                              </div>

                              <span
                                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                  s.status === "CANCELLED"
                                    ? "bg-red-500/20 text-red-400"
                                    : "bg-emerald-500/20 text-emerald-300"
                                }`}
                              >
                                {s.status === "CANCELLED" ? "Annulé" : "Maintenu"}
                              </span>
                            </div>

                            <h3 className="mt-1 flex items-baseline justify-between gap-2 text-base font-bold text-white sm:block">
                              {s.title}
                              <span className="block text-xs font-semibold text-zinc-300 sm:mt-0.5">{sched.timeRange}</span>
                            </h3>
                          </div>

                          {s.status === "SCHEDULED" && (
                            <div>
                              {canCancelAutonomously ? (
                                <button
                                  onClick={() => handleCancelSession(s.id)}
                                  disabled={actionLoadingId === s.id}
                                  className="w-full rounded-lg border border-red-500/40 bg-red-500/10 py-2 text-xs font-bold text-red-300 hover:bg-red-500/20 transition"
                                >
                                  {actionLoadingId === s.id
                                    ? "Annulation..."
                                    : "Déclarer indisponibilité (> 24h)"}
                                </button>
                              ) : (
                                <div className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-center text-xs text-zinc-400">
                                  🔒 {sched.isOngoing ? "Séance en cours" : "Verrouillé (< 24h)"} · Contacter Admin
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}

          {/* =============================================================== */}
          {/* VUE 2 : PLATEAU MUSCULATION & BILANS D'ORIENTATION              */}
          {/* =============================================================== */}
          {activeTab === "floor" && (
            <div className="space-y-8">
              <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-6">
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
                    Plateau Musculation &amp; Cardio
                  </span>
                  <h2 className="mt-1 text-lg font-bold text-white">Statut de Présence en Salle</h2>
                  <p className="text-sm text-zinc-400">
                    Choisissez la durée de votre permanence : le badge vert « En salle » s&apos;affiche
                    aux adhérents et s&apos;arrête tout seul à la fin (ou pendant vos cours collectifs).
                  </p>
                  {floorUntil && (
                    <p className="mt-2 text-sm font-semibold text-emerald-300">
                      {coach.inClass
                        ? `Permanence jusqu'à ${hhmm(floorUntil)} · masquée pendant votre cours collectif`
                        : `● En salle jusqu'à ${hhmm(floorUntil)} (fin automatique)`}
                    </p>
                  )}
                </div>

                {floorUntil ? (
                  // Permanence en cours : prolonger ou terminer
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => handleFloor("extend")}
                      disabled={floorLoading}
                      className="rounded-xl border border-emerald-400/50 bg-emerald-500/20 px-5 py-3 text-sm font-bold text-emerald-300 hover:bg-emerald-500/30 transition disabled:opacity-50"
                    >
                      +1h
                    </button>
                    <button
                      onClick={() => handleFloor("stop")}
                      disabled={floorLoading}
                      className="rounded-xl border border-red-500/40 bg-red-500/10 px-5 py-3 text-sm font-bold text-red-300 hover:bg-red-500/20 transition disabled:opacity-50"
                    >
                      Terminer maintenant
                    </button>
                  </div>
                ) : (
                  // Hors plateau : choisir la durée de la prise de poste
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-zinc-400">Prendre mon poste pour :</span>
                    {[1, 2, 3, 4].map((h) => (
                      <button
                        key={h}
                        onClick={() => handleFloor("start", h)}
                        disabled={floorLoading}
                        className="rounded-xl bg-amber-400 px-4 py-3 text-sm font-bold text-black hover:bg-amber-300 transition disabled:opacity-50"
                      >
                        {h}h
                      </button>
                    ))}
                  </div>
                )}
              </section>

              <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
                <h2 className="text-lg font-bold text-amber-400">Rendez-vous Bilans d&apos;Orientation</h2>
                <p className="mt-1 text-sm text-zinc-400">
                  Gérez les demandes de bilans initiaux réservées par les adhérents sur le plateau.
                </p>

                {bilans.length === 0 ? (
                  <p className="mt-4 text-sm text-zinc-500">Aucun rendez-vous demandé pour le moment.</p>
                ) : (
                  <>
                  <div className="mt-4 space-y-3">
                    {pageBilans.elements.map((b) => (
                      <div
                        key={b.id}
                        className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-800 bg-zinc-950/80 p-4"
                      >
                        <div>
                          <p className="text-sm font-bold text-white">
                            {b.member.name}{" "}
                            <span className="font-mono text-xs text-amber-400">
                              ({b.member.matricule || "Membre"})
                            </span>
                          </p>
                          <p className="text-xs text-zinc-400">
                            Créneau :{" "}
                            {new Date(b.scheduledAt).toLocaleString("fr-FR", {
                              timeZone: "Africa/Tunis",
                              dateStyle: "medium",
                              timeStyle: "short",
                            })}
                          </p>
                          {b.notes && <p className="mt-1 text-xs text-zinc-300">Objectif : {b.notes}</p>}
                        </div>

                        <div className="flex items-center gap-2">
                          {b.status === "PENDING" && (
                            <button
                              onClick={() => handleUpdateBilan(b.id, "CONFIRMED")}
                              disabled={actionLoadingId === b.id}
                              className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-black hover:bg-emerald-400"
                            >
                              Confirmer
                            </button>
                          )}
                          {(b.status === "PENDING" || b.status === "CONFIRMED") && (
                            <>
                              <button
                                onClick={() => handleUpdateBilan(b.id, "DONE")}
                                disabled={actionLoadingId === b.id}
                                className="rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-bold text-black hover:bg-sky-400"
                              >
                                Marquer réalisé
                              </button>
                              <button
                                onClick={() => handleUpdateBilan(b.id, "CANCELLED")}
                                disabled={actionLoadingId === b.id}
                                className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-300"
                              >
                                Refuser
                              </button>
                            </>
                          )}
                          {(b.status === "DONE" || b.status === "CANCELLED") && (
                            <span className="rounded-full bg-zinc-800 px-3 py-1 text-xs font-semibold text-zinc-300">
                              {b.status === "DONE" ? "Réalisé" : "Annulé"}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  <Pagination {...pageBilans} />
                  </>
                )}
              </section>
            </div>
          )}

          {/* =============================================================== */}
          {/* VUE 3 : MON COMPTE COACH                                        */}
          {/* =============================================================== */}
          {activeTab === "account" && (
            <div className="space-y-8">
              <section className="rounded-2xl border border-amber-400/40 bg-gradient-to-br from-zinc-900 via-zinc-950 to-black p-6 shadow-xl">
                <div className="flex flex-col items-center gap-6 sm:flex-row text-center sm:text-left">
                  <div className="relative group">
                    <div className="h-28 w-28 shrink-0 overflow-hidden rounded-full border-2 border-amber-400 bg-zinc-800 flex items-center justify-center shadow-lg">
                      {avatarPreview ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={avatarPreview} alt={coach.name} className="h-full w-full object-cover" />
                      ) : (
                        <span className="text-4xl font-extrabold text-amber-400">
                          {coach.name.charAt(0).toUpperCase()}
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
                      Coach Officiel · Original Fitness Club
                    </span>
                    <h2 className="text-2xl font-extrabold text-white">Coach {coach.name}</h2>
                    <p className="text-sm text-zinc-400">{coach.email}</p>
                    {coach.phone && <p className="text-sm text-zinc-400">Tél : {coach.phone}</p>}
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
                        value={coach.email}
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
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        required
                        minLength={6}
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-zinc-400 mb-1">Confirmer le mot de passe</label>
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
            </div>
          )}
        </main>
      </div>
    </div>
  );
}