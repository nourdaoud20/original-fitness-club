"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Logo from "@/components/Logo";
import LogoutButton from "@/components/LogoutButton";
import { getRealTimeSessionStatus } from "@/lib/schedule";
import AttendanceSupervision from "@/components/AttendanceSupervision";
import type { Reports } from "@/lib/reports";
import ResetPasswordButton from "@/components/ResetPasswordButton";
import { groupByDay } from "@/lib/planning";
import Pagination, { usePagination } from "@/components/Pagination";
import Repliable from "@/components/Repliable";
import ChoixJour, { useJourChoisi } from "@/components/ChoixJour";

type AdminProfile = {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  avatarUrl: string | null;
};

type Coach = {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  isOnFloor: boolean;
};

type Receptionist = {
  id: number;
  name: string;
  email: string;
  phone: string | null;
};

type SessionItem = {
  id: number;
  title: string;
  dayOfWeek: string | null;
  startTime: string;
  endTime: string;
  capacity: number;
  status: string;
  coach: { id: number; name: string };
  confirmedCount: number; // inscrits de la prochaine séance
};

/** "18:30" : heure d'une date ISO lue à l'heure de Tunis (pour pré-remplir le formulaire) */
function toTunisHHMM(iso: string): string {
  return new Date(iso).toLocaleTimeString("fr-FR", {
    timeZone: "Africa/Tunis",
    hour: "2-digit",
    minute: "2-digit",
  });
}

type MemberItem = {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  matricule: string | null;
  subscriptionEnd: string | null;
  fairPlayBlockedUntil: string | null;
  absencesCount: number;
};

type PricingItem = {
  id: number;
  name: string;
  price: string;
  description: string;
  popular: boolean;
};

type HourItem = {
  id: number;
  days: string;
  hours: string;
};

type ActivityItem = {
  id: number;
  title: string;
  description: string;
};

// --- Recherche adhérents ---
type MemberFilter = "all" | "active" | "expiring" | "expired" | "blocked";

const MEMBER_FILTERS: { id: MemberFilter; label: string }[] = [
  { id: "all", label: "Tous" },
  { id: "active", label: "Actifs" },
  { id: "expiring", label: "Expire sous 7 j" },
  { id: "expired", label: "Expirés" },
  { id: "blocked", label: "Bloqués Fair-Play" },
];

/** "Nour  Daoud" / "nourdaoud" / "NOÛR" → même texte : minuscules, sans accents, sans espaces. */
function normalizeSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, "");
}

/** Catégories d'un adhérent (un adhérent peut être "actif" ET "expire sous 7 j"). */
function memberCategories(m: MemberItem, now: Date): MemberFilter[] {
  const cats: MemberFilter[] = [];
  const end = m.subscriptionEnd ? new Date(m.subscriptionEnd) : null;
  if (end && end >= now) {
    cats.push("active");
    if (end.getTime() - now.getTime() <= 7 * 24 * 60 * 60 * 1000) cats.push("expiring");
  } else {
    cats.push("expired");
  }
  if (m.fairPlayBlockedUntil && new Date(m.fairPlayBlockedUntil) > now) cats.push("blocked");
  return cats;
}

export default function AdminDashboardClient({
  admin,
  coaches,
  receptionists,
  sessions,
  members,
  pricingPlans,
  openingHours,
  activities,
  currentAlert,
  totalRevenue,
  suggestedMatricule,
  reports,
}: {
  admin: AdminProfile;
  coaches: Coach[];
  receptionists: Receptionist[];
  sessions: SessionItem[];
  members: MemberItem[];
  pricingPlans: PricingItem[];
  openingHours: HourItem[];
  activities: ActivityItem[];
  currentAlert: string | null;
  totalRevenue: number;
  suggestedMatricule: string; // calculé par le serveur (plus grand numéro existant + 1)
  reports: Reports; // statistiques d'émargement (lib/reports.ts)
}) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTab, setActiveTab] = useState<
    "planning" | "reports" | "members" | "staff" | "catalog" | "account"
  >("planning");
  // receiptId : lien "Imprimer le reçu" après un encaissement
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
    receiptId?: number | null;
  } | null>(null);

  // Matricule séquentiel suggéré automatiquement (fourni par le serveur)
  const nextMatricule = suggestedMatricule;

  // Form Adhérent (Caisse)
  const [memName, setMemName] = useState("");
  const [memEmail, setMemEmail] = useState("");
  const [memPhone, setMemPhone] = useState("");
  const [memMatricule, setMemMatricule] = useState(nextMatricule);
  const [memPassword, setMemPassword] = useState(nextMatricule);
  // Formule choisie à l'inscription (catalogue des tarifs, modifiable dans l'onglet Catalogue)
  const [memPlanId, setMemPlanId] = useState<string>(pricingPlans[0]?.id?.toString() ?? "");
  // Formule choisie pour le renouvellement, par adhérent (id adhérent → id formule)
  const [renewPlans, setRenewPlans] = useState<Record<number, string>>({});
  const [memberSearch, setMemberSearch] = useState("");
  const [memberFilter, setMemberFilter] = useState<MemberFilter>("all");

  // Form Personnel (Coach ou Réceptionniste)
  const [staffRole, setStaffRole] = useState<"COACH" | "RECEPTIONIST">("COACH");
  const [staffName, setStaffName] = useState("");
  const [staffEmail, setStaffEmail] = useState("");
  const [staffPhone, setStaffPhone] = useState("");
  const [staffPassword, setStaffPassword] = useState("Coach1234!");

  // Form Séance (Hebdomadaire sans date fixe !)
  const [title, setTitle] = useState("");
  const [dayOfWeek, setDayOfWeek] = useState("Lundi");
  const [startHour, setStartHour] = useState("18:30");
  const [endHour, setEndHour] = useState("19:30");
  const [capacity, setCapacity] = useState(20);
  const [coachId, setCoachId] = useState<number>(coaches[0]?.id ?? 0);
  const [editingSessionId, setEditingSessionId] = useState<number | null>(null); // null = ajout

  // Form Tarifs (PricingPlan)
  const [planName, setPlanName] = useState("");
  const [planPrice, setPlanPrice] = useState("");
  const [planDesc, setPlanDesc] = useState("");
  const [planPopular, setPlanPopular] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<number | null>(null); // null = ajout

  // Form Horaires d'ouverture
  const [newDays, setNewDays] = useState("");
  const [newHours, setNewHours] = useState("");
  const [editingHours, setEditingHours] = useState<Record<number, string>>({});

  // Form Activité & Alerte
  const [actTitle, setActTitle] = useState("");
  const [actDesc, setActDesc] = useState("");
  const [alertMsg, setAlertMsg] = useState(currentAlert || "");

  // Profil Admin
  const [profileName, setProfileName] = useState(admin.name);
  const [profilePhone, setProfilePhone] = useState(admin.phone || "");
  const [avatarPreview, setAvatarPreview] = useState<string | null>(admin.avatarUrl);
  const [avatarLoading, setAvatarLoading] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);

  // Mot de passe Admin
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordLoading, setPasswordLoading] = useState(false);

  const now = new Date();
  const activeSubscriptions = members.filter(
    (m) => m.subscriptionEnd && new Date(m.subscriptionEnd) >= now
  ).length;

  // --- ACTIONS ADHÉRENTS ---
  async function handleCreateMember(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch("/api/admin/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: memName,
        email: memEmail,
        phone: memPhone,
        matricule: memMatricule,
        password: memPassword,
        planId: Number(memPlanId),
      }),
    });
    const data = await res.json();
    if (!res.ok) return setFeedback({ type: "error", text: data.error || "Erreur." });
    setFeedback({ type: "success", text: data.message, receiptId: data.receiptId });
    setMemName("");
    setMemEmail("");
    setMemPhone("");
    // Suggestion suivante : OFC-2026-007 → OFC-2026-008
    const match = /^(.*-)(\d+)$/.exec(memMatricule);
    if (match) {
      const following = `${match[1]}${String(Number(match[2]) + 1).padStart(match[2].length, "0")}`;
      setMemMatricule(following);
      setMemPassword(following);
    }
    router.refresh();
  }

  async function handleRenewMember(memberId: number) {
    setFeedback(null);
    const planId = Number(renewPlans[memberId] ?? pricingPlans[0]?.id);
    if (!planId) return setFeedback({ type: "error", text: "Aucune formule dans le catalogue des tarifs." });
    const res = await fetch("/api/admin/members", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId, planId }),
    });
    const data = await res.json();
    if (!res.ok) return setFeedback({ type: "error", text: data.error || "Erreur." });
    setFeedback({ type: "success", text: data.message, receiptId: data.receiptId });
    router.refresh();
  }

  async function handleUnblockFairPlay(memberId: number) {
    setFeedback(null);
    const res = await fetch("/api/admin/members", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId }),
    });
    const data = await res.json();
    if (res.ok) {
      setFeedback({ type: "success", text: data.message });
      router.refresh();
    }
  }

  // --- ACTIONS PERSONNEL (COACHS & RÉCEPTIONNISTES) ---
  async function handleAddStaff(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch("/api/admin/staff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: staffName,
        email: staffEmail,
        phone: staffPhone,
        password: staffPassword,
        role: staffRole,
      }),
    });
    const data = await res.json();
    if (!res.ok) return setFeedback({ type: "error", text: data.error || "Erreur." });
    setFeedback({ type: "success", text: data.message });
    setStaffName("");
    setStaffEmail("");
    setStaffPhone("");
    router.refresh();
  }

  async function handleDeleteStaff(id: number) {
    setFeedback(null);
    const res = await fetch(`/api/admin/staff?id=${id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) return setFeedback({ type: "error", text: data.error || "Suppression impossible." });
    setFeedback({ type: "success", text: data.message });
    router.refresh();
  }

  // --- ACTIONS PLANNING ---
  function resetSessionForm() {
    setEditingSessionId(null);
    setTitle("");
    setDayOfWeek("Lundi");
    setStartHour("18:30");
    setEndHour("19:30");
    setCapacity(20);
    setCoachId(coaches[0]?.id ?? 0);
  }

  // Remplit le formulaire avec le cours à modifier
  function startEditSession(s: SessionItem) {
    setEditingSessionId(s.id);
    setTitle(s.title);
    // "LUNDI" ou "lundi" → "Lundi" (valeur attendue par la liste déroulante)
    const day = (s.dayOfWeek ?? "Lundi").toLowerCase();
    setDayOfWeek(day.charAt(0).toUpperCase() + day.slice(1));
    setStartHour(toTunisHHMM(s.startTime));
    setEndHour(toTunisHHMM(s.endTime));
    setCapacity(s.capacity);
    setCoachId(s.coach.id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Ajout (POST) ou modification (PUT) selon le mode du formulaire
  async function handleSaveSession(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    // Date de référence + "+01:00" : l'heure saisie est TOUJOURS une heure de Tunis,
    // même si le serveur tourne dans un autre fuseau (seuls le jour et l'heure comptent)
    const startIso = `2026-01-05T${startHour}:00+01:00`;
    const endIso = `2026-01-05T${endHour}:00+01:00`;
    const isEditing = editingSessionId !== null;

    const res = await fetch("/api/admin/sessions", {
      method: isEditing ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: editingSessionId ?? undefined,
        title,
        dayOfWeek,
        startTime: startIso,
        endTime: endIso,
        capacity,
        coachId,
      }),
    });
    const data = await res.json();
    if (!res.ok) return setFeedback({ type: "error", text: data.error || "Erreur." });
    setFeedback({
      type: "success",
      text: isEditing ? data.message : "Séance ajoutée au planning hebdomadaire !",
    });
    resetSessionForm();
    router.refresh();
  }

  async function handleToggleSessionStatus(id: number, currentStatus: string) {
    setFeedback(null);
    const nextStatus = currentStatus === "CANCELLED" ? "SCHEDULED" : "CANCELLED";
    const res = await fetch("/api/admin/sessions", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status: nextStatus }),
    });
    const data = await res.json();
    if (res.ok) {
      setFeedback({ type: "success", text: data.message });
      router.refresh();
    }
  }

  async function handleDeleteSession(id: number) {
    setFeedback(null);
    if (editingSessionId === id) resetSessionForm();
    await fetch(`/api/admin/sessions?id=${id}`, { method: "DELETE" });
    setFeedback({ type: "success", text: "Séance supprimée du planning." });
    router.refresh();
  }

  // --- ACTIONS VITRINE & CATALOGUE ---
  function resetPricingForm() {
    setEditingPlanId(null);
    setPlanName("");
    setPlanPrice("");
    setPlanDesc("");
    setPlanPopular(false);
  }

  // Remplit le formulaire avec la formule à modifier
  function startEditPricing(p: PricingItem) {
    setEditingPlanId(p.id);
    setPlanName(p.name);
    setPlanPrice(p.price);
    setPlanDesc(p.description);
    setPlanPopular(p.popular);
  }

  // Ajout (POST) ou modification (PUT) selon le mode du formulaire
  async function handleSavePricing(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const isEditing = editingPlanId !== null;
    const res = await fetch("/api/admin/catalog", {
      method: isEditing ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "PRICING",
        id: editingPlanId ?? undefined,
        name: planName,
        price: planPrice,
        description: planDesc,
        popular: planPopular,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      return setFeedback({ type: "error", text: data.error || "Erreur." });
    }
    setFeedback({
      type: "success",
      text: isEditing ? "Formule tarifaire modifiée !" : "Formule tarifaire ajoutée !",
    });
    resetPricingForm();
    router.refresh();
  }

  async function handleDeletePricing(id: number) {
    if (editingPlanId === id) resetPricingForm();
    await fetch(`/api/admin/catalog?type=PRICING&id=${id}`, { method: "DELETE" });
    setFeedback({ type: "success", text: "Tarif supprimé." });
    router.refresh();
  }

  async function handleAddHour(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/catalog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "HOURS", days: newDays, hours: newHours }),
    });
    if (res.ok) {
      setFeedback({ type: "success", text: "Horaire ajouté !" });
      setNewDays("");
      setNewHours("");
      router.refresh();
    }
  }

  async function handleUpdateHour(item: HourItem) {
    const updatedValue = editingHours[item.id] ?? item.hours;
    const res = await fetch("/api/admin/catalog", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "HOURS", id: item.id, days: item.days, hours: updatedValue }),
    });
    if (res.ok) {
      setFeedback({ type: "success", text: `Horaire "${item.days}" mis à jour !` });
      router.refresh();
    }
  }

  async function handleDeleteHour(id: number) {
    await fetch(`/api/admin/catalog?type=HOURS&id=${id}`, { method: "DELETE" });
    router.refresh();
  }

  async function handleAddCatalog(e: React.FormEvent, type: "ACTIVITY" | "ALERT") {
    e.preventDefault();
    const payload =
      type === "ACTIVITY"
        ? { type: "ACTIVITY", title: actTitle, description: actDesc }
        : { type: "ALERT", message: alertMsg };

    const res = await fetch("/api/admin/catalog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      setFeedback({
        type: "success",
        text: type === "ACTIVITY" ? "Discipline ajoutée !" : "Alerte publiée dans l'espace adhérents !",
      });
      if (type === "ACTIVITY") {
        setActTitle("");
        setActDesc("");
      }
      router.refresh();
    }
  }

  async function handleRemoveAlert() {
    const res = await fetch("/api/admin/catalog?type=ALERT", { method: "DELETE" });
    if (res.ok) {
      setAlertMsg("");
      setFeedback({ type: "success", text: "Bannière d'alerte retirée." });
      router.refresh();
    }
  }

  async function handleDeleteActivity(id: number) {
    await fetch(`/api/admin/catalog?type=ACTIVITY&id=${id}`, { method: "DELETE" });
    setFeedback({ type: "success", text: "Discipline supprimée." });
    router.refresh();
  }

  // --- PROFIL ADMIN ---
  const updateAvatarOnServer = async (newAvatarUrl: string | null) => {
    setAvatarLoading(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/profile", {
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
    setProfileLoading(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "profile", name: profileName, phone: profilePhone }),
      });
      const data = await res.json();
      if (!res.ok) setFeedback({ type: "error", text: data.error || "Erreur." });
      else {
        setFeedback({ type: "success", text: data.message });
        router.refresh();
      }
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
      const res = await fetch("/api/admin/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "password", currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) setFeedback({ type: "error", text: data.error || "Erreur." });
      else {
        setFeedback({ type: "success", text: data.message });
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
      }
    } finally {
      setPasswordLoading(false);
    }
  };

  // --- RECHERCHE + FILTRE ADHÉRENTS ---
  const memberCounts: Record<MemberFilter, number> = {
    all: members.length,
    active: 0,
    expiring: 0,
    expired: 0,
    blocked: 0,
  };
  for (const m of members) {
    for (const f of memberCategories(m, now)) memberCounts[f]++;
  }
  const q = normalizeSearch(memberSearch);
  const filteredMembers = members.filter((m) => {
    if (memberFilter !== "all" && !memberCategories(m, now).includes(memberFilter)) return false;
    if (!q) return true;
    return [m.name, m.email, m.matricule ?? "", m.phone ?? ""].some((v) => normalizeSearch(v).includes(q));
  });

  // --- PAGINATION (adhérents : 5 par page, plus lisible sur téléphone ; retour page 1 quand la recherche ou le filtre change) ---
  const pageMembres = usePagination(filteredMembers, 5, `${memberSearch}|${memberFilter}`);
  const pageCoachs = usePagination(coaches, 10);
  const pageAccueil = usePagination(receptionists, 10);

  // --- PLANNING : sur téléphone, un jour à la fois (aujourd'hui par défaut) ---
  const groupesPlanning = groupByDay(sessions);
  const { jourVisible, setJour } = useJourChoisi(groupesPlanning);

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white flex flex-col lg:flex-row">
      {/* SIDEBAR LATÉRALE MODERNE */}
      {/* Téléphone : barre compacte collée en haut (logo, compte, onglets qui défilent) */}
      <aside className="w-full lg:w-72 shrink-0 border-b lg:border-b-0 lg:border-r border-zinc-800/80 bg-zinc-950/95 flex flex-col justify-between p-3 max-lg:sticky max-lg:top-0 max-lg:z-40 max-lg:backdrop-blur-md lg:p-5">
        <div className="space-y-3 lg:space-y-8">
          <div className="flex items-center justify-between gap-3 px-1 lg:justify-start">
            <span className="lg:hidden"><Logo size="sm" /></span>
            <span className="hidden lg:inline-flex"><Logo /></span>
            <div className="flex items-center gap-2 lg:hidden">
              <span className="whitespace-nowrap rounded-full bg-amber-400/15 px-2.5 py-1 text-[11px] font-bold text-amber-400">
                Admin
              </span>
              <button
                type="button"
                onClick={() => {
                  setActiveTab("account");
                  setFeedback(null);
                }}
                aria-label="Mon compte"
                className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full border border-amber-400 bg-zinc-800"
              >
                {avatarPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={avatarPreview} alt="" className="h-full w-full object-cover" />
                ) : (
                  <span className="text-sm font-extrabold text-amber-400">{admin.name.charAt(0).toUpperCase()}</span>
                )}
              </button>
              <LogoutButton compact />
            </div>
          </div>

          <nav className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 [scrollbar-width:none] lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0 lg:pb-0">
            {[
              { id: "planning", label: "Planning & Cours", court: "Planning" },
              { id: "members", label: "Adhérents & Fair-Play", court: "Adhérents" },
              { id: "reports", label: "Rapports & Pointage", court: "Rapports" },
              { id: "staff", label: "Équipe (Coachs & Accueil)", court: "Équipe" },
              { id: "catalog", label: "Vitrine, Tarifs & Alertes", court: "Vitrine & tarifs" },
              { id: "account", label: "Mon Compte Admin", court: "Mon compte" },
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id as typeof activeTab);
                  setFeedback(null);
                }}
                className={`shrink-0 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-semibold transition-all duration-200 lg:flex lg:items-center lg:whitespace-normal lg:rounded-xl lg:px-4 lg:py-3.5 lg:text-left lg:text-sm ${
                  activeTab === item.id
                    ? "bg-amber-400 text-black shadow-lg shadow-amber-400/15"
                    : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white lg:bg-transparent lg:text-zinc-400"
                }`}
              >
                <span className="lg:hidden">{item.court}</span>
                <span className="hidden lg:inline">{item.label}</span>
              </button>
            ))}
            {/* Module ML : page à part (/admin/analytics, cahier des charges § 3.6) */}
            <Link
              href="/admin/analytics"
              className="shrink-0 whitespace-nowrap rounded-full border border-amber-400/40 px-3.5 py-2 text-xs font-semibold text-amber-400 transition-all duration-200 hover:bg-amber-400/10 lg:flex lg:items-center lg:rounded-xl lg:px-4 lg:py-3.5 lg:text-sm"
            >
              <span className="lg:hidden">Prédiction</span>
              <span className="hidden lg:inline">Prédiction fidélité</span>
            </Link>
          </nav>
        </div>

        <div className="hidden lg:block border-t border-zinc-800/80 pt-4">
          <div className="flex flex-col gap-3">
            <div className="px-2">
              <p className="text-xs text-zinc-500">Direction du Club</p>
              <p className="text-sm font-bold text-white truncate">{admin.name}</p>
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
                Administration · Original Fitness Club
              </span>
              <h1 className="text-base sm:text-lg font-bold text-white">
                {activeTab === "planning"
                  ? "Pilotage du Planning Hebdomadaire"
                  : activeTab === "reports"
                  ? "Statistiques d'Émargement, Exports & Pointage"
                  : activeTab === "members"
                  ? "Gestion des Adhérents, Caisse & Fair-Play"
                  : activeTab === "staff"
                  ? "Gestion de l'Équipe (Coachs & Réceptionnistes)"
                  : activeTab === "catalog"
                  ? "Vitrine Publique, Tarifs, Horaires & Alertes"
                  : "Mon Compte Administrateur"}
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
                title="Mon Compte Admin"
                className="group flex items-center gap-3 rounded-full border border-zinc-800 bg-zinc-900/80 p-1 sm:py-1 sm:pl-1.5 sm:pr-3.5 hover:border-amber-400/60 transition"
              >
                <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-amber-400 bg-zinc-800 flex items-center justify-center">
                  {avatarPreview ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={avatarPreview} alt={admin.name} className="h-full w-full object-cover" />
                  ) : (
                    <span className="text-sm font-extrabold text-amber-400">
                      {admin.name.charAt(0).toUpperCase()}
                    </span>
                  )}
                </div>
                <div className="hidden sm:block text-left">
                  <p className="text-xs font-bold text-white group-hover:text-amber-400 transition leading-tight">
                    {admin.name}
                  </p>
                  <p className="text-[10px] text-amber-400 leading-tight">Administrateur</p>
                </div>
              </button>

            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-5 sm:space-y-8 sm:px-6 sm:py-8">
          {/* KPIs Globaux */}
          {/* Téléphone : 4 petits chiffres sur une ligne, seulement dans l'onglet Planning */}
          <div className={`${activeTab === "planning" ? "grid" : "hidden lg:grid"} grid-cols-4 gap-2 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4`}>
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-2.5 sm:rounded-2xl sm:p-5">
              <p className="text-[10px] uppercase leading-tight tracking-wider text-zinc-400 sm:text-xs">
                <span className="sm:hidden">Coachs</span>
                <span className="hidden sm:inline">Équipe Active</span>
              </p>
              <p className="mt-1 text-base font-extrabold text-amber-400 sm:text-2xl">
                {coaches.length}
                <span className="hidden sm:inline">
                  {" "}<span className="text-xs font-normal text-zinc-400">coachs</span> · {receptionists.length}{" "}
                  <span className="text-xs font-normal text-zinc-400">accueil</span>
                </span>
              </p>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-2.5 sm:rounded-2xl sm:p-5">
              <p className="text-[10px] uppercase leading-tight tracking-wider text-zinc-400 sm:text-xs">
                <span className="sm:hidden">Cours</span>
                <span className="hidden sm:inline">Cours Collectifs</span>
              </p>
              <p className="mt-1 text-base font-extrabold text-white sm:text-2xl">{sessions.length}</p>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-2.5 sm:rounded-2xl sm:p-5">
              <p className="text-[10px] uppercase leading-tight tracking-wider text-zinc-400 sm:text-xs">
                <span className="sm:hidden">Actifs</span>
                <span className="hidden sm:inline">Adhérents Actifs</span>
              </p>
              <p className="mt-1 text-base font-extrabold text-emerald-400 sm:text-2xl">
                {activeSubscriptions}
                <span className="text-xs font-normal text-zinc-400">/{members.length}</span>
              </p>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-2.5 sm:rounded-2xl sm:p-5">
              <p className="text-[10px] uppercase leading-tight tracking-wider text-zinc-400 sm:text-xs">
                <span className="sm:hidden">Recettes</span>
                <span className="hidden sm:inline">Recettes Totales</span>
              </p>
              <p className="mt-1 whitespace-nowrap text-base font-extrabold text-amber-400 sm:text-2xl">
                {totalRevenue}
                <span className="text-xs font-normal sm:text-2xl sm:font-extrabold"> DT</span>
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
          {/* ONGLET 1 : PLANNING HEBDOMADAIRE (SANS DATE FIXE)               */}
          {/* =============================================================== */}
          {activeTab === "planning" && (
            <div className="space-y-6 sm:space-y-8">
              <Repliable label="Programmer un cours" forceOuvert={editingSessionId !== null}>
              <form
                onSubmit={handleSaveSession}
                className={`space-y-4 rounded-2xl border p-4 sm:p-6 ${
                  editingSessionId !== null
                    ? "border-amber-400/60 bg-amber-400/5"
                    : "border-zinc-800 bg-zinc-900/60"
                }`}
              >
                <h2 className="text-lg font-bold text-amber-400">
                  {editingSessionId !== null
                    ? "Modifier le Cours Collectif"
                    : "Programmer un Cours Collectif Hebdomadaire"}
                </h2>
                <p className="text-xs text-zinc-400">
                  Choisissez le jour de la semaine et la plage horaire (se répète automatiquement chaque
                  semaine en temps réel).
                </p>

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                  <div className="lg:col-span-2">
                    <label className="block text-xs text-zinc-400 mb-1">Discipline / Cours</label>
                    <input
                      type="text"
                      placeholder="Ex: AFRO DANCE, CROSS TRAINING..."
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      required
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">Jour de la semaine</label>
                    <select
                      value={dayOfWeek}
                      onChange={(e) => setDayOfWeek(e.target.value)}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                    >
                      {["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"].map(
                        (j) => (
                          <option key={j} value={j}>
                            {j}
                          </option>
                        )
                      )}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">Heure Début</label>
                    <input
                      type="time"
                      value={startHour}
                      onChange={(e) => setStartHour(e.target.value)}
                      required
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">Heure Fin</label>
                    <input
                      type="time"
                      value={endHour}
                      onChange={(e) => setEndHour(e.target.value)}
                      required
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">Coach assigné</label>
                    <select
                      value={coachId}
                      onChange={(e) => setCoachId(Number(e.target.value))}
                      required
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                    >
                      <option value={0}>-- Choisir un Coach --</option>
                      {coaches.map((c) => (
                        <option key={c.id} value={c.id}>
                          Coach {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">Capacité maximale</label>
                    <input
                      type="number"
                      min={1}
                      value={capacity}
                      onChange={(e) => setCapacity(Number(e.target.value))}
                      required
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                    />
                  </div>

                  <div className="flex items-end gap-2">
                    <button
                      type="submit"
                      disabled={coaches.length === 0 || !coachId}
                      className="w-full rounded-lg bg-amber-400 py-2.5 text-sm font-bold text-black hover:bg-amber-300 transition disabled:opacity-40"
                    >
                      {editingSessionId !== null ? "Enregistrer" : "+ Ajouter au Planning"}
                    </button>
                    {editingSessionId !== null && (
                      <button
                        type="button"
                        onClick={resetSessionForm}
                        className="rounded-lg border border-zinc-700 px-4 py-2.5 text-sm font-semibold text-zinc-300 hover:border-zinc-500"
                      >
                        Annuler
                      </button>
                    )}
                  </div>
                </div>
              </form>
              </Repliable>

              {/* Liste des cours temps réel */}
              <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
                <h2 className="text-lg font-bold text-amber-400">
                  Planning Hebdomadaire ({sessions.length} cours)
                </h2>
                {sessions.length === 0 ? (
                  <p className="mt-4 text-sm text-zinc-500">Aucun cours programmé.</p>
                ) : (
                  <>
                  {/* Téléphone : choix du jour */}
                  <ChoixJour groupes={groupesPlanning} jourVisible={jourVisible} setJour={setJour} />
                  <div className="mt-3 grid items-start gap-4 sm:mt-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {/* Planning par jour : une colonne par jour (côte à côte) ; sur téléphone, le jour choisi */}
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
                                className={`flex flex-col justify-between rounded-xl border p-4 gap-3 ${
                                  editingSessionId === s.id
                                    ? "border-amber-400/60 bg-amber-400/5"
                                    : "border-zinc-800 bg-zinc-950/80"
                                }`}
                              >
                                <div>
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                      <span className="text-xs font-bold uppercase text-amber-400">
                                        {sched.timeRange}
                                      </span>
                                      {sched.isOngoing && s.status === "SCHEDULED" && (
                                        <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                                          EN COURS
                                        </span>
                                      )}
                                    </div>
                                    <span
                                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                        s.status === "CANCELLED"
                                          ? "bg-red-500/20 text-red-400"
                                          : "bg-emerald-500/20 text-emerald-300"
                                      }`}
                                    >
                                      {s.status === "CANCELLED" ? "Annulé" : "Actif"}
                                    </span>
                                  </div>
                                  <p className="mt-1 text-base font-bold text-white">{s.title}</p>
                                  <p className="text-xs text-zinc-400">
                                    Coach {s.coach.name}
                                  </p>
                                  <p className="mt-1 text-xs text-zinc-300">
                                    Inscrits : {s.confirmedCount} / {s.capacity}
                                  </p>
                                </div>

                                {/* 2 colonnes : Modifier | Supprimer, puis Annuler/Réactiver sur toute la largeur */}
                                <div className="grid grid-cols-2 gap-2 border-t border-zinc-800/80 pt-2">
                                  <button
                                    onClick={() => startEditSession(s)}
                                    className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs font-semibold text-zinc-200 hover:border-amber-400 hover:text-amber-300"
                                  >
                                    Modifier
                                  </button>
                                  <button
                                    onClick={() => handleDeleteSession(s.id)}
                                    className="rounded-lg border border-red-500/40 bg-red-500/10 px-2 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/20"
                                  >
                                    Supprimer
                                  </button>
                                  <button
                                    onClick={() => handleToggleSessionStatus(s.id, s.status)}
                                    className="col-span-2 rounded-lg border border-amber-400/40 bg-amber-400/10 px-2 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-400/20"
                                  >
                                    {s.status === "CANCELLED" ? "Réactiver" : "Annuler séance"}
                                  </button>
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
            </div>
          )}

          {/* =============================================================== */}
          {/* ONGLET 2 : ADHÉRENTS, CAISSE & FAIR-PLAY                        */}
          {/* =============================================================== */}
          {/* =============================================================== */}
          {/* ONGLET RAPPORTS : STATISTIQUES, EXPORTS EXCEL & POINTAGE EN DIRECT */}
          {/* =============================================================== */}
          {activeTab === "reports" && (
            <div className="space-y-8">
              <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
                <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 sm:p-5">
                  <p className="text-xs uppercase tracking-wider text-zinc-400">
                    Taux de présence ({reports.periodDays} j)
                  </p>
                  <p className="mt-1 text-2xl font-extrabold text-emerald-400">
                    {reports.attendanceRate === null ? "—" : `${reports.attendanceRate} %`}
                  </p>
                  <p className="text-xs text-zinc-500">
                    {reports.totalPresent} présences · {reports.totalAbsent} absences
                  </p>
                </div>
                <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 sm:p-5">
                  <p className="text-xs uppercase tracking-wider text-zinc-400">Présences aujourd&apos;hui</p>
                  <p className="mt-1 text-2xl font-extrabold text-white">{reports.scansToday}</p>
                  <p className="text-xs text-zinc-500">scans QR + pointages manuels</p>
                </div>
                <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 sm:p-5">
                  <p className="text-xs uppercase tracking-wider text-zinc-400">Recettes du mois</p>
                  <p className="mt-1 text-2xl font-extrabold text-amber-400">{reports.monthRevenue} DT</p>
                  <p className="text-xs text-zinc-500">{reports.activeMembers} adhérents actifs</p>
                </div>
                <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 sm:p-5">
                  <p className="text-xs uppercase tracking-wider text-zinc-400">Suspensions Fair-Play</p>
                  <p className="mt-1 text-2xl font-extrabold text-red-300">{reports.blockedMembers}</p>
                  <p className="text-xs text-zinc-500">adhérents bloqués en ce moment</p>
                </div>
              </div>

              <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-lg font-bold text-amber-400">Exports Excel (.xlsx)</h2>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { type: "attendance", label: "Registre des présences" },
                      { type: "members", label: "Adhérents" },
                      { type: "transactions", label: "Encaissements" },
                    ].map((e) => (
                      <a
                        key={e.type}
                        href={`/api/admin/export?type=${e.type}`}
                        className="rounded-lg bg-amber-400 px-4 py-2 text-xs font-bold text-black hover:bg-amber-300"
                      >
                        ⬇ {e.label}
                      </a>
                    ))}
                  </div>
                </div>

                <h3 className="mt-6 text-sm font-bold text-white">
                  Émargement par cours ({reports.periodDays} derniers jours)
                </h3>
                {reports.perCourse.length === 0 ? (
                  <p className="mt-2 text-sm text-zinc-500">Aucune séance clôturée sur la période.</p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-zinc-800 uppercase text-zinc-400">
                          <th className="px-3 py-2">Cours</th>
                          <th className="px-3 py-2">Présents</th>
                          <th className="px-3 py-2">Absents</th>
                          <th className="px-3 py-2">Taux de présence</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/60">
                        {reports.perCourse.map((c) => (
                          <tr key={c.sessionId}>
                            <td className="px-3 py-2 font-semibold text-white">{c.title}</td>
                            <td className="px-3 py-2 text-emerald-300">{c.present}</td>
                            <td className="px-3 py-2 text-red-300">{c.absent}</td>
                            <td className="px-3 py-2">
                              <div className="flex items-center gap-2">
                                <div className="h-1.5 w-24 rounded-full bg-zinc-800">
                                  <div
                                    className="h-1.5 rounded-full bg-emerald-400"
                                    style={{ width: `${c.rate}%` }}
                                  />
                                </div>
                                <span className="text-zinc-300">{c.rate} %</span>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Même supervision en direct que la réception */}
              <AttendanceSupervision />
            </div>
          )}

          {activeTab === "members" && (
            <div className="space-y-6 sm:space-y-8">
              <Repliable label="Inscrire un adhérent">
              <form
                onSubmit={handleCreateMember}
                className="space-y-4 rounded-2xl border border-amber-400/40 bg-zinc-900/60 p-4 sm:p-6"
              >
                <h2 className="text-lg font-bold text-amber-400">
                  Caisse · Inscrire un Nouvel Adhérent
                </h2>
                <div className="grid gap-3 sm:grid-cols-3">
                  <input
                    type="text"
                    placeholder="Nom complet"
                    value={memName}
                    onChange={(e) => setMemName(e.target.value)}
                    required
                    className="rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-sm"
                  />
                  <input
                    type="email"
                    placeholder="Email du client"
                    value={memEmail}
                    onChange={(e) => setMemEmail(e.target.value)}
                    required
                    className="rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-sm"
                  />
                  <input
                    type="text"
                    placeholder="Téléphone"
                    value={memPhone}
                    onChange={(e) => setMemPhone(e.target.value)}
                    className="rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-sm"
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-4">
                  <input
                    type="text"
                    placeholder="Matricule"
                    value={memMatricule}
                    onChange={(e) => {
                      setMemMatricule(e.target.value);
                      setMemPassword(e.target.value);
                    }}
                    required
                    className="rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-sm"
                  />
                  <input
                    type="text"
                    placeholder="Mot de passe initial"
                    value={memPassword}
                    onChange={(e) => setMemPassword(e.target.value)}
                    required
                    className="rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-sm"
                  />
                  <select
                    value={memPlanId}
                    onChange={(e) => setMemPlanId(e.target.value)}
                    required
                    className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm sm:col-span-2"
                  >
                    {pricingPlans.length === 0 && <option value="">Aucune formule : ajoutez-en dans Catalogue</option>}
                    {pricingPlans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — {p.price}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  className="w-full rounded-lg bg-amber-400 py-2.5 text-sm font-bold text-black hover:bg-amber-300 transition"
                >
                  + Encaisser &amp; Créer le Compte Adhérent
                </button>
              </form>
              </Repliable>

              <div className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <h2 className="text-lg font-bold text-amber-400">
                    Répertoire Adhérents ({members.length})
                  </h2>
                  <div className="relative w-full sm:w-80">
                    <input
                      type="search"
                      placeholder="🔍 Nom, matricule, email ou téléphone..."
                      value={memberSearch}
                      onChange={(e) => setMemberSearch(e.target.value)}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 pr-8 text-xs text-white focus:border-amber-400 focus:outline-none"
                    />
                    {memberSearch && (
                      <button
                        type="button"
                        onClick={() => setMemberSearch("")}
                        aria-label="Effacer la recherche"
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </div>

                {/* Filtres rapides par statut, avec le nombre d'adhérents dans chaque catégorie */}
                <div className="flex flex-wrap gap-2">
                  {MEMBER_FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setMemberFilter(f.id)}
                      className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                        memberFilter === f.id
                          ? "bg-amber-400 text-black"
                          : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                      }`}
                    >
                      {f.label} ({memberCounts[f.id]})
                    </button>
                  ))}
                </div>

                <p className="text-xs text-zinc-500">
                  {filteredMembers.length} résultat{filteredMembers.length > 1 ? "s" : ""}
                </p>

                <div className="space-y-2.5">
                  {filteredMembers.length === 0 && (
                    <p className="rounded-xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
                      Aucun adhérent ne correspond à la recherche.
                    </p>
                  )}
                  {pageMembres.elements.map((m) => {
                    const isActive = m.subscriptionEnd && new Date(m.subscriptionEnd) >= now;
                    const isBlocked =
                      m.fairPlayBlockedUntil && new Date(m.fairPlayBlockedUntil) > now;
                    return (
                      <div
                        key={m.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/80 p-3 sm:p-4"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white">
                            {m.name}{" "}
                            <span className="font-mono text-xs text-amber-400">
                              ({m.matricule || `MEM-${m.id}`})
                            </span>
                          </p>
                          <p className="text-xs text-zinc-400">
                            {m.email} {m.phone ? `· ${m.phone}` : ""}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                            <span className={isActive ? "text-emerald-400 font-semibold" : "text-red-400 font-semibold"}>
                              {isActive
                                ? `Actif jusqu'au ${new Date(m.subscriptionEnd!).toLocaleDateString("fr-FR", { timeZone: "Africa/Tunis" })}`
                                : "Abonnement expiré"}
                            </span>
                            <span className="text-zinc-500">·</span>
                            <span className="text-zinc-400">Absences : {m.absencesCount}/3</span>
                            {isBlocked && (
                              <span className="rounded-full bg-red-500/20 px-2 py-0.5 text-[11px] font-bold text-red-300">
                                Bloqué Fair-Play
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                          {isBlocked && (
                            <button
                              onClick={() => handleUnblockFairPlay(m.id)}
                              className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-black hover:bg-emerald-400"
                            >
                              Débloquer Fair-Play
                            </button>
                          )}
                          <ResetPasswordButton userId={m.id} userName={m.name} />
                          {/* Renouvellement : formule du catalogue (prix toujours à jour) — sur sa propre ligne au téléphone */}
                          <div className="flex w-full items-center gap-2 sm:w-auto">
                          <select
                            value={renewPlans[m.id] ?? pricingPlans[0]?.id?.toString() ?? ""}
                            onChange={(e) => setRenewPlans((prev) => ({ ...prev, [m.id]: e.target.value }))}
                            aria-label={`Formule de renouvellement pour ${m.name}`}
                            className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-xs text-white focus:border-amber-400 focus:outline-none sm:flex-none"
                          >
                            {pricingPlans.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} ({p.price})
                              </option>
                            ))}
                          </select>
                          <button
                            onClick={() => handleRenewMember(m.id)}
                            disabled={pricingPlans.length === 0}
                            className="rounded-lg bg-zinc-800 px-3 py-1.5 text-xs font-bold text-amber-400 hover:bg-amber-400 hover:text-black transition disabled:opacity-40"
                          >
                            Renouveler
                          </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <Pagination {...pageMembres} />
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* ONGLET 3 : ÉQUIPE (COACHS & RÉCEPTIONNISTES)                    */}
          {/* =============================================================== */}
          {activeTab === "staff" && (
            <div className="space-y-6 sm:space-y-8">
              <Repliable label="Ajouter un membre du personnel">
              <form
                onSubmit={handleAddStaff}
                className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6"
              >
                <h2 className="text-lg font-bold text-amber-400">
                  Recruter / Ajouter un Membre du Personnel
                </h2>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <select
                    value={staffRole}
                    onChange={(e) => {
                      const r = e.target.value as "COACH" | "RECEPTIONIST";
                      setStaffRole(r);
                      setStaffPassword(r === "COACH" ? "Coach1234!" : "Rec1234!");
                    }}
                    className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm font-semibold text-amber-400"
                  >
                    <option value="COACH">Rôle : Coach</option>
                    <option value="RECEPTIONIST">Rôle : Réceptionniste</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Nom complet"
                    value={staffName}
                    onChange={(e) => setStaffName(e.target.value)}
                    required
                    className="rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-sm"
                  />
                  <input
                    type="email"
                    placeholder="Email professionnel"
                    value={staffEmail}
                    onChange={(e) => setStaffEmail(e.target.value)}
                    required
                    className="rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-sm"
                  />
                  <input
                    type="text"
                    placeholder="Téléphone"
                    value={staffPhone}
                    onChange={(e) => setStaffPhone(e.target.value)}
                    className="rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-sm"
                  />
                  <input
                    type="text"
                    placeholder="Mot de passe initial"
                    value={staffPassword}
                    onChange={(e) => setStaffPassword(e.target.value)}
                    required
                    className="rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full rounded-lg bg-amber-400 py-2.5 text-sm font-bold text-black hover:bg-amber-300 transition"
                >
                  + Créer le compte {staffRole === "COACH" ? "Coach" : "Réceptionniste"}
                </button>
              </form>
              </Repliable>

              <div className="grid gap-6 lg:grid-cols-2">
                {/* Liste Coachs */}
                <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6 space-y-3">
                  <h3 className="text-lg font-bold text-amber-400">Coachs ({coaches.length})</h3>
                  {pageCoachs.elements.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3"
                    >
                      <div>
                        <p className="text-sm font-bold text-white">Coach {c.name}</p>
                        <p className="text-xs text-zinc-400">
                          {c.email} {c.phone ? `· ${c.phone}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <ResetPasswordButton userId={c.id} userName={`Coach ${c.name}`} />
                        <button
                          onClick={() => handleDeleteStaff(c.id)}
                          className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs text-red-300 hover:bg-red-500/20"
                        >
                          Supprimer
                        </button>
                      </div>
                    </div>
                  ))}
                  <Pagination {...pageCoachs} />
                </section>

                {/* Liste Réceptionnistes */}
                <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6 space-y-3">
                  <h3 className="text-lg font-bold text-amber-400">
                    Réceptionnistes ({receptionists.length})
                  </h3>
                  {receptionists.length === 0 ? (
                    <p className="text-sm text-zinc-500">Aucun compte réceptionniste créé.</p>
                  ) : (
                    pageAccueil.elements.map((r) => (
                      <div
                        key={r.id}
                        className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3"
                      >
                        <div>
                          <p className="text-sm font-bold text-white">{r.name}</p>
                          <p className="text-xs text-zinc-400">
                            {r.email} {r.phone ? `· ${r.phone}` : ""}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <ResetPasswordButton userId={r.id} userName={r.name} />
                          <button
                            onClick={() => handleDeleteStaff(r.id)}
                            className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs text-red-300 hover:bg-red-500/20"
                          >
                            Supprimer
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                  <Pagination {...pageAccueil} />
                </section>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* ONGLET 4 : VITRINE, TARIFS, HORAIRES & ALERTES                  */}
          {/* =============================================================== */}
          {activeTab === "catalog" && (
            <div className="space-y-8">
              {/* Bannière Alerte Globale */}
              <form
                onSubmit={(e) => handleAddCatalog(e, "ALERT")}
                className="space-y-3 rounded-2xl border border-amber-400/40 bg-zinc-900/60 p-6"
              >
                <h2 className="text-lg font-bold text-amber-400">
                  Bannière d&apos;Alerte (Espace Adhérents)
                </h2>
                <div className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="text"
                    placeholder="Ex: Horaires spéciaux Ramadan dès demain !"
                    value={alertMsg}
                    onChange={(e) => setAlertMsg(e.target.value)}
                    required
                    className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-sm"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-amber-400 px-6 py-2.5 text-sm font-bold text-black hover:bg-amber-300"
                  >
                    Publier l&apos;alerte
                  </button>
                  {currentAlert && (
                    <button
                      type="button"
                      onClick={handleRemoveAlert}
                      className="rounded-lg border border-red-500/40 bg-red-500/10 px-5 py-2.5 text-sm font-semibold text-red-300 hover:bg-red-500/20"
                    >
                      Retirer
                    </button>
                  )}
                </div>
              </form>

              <div className="grid gap-8 lg:grid-cols-2">
                {/* Tarifs */}
                <div className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
                  <h2 className="text-lg font-bold text-amber-400">
                    {editingPlanId !== null ? "Modifier la Formule" : "Formules Tarifaires"}
                  </h2>
                  <form onSubmit={handleSavePricing} className="space-y-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <input
                        type="text"
                        placeholder="Formule (ex: Mensuel)"
                        value={planName}
                        onChange={(e) => setPlanName(e.target.value)}
                        required
                        className="rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-sm"
                      />
                      <input
                        type="text"
                        placeholder="Prix (ex: 85 DT / mois)"
                        value={planPrice}
                        onChange={(e) => setPlanPrice(e.target.value)}
                        required
                        className="rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-sm"
                      />
                    </div>
                    <input
                      type="text"
                      placeholder="Description"
                      value={planDesc}
                      onChange={(e) => setPlanDesc(e.target.value)}
                      required
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-sm"
                    />
                    <label className="flex items-center gap-2 text-xs text-zinc-300">
                      <input
                        type="checkbox"
                        checked={planPopular}
                        onChange={(e) => setPlanPopular(e.target.checked)}
                        className="accent-amber-400"
                      />
                      Mettre en avant (Badge &quot;Populaire&quot;)
                    </label>
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        className="flex-1 rounded-lg bg-amber-400 py-2 text-sm font-bold text-black hover:bg-amber-300"
                      >
                        {editingPlanId !== null ? "Enregistrer les modifications" : "+ Ajouter ce Tarif"}
                      </button>
                      {editingPlanId !== null && (
                        <button
                          type="button"
                          onClick={resetPricingForm}
                          className="rounded-lg border border-zinc-700 px-4 py-2 text-sm font-semibold text-zinc-300 hover:border-zinc-500"
                        >
                          Annuler
                        </button>
                      )}
                    </div>
                  </form>

                  <div className="space-y-2 pt-2">
                    {pricingPlans.map((p) => (
                      <div
                        key={p.id}
                        className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 ${
                          editingPlanId === p.id
                            ? "border-amber-400/60 bg-amber-400/5"
                            : "border-zinc-800 bg-zinc-950"
                        }`}
                      >
                        <div>
                          <span className="font-bold text-white">{p.name}</span>{" "}
                          <span className="text-xs font-bold text-amber-400">({p.price})</span>
                          {p.popular && (
                            <span className="ml-2 rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-black text-black">
                              Populaire
                            </span>
                          )}
                          <p className="text-xs text-zinc-400">{p.description}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-3">
                          <button
                            onClick={() => startEditPricing(p)}
                            className="text-xs text-amber-400 hover:underline"
                          >
                            Modifier
                          </button>
                          <button
                            onClick={() => handleDeletePricing(p.id)}
                            className="text-xs text-red-400 hover:underline"
                          >
                            Supprimer
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Horaires d'ouverture */}
                <div className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
                  <h2 className="text-lg font-bold text-amber-400">Horaires d&apos;Ouverture</h2>
                  <div className="space-y-2.5">
                    {openingHours.map((h) => (
                      <div
                        key={h.id}
                        className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 p-3"
                      >
                        <span className="min-w-[130px] text-xs font-bold text-white">{h.days} :</span>
                        <input
                          type="text"
                          value={editingHours[h.id] ?? h.hours}
                          onChange={(e) =>
                            setEditingHours({ ...editingHours, [h.id]: e.target.value })
                          }
                          className="flex-1 rounded border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-amber-400"
                        />
                        <button
                          onClick={() => handleUpdateHour(h)}
                          className="rounded bg-amber-400 px-3 py-1.5 text-xs font-bold text-black"
                        >
                          OK
                        </button>
                        <button
                          onClick={() => handleDeleteHour(h.id)}
                          className="rounded border border-red-900/50 px-2 py-1.5 text-xs text-red-400"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>

                  <form onSubmit={handleAddHour} className="grid gap-2 pt-2 sm:grid-cols-3">
                    <input
                      type="text"
                      placeholder="Jours"
                      value={newDays}
                      onChange={(e) => setNewDays(e.target.value)}
                      required
                      className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs"
                    />
                    <input
                      type="text"
                      placeholder="Heures"
                      value={newHours}
                      onChange={(e) => setNewHours(e.target.value)}
                      required
                      className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs"
                    />
                    <button
                      type="submit"
                      className="rounded-lg border border-amber-400 py-2 text-xs font-bold text-amber-400 hover:bg-amber-400 hover:text-black"
                    >
                      + Ajouter
                    </button>
                  </form>
                </div>
              </div>

              {/* Disciplines Vitrine */}
              <div className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6">
                <h2 className="text-lg font-bold text-amber-400">
                  Disciplines &amp; Activités (Vitrine)
                </h2>
                <form
                  onSubmit={(e) => handleAddCatalog(e, "ACTIVITY")}
                  className="grid gap-3 sm:grid-cols-3"
                >
                  <input
                    type="text"
                    placeholder="Titre (ex: AFRO DANCE)"
                    value={actTitle}
                    onChange={(e) => setActTitle(e.target.value)}
                    required
                    className="rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-sm"
                  />
                  <input
                    type="text"
                    placeholder="Description courte"
                    value={actDesc}
                    onChange={(e) => setActDesc(e.target.value)}
                    required
                    className="rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-sm"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-amber-400 py-2.5 text-sm font-bold text-black hover:bg-amber-300"
                  >
                    + Publier la Discipline
                  </button>
                </form>

                {activities.length > 0 && (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 pt-2">
                    {activities.map((a) => (
                      <div
                        key={a.id}
                        className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 p-3.5"
                      >
                        <div>
                          <p className="text-sm font-bold text-white">{a.title}</p>
                          <p className="text-xs text-zinc-400">{a.description}</p>
                        </div>
                        <button
                          onClick={() => handleDeleteActivity(a.id)}
                          className="text-xs text-red-400 hover:underline"
                        >
                          Supprimer
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* ONGLET 5 : MON COMPTE ADMIN                                     */}
          {/* =============================================================== */}
          {activeTab === "account" && (
            <div className="space-y-8">
              <section className="rounded-2xl border border-amber-400/40 bg-gradient-to-br from-zinc-900 via-zinc-950 to-black p-6 shadow-xl">
                <div className="flex flex-col items-center gap-6 sm:flex-row text-center sm:text-left">
                  <div className="relative group">
                    <div className="h-28 w-28 shrink-0 overflow-hidden rounded-full border-2 border-amber-400 bg-zinc-800 flex items-center justify-center shadow-lg">
                      {avatarPreview ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={avatarPreview} alt={admin.name} className="h-full w-full object-cover" />
                      ) : (
                        <span className="text-4xl font-extrabold text-amber-400">
                          {admin.name.charAt(0).toUpperCase()}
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
                      Direction · Original Fitness Club
                    </span>
                    <h2 className="text-2xl font-extrabold text-white">{admin.name}</h2>
                    <p className="text-sm text-zinc-400">{admin.email}</p>
                    {admin.phone && <p className="text-sm text-zinc-400">Tél : {admin.phone}</p>}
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
                        value={admin.email}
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