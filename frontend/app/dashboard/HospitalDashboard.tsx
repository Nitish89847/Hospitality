"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";
const BASE = `${API_URL}/api/insurance/hospital`;
const CURRENCY = "INR";
const LOCALE = "en-IN";

type Tab = "overview" | "packages" | "preauths";

type Stats = {
  name: string;
  accreditations: string;
  is_verified: boolean;
  beds: {
    total: number;
    occupied: number;
    percent: number;
    icu_total: number;
    icu_occupied: number;
    icu_percent: number;
    general_total: number;
    general_occupied: number;
  };
  pending_preauths: {
    count: number;
    estimated: number;
    avg_turnaround_minutes: number | null;
  };
  approved_claims_mtd: {
    value: number;
    change: number | null;
    clean_claim_rate: number | null;
  };
  packages: {
    active: number;
    cashless: number;
    networks: number;
  };
};

type PreAuth = {
  id: number;
  patient: string | number;
  patient_name?: string;
  insurer: string | number;
  insurer_name?: string;
  plan: string | number;
  plan_name?: string;
  procedure: string;
  description?: string;
  insurer_status?: string;
  documents?: { id: number; doc_type: string; url: string }[];
  estimated_amount: number;
  approved_amount: number | null;
  status: string;
  requested_at: string;
};

type Pkg = {
  id: number;
  name: string;
  description: string;
  price: string;
  is_active: boolean;
  cashless_enabled: boolean;
  specialty?: string;
  stay_days?: number | null;
  room_class?: string;
  inclusions?: string;
};

const SPECIALTIES = [
  "Cardiology",
  "Neurology",
  "Orthopedics",
  "Pediatrics",
  "Obstetrics",
  "Gynecology",
  "Oncology",
  "Ophthalmology",
  "Dermatology",
  "Psychiatry",
  "ENT",
  "Gastroenterology",
  "Nephrology",
  "Pulmonology",
  "Rheumatology",
  "Endocrinology",
  "Urology",
];

const ROOM_CLASSES = [
  "General Ward",
  "Semi-Private (2-bed)",
  "Private (Single Occupancy)",
  "Deluxe / Super Deluxe",
  "Suite",
  "ICU",
  "HDU",
  "NICU",
  "PICU",
  "CCU",
  "Day Care",
];

const DOC_LABELS: Record<string, string> = {
  bill: "Hospital bill",
  discharge: "Discharge summary",
  reports: "Prescription / reports",
  id: "ID proof",
  other: "Other document",
};

const STATUS_STYLE: Record<string, string> = {
  pending: "bg-amber-50 text-amber-800 border-amber-200",
  approved: "bg-emerald-50 text-emerald-700 border-emerald-200",
  rejected: "bg-rose-50 text-rose-700 border-rose-200",
};

const INPUT_CLS =
  "mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none focus:ring-4 focus:ring-teal-500/15 transition";

const money = (v: number) =>
  new Intl.NumberFormat(LOCALE, {
    style: "currency",
    currency: CURRENCY,
    maximumFractionDigits: 0,
  }).format(v);

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(LOCALE, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function parseDocMeta(url: string) {
  try {
    const raw = decodeURIComponent(
      url.split("?")[0].split("/").pop() || "document"
    );
    const ext = (raw.split(".").pop() || "").toUpperCase();
    // Strip Django's random 7-char suffix like _6Wq6caJ
    const filename = raw
      .replace(/_[A-Za-z0-9]{7}(?=\.[^.]+$)/, "")
      .replace(/_/g, " ");
    return {
      filename,
      ext: ext || "FILE",
      isPdf: ext === "PDF",
    };
  } catch {
    return { filename: "Document", ext: "FILE", isPdf: false };
  }
}

function splitInclusions(raw?: string) {
  if (!raw) return [];
  return raw
    .split(/[,\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function headers(): HeadersInit {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${sessionStorage.getItem("access_token")}`,
  };
}

function errText(data: Record<string, unknown>, fallback: string) {
  if (typeof data?.detail === "string") return data.detail;
  const first = data && Object.values(data)[0];
  if (Array.isArray(first)) return first.join(" ");
  if (typeof first === "string") return first;
  return fallback;
}

function ToggleSwitch({
  checked,
  label,
  onChange,
  accent = "teal",
}: {
  checked: boolean;
  label: string;
  onChange: () => void;
  accent?: "teal" | "sky";
}) {
  const onBg = accent === "sky" ? "bg-sky-600" : "bg-teal-600";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onChange}
      className="inline-flex items-center gap-2.5 text-xs font-semibold text-slate-700 hover:text-slate-900 select-none"
    >
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          checked ? onBg : "bg-slate-300"
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
            checked ? "translate-x-[18px]" : "translate-x-[3px]"
          }`}
        />
      </span>
      <span>{label}</span>
    </button>
  );
}

const NAV_ITEMS: { id: Tab; label: string; icon: React.ReactNode }[] = [
  {
    id: "overview",
    label: "Overview",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5 shrink-0">
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </svg>
    ),
  },
  {
    id: "packages",
    label: "Care packages",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5 shrink-0">
        <path strokeLinecap="round" strokeLinejoin="round" d="M21 8.5V17a2 2 0 0 1-1.1 1.8l-7 3.5a2 2 0 0 1-1.8 0l-7-3.5A2 2 0 0 1 3 17V8.5m18 0L12 13 3 8.5m18 0L12 4 3 8.5" />
      </svg>
    ),
  },
  {
    id: "preauths",
    label: "Pre-authorization requests",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5 shrink-0">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
        <rect x="9" y="3" width="6" height="4" rx="1" />
        <path strokeLinecap="round" strokeLinejoin="round" d="m9 14 2 2 4-4" />
      </svg>
    ),
  },
];

export default function HospitalDashboard() {
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<Tab>("overview");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [stats, setStats] = useState<Stats | null>(null);
  const [preauths, setPreauths] = useState<PreAuth[]>([]);
  const [packages, setPackages] = useState<Pkg[]>([]);
  const [filter, setFilter] = useState<"pending" | "all">("pending");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);

  // Rename hospital modal
  const [showRename, setShowRename] = useState(false);
  const [newName, setNewName] = useState("");
  const [renameError, setRenameError] = useState("");
  const [renameSaving, setRenameSaving] = useState(false);

  // Reject pre-auth modal
  const [rejectTarget, setRejectTarget] = useState<PreAuth | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [rejectError, setRejectError] = useState("");

  // New care package modal
  const [showPkg, setShowPkg] = useState(false);
  const [pName, setPName] = useState("");
  const [pPrice, setPPrice] = useState("");
  const [pCashless, setPCashless] = useState(true);
  const [pSpecialty, setPSpecialty] = useState("");
  const [pDays, setPDays] = useState("");
  const [pRoom, setPRoom] = useState("");
  const [pInclusions, setPInclusions] = useState("");
  const [pkgError, setPkgError] = useState("");
  const [pkgSaving, setPkgSaving] = useState(false);

  const call = useCallback(
    async (path: string) => {
      const res = await fetch(`${BASE}/${path}`, { headers: headers() });
      if (res.status === 401) {
        sessionStorage.clear();
        router.replace("/login");
        throw new Error("auth");
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(errText(data, "Request failed."));
      return data;
    },
    [router]
  );

  const loadAll = useCallback(async () => {
    try {
      const [s, pk] = await Promise.all([call("stats/"), call("packages/")]);
      setStats(s);
      setPackages(pk);
      setError("");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Request failed.";
      if (msg !== "auth") setError(msg);
    }
  }, [call]);

  const loadPreauths = useCallback(async () => {
    try {
      const data = await call(
        filter === "pending" ? "preauths/?status=pending" : "preauths/"
      );
      setPreauths(data);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Request failed.";
      if (msg !== "auth") setError(msg);
    }
  }, [call, filter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    loadPreauths();
  }, [loadPreauths]);

  async function post(path: string, body: unknown) {
    const res = await fetch(`${BASE}/${path}`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify(body),
    });
    if (res.status === 401) {
      sessionStorage.clear();
      router.replace("/login");
      return { ok: false, status: 401, data: {} as Record<string, unknown> };
    }
    const data = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    return { ok: res.ok, status: res.status, data };
  }

  function logout() {
    sessionStorage.clear();
    router.push("/login");
  }

  function selectTab(tab: Tab) {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  }

  function openRename() {
    setNewName(stats?.name || "");
    setRenameError("");
    setShowRename(true);
  }

  async function saveHospitalName(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = newName.trim();
    if (trimmed.length < 2) {
      setRenameError("Enter at least 2 characters.");
      return;
    }

    setRenameSaving(true);
    setRenameError("");
    setNotice("");
    try {
      const { ok, status, data } = await post("name/", { name: trimmed });
      if (status === 401) return;
      if (!ok) {
        setRenameError(errText(data, "Could not update hospital name."));
        return;
      }
      const updatedName = typeof data.name === "string" ? data.name : trimmed;
      setStats((prev) => (prev ? { ...prev, name: updatedName } : prev));
      setShowRename(false);
      setNotice(`Hospital name updated to "${updatedName}".`);
    } catch {
      setRenameError("Network error. Please try again.");
    } finally {
      setRenameSaving(false);
    }
  }

  async function decide(
    id: number,
    decision: "approve" | "reject",
    note = ""
  ) {
    setBusyId(id);
    setNotice("");
    setError("");
    try {
      const { ok, status, data } = await post(`preauths/${id}/decide/`, {
        decision,
        note,
      });
      if (status === 401) return;
      if (!ok) {
        setError(errText(data, "Could not update the case."));
        return;
      }
      setRejectTarget(null);
      setRejectNote("");
      setNotice(
        `Case #${id} ${
          decision === "approve" ? "approved and sent to insurer" : "rejected"
        }.`
      );
      await Promise.all([loadAll(), loadPreauths()]);
    } catch {
      setError("Network error. Could not update the case.");
    } finally {
      setBusyId(null);
    }
  }

  function submitReject(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!rejectTarget) return;
    const trimmed = rejectNote.trim();
    if (!trimmed) {
      setRejectError("Please provide a reason for rejecting this case.");
      return;
    }
    setRejectError("");
    void decide(rejectTarget.id, "reject", trimmed);
  }

  async function toggle(id: number, field: "is_active" | "cashless_enabled") {
    try {
      const { ok, status, data } = await post(`packages/${id}/toggle/`, {
        field,
      });
      if (status === 401) return;
      if (!ok) {
        setError(errText(data, "Could not update the package."));
        return;
      }
      setError("");
      await loadAll();
    } catch {
      setError("Network error. Could not update the package.");
    }
  }

  async function createPackage(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPkgError("");
    setPkgSaving(true);
    try {
      const { ok, status, data } = await post("packages/", {
        name: pName.trim(),
        price: pPrice,
        cashless_enabled: pCashless,
        specialty: pSpecialty,
        stay_days: pDays === "" ? null : Number(pDays),
        room_class: pRoom,
        inclusions: pInclusions.trim(),
      });
      if (status === 401) return;
      if (!ok) {
        setPkgError(errText(data, "Could not create the package."));
        return;
      }
      setShowPkg(false);
      setNotice(`Package "${pName.trim()}" published.`);
      await loadAll();
    } catch {
      setPkgError("Network error. Could not create the package.");
    } finally {
      setPkgSaving(false);
    }
  }

  function openPkg() {
    setPName("");
    setPPrice("");
    setPCashless(true);
    setPkgError("");
    setPSpecialty("");
    setPDays("");
    setPRoom("");
    setPInclusions("");
    setShowPkg(true);
  }

  if (!stats) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-transparent p-4">
        {error ? (
          <div className="glass-light rounded-3xl p-8 text-center max-w-md">
            <p className="text-rose-600 font-medium mb-4">{error}</p>
            <button
              onClick={() => {
                setError("");
                loadAll();
                loadPreauths();
              }}
              className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-5 py-2.5 text-sm font-semibold transition"
            >
              Retry
            </button>
          </div>
        ) : (
          <div className="glass-light rounded-2xl px-6 py-4 flex items-center gap-3">
            <span className="h-4 w-4 rounded-full border-2 border-teal-600 border-t-transparent animate-spin" />
            <span className="text-sm font-medium text-slate-700">
              Loading hospital hub...
            </span>
          </div>
        )}
      </main>
    );
  }

  const {
    pending_preauths: pa,
    approved_claims_mtd: ac,
    packages: pk,
  } = stats;

  const getTabBadge = (id: Tab) => {
    if (id === "packages") return packages.length;
    if (id === "preauths") return pa.count;
    return null;
  };

  const sidebarContent = (
    <div className="flex flex-col h-full">
      {/* Brand + Hospital name */}
      <div className="px-5 pt-6 pb-5 border-b border-slate-200/70">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="h-10 w-10 shrink-0 rounded-xl bg-gradient-to-br from-sky-500 to-teal-600 text-white flex items-center justify-center shadow-sm shadow-sky-600/25">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
                <path d="M12 5v14M5 12h14" />
              </svg>
            </span>
            <div className="leading-tight min-w-0">
              <p className="font-bold text-slate-900 text-base tracking-tight truncate">
                Hospitality
              </p>
              <p className="text-[11px] font-medium text-sky-700">
                Hospital Portal
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close menu"
            className="lg:hidden rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            ✕
          </button>
        </div>

        <button
          type="button"
          onClick={openRename}
          className="mt-4 w-full flex items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-slate-50/80 hover:bg-white hover:border-teal-300 px-3 py-2 text-left transition group"
          title="Rename hospital"
        >
          <div className="min-w-0">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Hospital name
            </span>
            <span className="block text-xs font-bold text-slate-800 truncate">
              {stats.name}
            </span>
          </div>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="h-3.5 w-3.5 text-slate-400 group-hover:text-teal-700 shrink-0"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M16.862 4.487a2.1 2.1 0 1 1 2.97 2.97L7.5 19.79l-4 1 1-4L16.862 4.487Z"
            />
          </svg>
        </button>
      </div>

      {/* Navigation tabs */}
      <nav className="flex-1 px-3 py-5 space-y-1.5 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.id;
          const badge = getTabBadge(item.id);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => selectTab(item.id)}
              className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-left transition ${
                active
                  ? "bg-gradient-to-r from-teal-600 to-sky-600 text-white shadow-md shadow-teal-600/20"
                  : "text-slate-700 hover:bg-slate-100/90 hover:text-slate-900"
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                {item.icon}
                <span className="truncate">{item.label}</span>
              </span>
              {badge !== null && (
                <span
                  className={`text-xs font-bold px-2 py-0.5 rounded-full shrink-0 ${
                    active
                      ? "bg-white/20 text-white"
                      : item.id === "preauths" && badge > 0
                        ? "bg-amber-100 text-amber-800"
                        : "bg-slate-200/80 text-slate-600"
                  }`}
                >
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom Logout */}
      <div className="p-3 border-t border-slate-200/70">
        <button
          type="button"
          onClick={logout}
          className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-rose-600 hover:bg-rose-50 transition"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-5 w-5 shrink-0"
            aria-hidden="true"
          >
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <path d="M16 17l5-5-5-5" />
            <path d="M21 12H9" />
          </svg>
          <span>Log out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-transparent">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-68 lg:fixed lg:inset-y-0 lg:left-0 z-30 bg-white/85 backdrop-blur-xl border-r border-slate-200/80 shadow-sm">
        {sidebarContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/45 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[82vw] h-full bg-white shadow-2xl z-10">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main area */}
      <div className="flex-1 lg:pl-68 flex flex-col min-w-0">
        {/* Mobile header */}
        <header className="lg:hidden sticky top-0 z-30 h-14 px-4 bg-white/85 backdrop-blur-xl border-b border-slate-200/80 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open menu"
            className="rounded-lg p-2 -ml-2 text-slate-700 hover:bg-slate-100"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
              <path strokeLinecap="round" d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
          <span className="font-bold text-slate-900 text-sm truncate px-2">
            {stats.name}
          </span>
          <span className="w-8" />
        </header>

        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 py-7 sm:py-9">
          {notice && (
            <div
              role="status"
              className="mb-5 flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-medium bg-emerald-50/95 text-emerald-800 border border-emerald-200 animate-fade-up"
            >
              <span>{notice}</span>
              <button
                type="button"
                onClick={() => setNotice("")}
                className="text-emerald-700 hover:text-emerald-900 text-base leading-none"
                aria-label="Dismiss"
              >
                ×
              </button>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-5 flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-medium bg-rose-50/95 text-rose-700 border border-rose-200 animate-fade-up"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setError("")}
                className="text-rose-600 hover:text-rose-800 text-base leading-none"
                aria-label="Dismiss"
              >
                ×
              </button>
            </div>
          )}

          {/* TAB 1: OVERVIEW */}
          {activeTab === "overview" && (
            <section className="space-y-6 animate-fade-up">
              <div className="glass-light rounded-3xl p-6 sm:p-8">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                  <div>
                    {stats.is_verified && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 mb-3">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        Verified Hospital Provider
                      </span>
                    )}

                    <div className="flex flex-wrap items-center gap-3">
                      <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
                        {stats.name}
                        {stats.accreditations && (
                          <span className="font-semibold text-slate-500">
                            {" "}
                            — {stats.accreditations}
                          </span>
                        )}
                      </h1>
                      <button
                        type="button"
                        onClick={openRename}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-teal-50 hover:border-teal-300 hover:text-teal-800 px-3 py-1.5 text-xs font-semibold text-slate-700 transition"
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487a2.1 2.1 0 1 1 2.97 2.97L7.5 19.79l-4 1 1-4L16.862 4.487Z" />
                        </svg>
                        Rename
                      </button>
                    </div>

                    <h2 className="mt-2 text-base sm:text-lg font-semibold text-teal-800">
                      Clinical Operations &amp; Pre-Authorization Hub
                    </h2>
                    <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
                      Verify cashless insurance pre-authorizations, and publish
                      fixed-rate medical care packages.
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => selectTab("preauths")}
                  className="glass-light rounded-2xl p-6 text-left border-t-4 border-t-amber-400 transition hover:-translate-y-0.5 hover:border-teal-300"
                >
                  <p className="text-sm font-medium text-slate-600">
                    Pending Pre-Authorizations
                  </p>
                  <p className="text-3xl font-extrabold text-slate-900 mt-2">
                    {pa.count} {pa.count === 1 ? "Case" : "Cases"}
                  </p>
                  <p className="text-sm text-amber-700 font-semibold mt-1.5">
                    {money(pa.estimated)} Est.
                  </p>
                  <p className="text-xs text-slate-500 mt-3 pt-3 border-t border-slate-100">
                    Avg. TPA/Insurer turnaround:{" "}
                    {pa.avg_turnaround_minutes !== null
                      ? `${pa.avg_turnaround_minutes} mins`
                      : "no data"}
                  </p>
                </button>

                <div className="glass-light rounded-2xl p-6 text-left border-t-4 border-t-emerald-500">
                  <p className="text-sm font-medium text-slate-600">
                    Approved Cashless Claims MTD
                  </p>
                  <p className="text-3xl font-extrabold text-slate-900 mt-2">
                    {money(ac.value)}
                  </p>
                  <p
                    className={`text-sm font-semibold mt-1.5 ${
                      ac.change === null
                        ? "text-slate-500"
                        : ac.change >= 0
                          ? "text-emerald-700"
                          : "text-rose-600"
                    }`}
                  >
                    {ac.change === null
                      ? "No prior data"
                      : `${ac.change >= 0 ? "+" : ""}${ac.change}%`}
                  </p>
                  <p className="text-xs text-slate-500 mt-3 pt-3 border-t border-slate-100">
                    {ac.clean_claim_rate !== null
                      ? `${ac.clean_claim_rate}% clean-claim first-pass approval`
                      : "No decided claims yet"}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => selectTab("packages")}
                  className="glass-light rounded-2xl p-6 text-left border-t-4 border-t-sky-500 transition hover:-translate-y-0.5 hover:border-teal-300"
                >
                  <p className="text-sm font-medium text-slate-600">
                    Offered Care Packages
                  </p>
                  <p className="text-3xl font-extrabold text-slate-900 mt-2">
                    {pk.active} Active
                  </p>
                  <p className="text-sm text-emerald-700 font-semibold mt-1.5">
                    {pk.cashless} Cashless Enabled
                  </p>
                  <p className="text-xs text-slate-500 mt-3 pt-3 border-t border-slate-100">
                    Published to {pk.networks} partnered payer networks
                  </p>
                </button>
              </div>
            </section>
          )}

          {/* TAB 2: CARE PACKAGES */}
          {activeTab === "packages" && (
            <section className="space-y-5 animate-fade-up">
              <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
                <div>
                  <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
                    Care packages
                  </h1>
                  <p className="mt-1 text-sm text-slate-600">
                    Publish fixed-rate treatment bundles and control cashless
                    availability.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openPkg}
                  className="self-start sm:self-auto rounded-xl bg-gradient-to-r from-teal-600 to-sky-600 hover:from-teal-500 hover:to-sky-500 text-white px-4 py-2.5 text-sm font-semibold shadow-sm shadow-teal-600/20 whitespace-nowrap transition"
                >
                  + Offer New Care Package / Procedure
                </button>
              </div>

              {packages.length === 0 ? (
                <div className="glass-light rounded-3xl p-12 text-center">
                  <p className="font-bold text-slate-900">No packages yet</p>
                  <p className="mt-1 text-sm text-slate-600">
                    Offer your first fixed-rate package for patients to select
                    when filing claims.
                  </p>
                  <button
                    type="button"
                    onClick={openPkg}
                    className="mt-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-5 py-2.5 text-sm font-semibold transition"
                  >
                    + Offer New Care Package / Procedure
                  </button>
                </div>
              ) : (
                <div className="grid gap-4">
                  {packages.map((p) => {
                    const inclusions = splitInclusions(p.inclusions);
                    return (
                      <article
                        key={p.id}
                        className={`glass-light rounded-3xl p-5 sm:p-6 border-l-4 transition ${
                          p.is_active
                            ? "border-l-teal-500"
                            : "border-l-slate-300 opacity-90"
                        }`}
                      >
                        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
                          <div className="min-w-0 flex-1 space-y-3.5">
                            {/* Title + Status pills */}
                            <div className="flex flex-wrap items-center gap-2">
                              <h2 className="font-extrabold text-slate-900 text-lg tracking-tight">
                                {p.name}
                              </h2>
                              <span
                                className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
                                  p.is_active
                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                    : "bg-slate-100 text-slate-600 border-slate-200"
                                }`}
                              >
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${
                                    p.is_active
                                      ? "bg-emerald-500"
                                      : "bg-slate-400"
                                  }`}
                                />
                                {p.is_active ? "Active" : "Paused"}
                              </span>
                              <span
                                className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
                                  p.cashless_enabled
                                    ? "bg-sky-50 text-sky-700 border-sky-200"
                                    : "bg-slate-100 text-slate-500 border-slate-200"
                                }`}
                              >
                                {p.cashless_enabled ? "Cashless" : "Reimbursement only"}
                              </span>
                            </div>

                            {/* Structured spec tiles */}
                            {(p.specialty ||
                              p.room_class ||
                              p.stay_days != null) && (
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                {p.specialty && (
                                  <div className="rounded-xl bg-slate-50/90 border border-slate-200/70 px-3 py-2">
                                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                      Specialty
                                    </span>
                                    <span className="text-sm font-semibold text-slate-800">
                                      {p.specialty}
                                    </span>
                                  </div>
                                )}
                                {p.room_class && (
                                  <div className="rounded-xl bg-slate-50/90 border border-slate-200/70 px-3 py-2">
                                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                      Room class
                                    </span>
                                    <span className="text-sm font-semibold text-slate-800">
                                      {p.room_class}
                                    </span>
                                  </div>
                                )}
                                {p.stay_days != null && (
                                  <div className="rounded-xl bg-slate-50/90 border border-slate-200/70 px-3 py-2">
                                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                      Estimated stay
                                    </span>
                                    <span className="text-sm font-semibold text-slate-800">
                                      {p.stay_days}{" "}
                                      {p.stay_days === 1 ? "day" : "days"}
                                    </span>
                                  </div>
                                )}
                              </div>
                            )}

                            {p.description && (
                              <p className="text-sm text-slate-600 leading-relaxed">
                                {p.description}
                              </p>
                            )}

                            {/* Inclusions as neat checkmark chips */}
                            {inclusions.length > 0 && (
                              <div>
                                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                                  Included in bundle
                                </p>
                                <div className="flex flex-wrap gap-2">
                                  {inclusions.map((item) => (
                                    <span
                                      key={item}
                                      className="inline-flex items-center gap-1.5 rounded-full bg-teal-50/80 border border-teal-200/70 px-3 py-1 text-xs font-medium text-teal-900"
                                    >
                                      <span className="text-teal-600 font-bold">
                                        ✓
                                      </span>
                                      <span className="capitalize">{item}</span>
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Right price + switch controls */}
                          <div className="shrink-0 lg:w-52 lg:pl-6 lg:border-l lg:border-slate-200/70 flex flex-row lg:flex-col items-center lg:items-end justify-between gap-4 pt-4 lg:pt-0 border-t lg:border-t-0 border-slate-100">
                            <div className="lg:text-right">
                              <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                Fixed bundle price
                              </span>
                              <span className="text-2xl font-extrabold text-slate-900 tracking-tight">
                                {money(Number(p.price))}
                              </span>
                            </div>

                            <div className="flex flex-col gap-2.5 items-end">
                              <ToggleSwitch
                                checked={p.cashless_enabled}
                                label="Cashless"
                                accent="sky"
                                onChange={() =>
                                  toggle(p.id, "cashless_enabled")
                                }
                              />
                              <ToggleSwitch
                                checked={p.is_active}
                                label="Active"
                                accent="teal"
                                onChange={() => toggle(p.id, "is_active")}
                              />
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* TAB 3: PRE-AUTHORIZATION REQUESTS */}
          {activeTab === "preauths" && (
            <section className="space-y-5 animate-fade-up">
              <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
                <div>
                  <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
                    Pre-authorization requests
                  </h1>
                  <p className="mt-1 text-sm text-slate-600">
                    Review patient documents and approve or decline incoming
                    cashless requests.
                  </p>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto">
                  <div className="inline-flex rounded-xl border border-slate-200 bg-white/90 p-1 shadow-xs">
                    {(["pending", "all"] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setFilter(f)}
                        className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition ${
                          filter === f
                            ? "bg-teal-600 text-white shadow-xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {f === "pending" ? "Pending" : "All"}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={loadPreauths}
                    className="rounded-xl border border-slate-200 bg-white/90 hover:bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-xs transition"
                  >
                    Refresh
                  </button>
                </div>
              </div>

              {preauths.length === 0 ? (
                <div className="glass-light rounded-3xl p-12 text-center">
                  <p className="font-bold text-slate-900">No cases to show.</p>
                  <p className="mt-1 text-sm text-slate-600">
                    {filter === "pending"
                      ? "All incoming pre-authorization requests have been reviewed."
                      : "No pre-authorization requests have been submitted yet."}
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {preauths.map((p) => {
                    const accent =
                      p.status === "approved"
                        ? "border-l-emerald-500"
                        : p.status === "rejected"
                          ? "border-l-rose-500"
                          : "border-l-amber-400";

                    const patientLabel = p.patient_name || `Patient #${p.patient}`;
                    const insurerLabel = p.insurer_name || `Insurer #${p.insurer}`;
                    const planLabel = p.plan_name || `Plan #${p.plan}`;
                    const hasDocs = Boolean(p.documents && p.documents.length > 0);

                    return (
                      <article
                        key={p.id}
                        className={`glass-light rounded-3xl p-5 sm:p-6 border-l-4 ${accent}`}
                      >
                        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-5">
                          <div className="min-w-0 flex-1 space-y-3.5">
                            {/* Title & badges */}
                            <div className="flex flex-wrap items-center gap-2">
                              <h2 className="font-extrabold text-slate-900 text-lg tracking-tight">
                                {p.procedure}
                              </h2>
                              <span
                                className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full border capitalize ${
                                  STATUS_STYLE[p.status] ||
                                  "bg-slate-100 text-slate-700 border-slate-200"
                                }`}
                              >
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${
                                    p.status === "approved"
                                      ? "bg-emerald-500"
                                      : p.status === "rejected"
                                        ? "bg-rose-500"
                                        : "bg-amber-500"
                                  }`}
                                />
                                {p.status}
                              </span>
                              {p.status === "approved" &&
                                p.insurer_status === "pending" && (
                                  <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200">
                                    Sent to insurer for review
                                  </span>
                                )}
                            </div>

                            {p.description && (
                              <p className="text-sm text-slate-600 leading-relaxed">
                                {p.description}
                              </p>
                            )}

                            {/* Structured info grid */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                              <div className="rounded-xl bg-slate-50/90 border border-slate-200/70 px-3 py-2">
                                <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                  Patient
                                </span>
                                <span className="text-xs font-bold text-slate-800 truncate block">
                                  {patientLabel}
                                </span>
                              </div>
                              <div className="rounded-xl bg-slate-50/90 border border-slate-200/70 px-3 py-2">
                                <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                  Insurer
                                </span>
                                <span className="text-xs font-bold text-slate-800 truncate block">
                                  {insurerLabel}
                                </span>
                              </div>
                              <div className="rounded-xl bg-slate-50/90 border border-slate-200/70 px-3 py-2">
                                <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                  Plan
                                </span>
                                <span className="text-xs font-bold text-slate-800 truncate block">
                                  {planLabel}
                                </span>
                              </div>
                              <div className="rounded-xl bg-slate-50/90 border border-slate-200/70 px-3 py-2">
                                <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                  Requested
                                </span>
                                <span className="text-xs font-bold text-slate-800 block">
                                  {formatDate(p.requested_at)}
                                </span>
                              </div>
                            </div>

                            {/* Documents */}
                            {hasDocs && (
                              <div>
                                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                                  Submitted documents ({p.documents!.length})
                                </p>
                                <div className="grid sm:grid-cols-2 gap-2.5">
                                  {p.documents!.map((d) => {
                                    const meta = parseDocMeta(d.url);
                                    return (
                                      <a
                                        key={d.id}
                                        href={d.url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-white/95 hover:border-teal-400 hover:bg-teal-50/40 px-3 py-2.5 transition"
                                      >
                                        <span
                                          className={`h-9 w-11 shrink-0 rounded-lg text-[10px] font-extrabold tracking-wide flex items-center justify-center border ${
                                            meta.isPdf
                                              ? "bg-rose-50 text-rose-700 border-rose-200"
                                              : "bg-sky-50 text-sky-700 border-sky-200"
                                          }`}
                                        >
                                          {meta.ext.slice(0, 4)}
                                        </span>
                                        <div className="min-w-0 flex-1">
                                          <p className="text-xs font-bold text-slate-900 group-hover:text-teal-800 truncate">
                                            {DOC_LABELS[d.doc_type] ||
                                              d.doc_type}
                                          </p>
                                          <p className="text-[11px] text-slate-500 truncate">
                                            {meta.filename}
                                          </p>
                                        </div>
                                        <svg
                                          viewBox="0 0 24 24"
                                          fill="none"
                                          stroke="currentColor"
                                          strokeWidth="2"
                                          className="h-4 w-4 text-slate-400 group-hover:text-teal-700 shrink-0"
                                        >
                                          <path
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            d="M14 5h5v5M10 14 19 5M19 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4"
                                          />
                                        </svg>
                                      </a>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Amount + actions */}
                          <div className="shrink-0 lg:w-48 lg:pl-6 lg:border-l lg:border-slate-200/70 flex flex-row lg:flex-col items-center lg:items-end justify-between gap-4 pt-4 lg:pt-0 border-t lg:border-t-0 border-slate-100">
                            <div className="lg:text-right">
                              <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                {p.approved_amount != null
                                  ? "Approved amount"
                                  : "Estimated amount"}
                              </span>
                              <span className="text-2xl font-extrabold text-slate-900 tracking-tight">
                                {money(p.approved_amount ?? p.estimated_amount)}
                              </span>
                            </div>

                            {p.status === "pending" && (
                              <div className="flex items-center gap-2 lg:flex-col lg:w-full">
                                <button
                                  type="button"
                                  disabled={busyId === p.id}
                                  onClick={() => decide(p.id, "approve")}
                                  className="lg:w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-sm font-semibold disabled:opacity-50 transition"
                                >
                                  {busyId === p.id ? "Saving..." : "Approve"}
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === p.id}
                                  onClick={() => {
                                    setRejectTarget(p);
                                    setRejectNote("");
                                    setRejectError("");
                                  }}
                                  className="lg:w-full rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 px-4 py-2 text-sm font-semibold disabled:opacity-50 transition"
                                >
                                  Reject
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </main>
      </div>

      {/* Rename hospital modal */}
      {showRename && (
        <div
          className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 z-50"
          onClick={(e) => {
            if (e.target === e.currentTarget && !renameSaving) {
              setShowRename(false);
            }
          }}
        >
          <form
            onSubmit={saveHospitalName}
            className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-6 sm:p-7"
          >
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  Rename hospital
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  This name is shown to patients and insurers across the
                  platform.
                </p>
              </div>
              <button
                type="button"
                disabled={renameSaving}
                onClick={() => setShowRename(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                ✕
              </button>
            </div>

            {renameError && (
              <p
                role="alert"
                className="mb-4 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700"
              >
                {renameError}
              </p>
            )}

            <label className="block mb-5">
              <span className="text-sm font-semibold text-slate-700">
                Hospital display name *
              </span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={255}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. City Care Hospital"
                className={INPUT_CLS}
                autoFocus
              />
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={renameSaving}
                onClick={() => setShowRename(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={renameSaving}
                className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-5 py-2 text-sm font-semibold disabled:opacity-50 transition"
              >
                {renameSaving ? "Saving..." : "Save name"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reject pre-auth modal */}
      {rejectTarget && (
        <div
          className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 z-50"
          onClick={(e) => {
            if (e.target === e.currentTarget && busyId === null) {
              setRejectTarget(null);
            }
          }}
        >
          <form
            onSubmit={submitReject}
            className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-6 sm:p-7"
          >
            <h2 className="text-xl font-bold text-slate-900">
              Reject pre-authorization
            </h2>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              {rejectTarget.procedure} ·{" "}
              {money(
                rejectTarget.approved_amount ?? rejectTarget.estimated_amount
              )}
            </p>

            {rejectError && (
              <p
                role="alert"
                className="mb-3 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700"
              >
                {rejectError}
              </p>
            )}

            <label className="block mb-5">
              <span className="text-sm font-semibold text-slate-700">
                Reason for rejection (shown to the patient) *
              </span>
              <textarea
                rows={3}
                required
                maxLength={255}
                value={rejectNote}
                onChange={(e) => setRejectNote(e.target.value)}
                placeholder="Explain what is missing or why the request was declined"
                className={INPUT_CLS}
                autoFocus
              />
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busyId === rejectTarget.id}
                onClick={() => setRejectTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === rejectTarget.id}
                className="rounded-xl bg-rose-600 hover:bg-rose-700 text-white px-5 py-2 text-sm font-semibold disabled:opacity-50 transition"
              >
                {busyId === rejectTarget.id ? "Rejecting..." : "Confirm reject"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* New care package modal */}
      {showPkg && (
        <div
          className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget && !pkgSaving) setShowPkg(false);
          }}
        >
          <form
            onSubmit={createPackage}
            className="bg-white rounded-3xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 sm:p-7 my-6"
          >
            <div className="flex items-start justify-between gap-3 mb-5 pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  Offer new care package
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Patients can pick published packages when filing claims.
                </p>
              </div>
              <button
                type="button"
                disabled={pkgSaving}
                onClick={() => setShowPkg(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                ✕
              </button>
            </div>

            {pkgError && (
              <p
                role="alert"
                className="mb-4 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700"
              >
                {pkgError}
              </p>
            )}

            <div className="space-y-4">
              <label className="block">
                <span className="text-sm font-semibold text-slate-700">
                  Care package / procedure name *
                </span>
                <input
                  value={pName}
                  onChange={(e) => setPName(e.target.value)}
                  required
                  className={INPUT_CLS}
                  placeholder="e.g. Knee Replacement Bundle"
                />
              </label>

              <div className="grid sm:grid-cols-2 gap-3.5">
                <label className="block">
                  <span className="text-sm font-semibold text-slate-700">
                    Specialty department *
                  </span>
                  <select
                    value={pSpecialty}
                    onChange={(e) => setPSpecialty(e.target.value)}
                    required
                    className={INPUT_CLS}
                  >
                    <option value="">Select a department</option>
                    {SPECIALTIES.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="text-sm font-semibold text-slate-700">
                    Fixed bundle price (₹) *
                  </span>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    value={pPrice}
                    onChange={(e) => setPPrice(e.target.value)}
                    required
                    className={INPUT_CLS}
                  />
                </label>
              </div>

              <div className="grid sm:grid-cols-2 gap-3.5">
                <label className="block">
                  <span className="text-sm font-semibold text-slate-700">
                    Estimated stay (days)
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={pDays}
                    onChange={(e) => setPDays(e.target.value)}
                    className={INPUT_CLS}
                  />
                </label>

                <label className="block">
                  <span className="text-sm font-semibold text-slate-700">
                    Ward / room class
                  </span>
                  <select
                    value={pRoom}
                    onChange={(e) => setPRoom(e.target.value)}
                    className={INPUT_CLS}
                  >
                    <option value="">Select a room class</option>
                    {ROOM_CLASSES.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block">
                <span className="text-sm font-semibold text-slate-700">
                  Included diagnostics &amp; clinical inclusions
                </span>
                <textarea
                  value={pInclusions}
                  onChange={(e) => setPInclusions(e.target.value)}
                  rows={3}
                  placeholder="e.g. ECG, blood tests, surgeon fees, medicines"
                  className={INPUT_CLS}
                />
              </label>

              <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pCashless}
                  onChange={(e) => setPCashless(e.target.checked)}
                  className="h-4 w-4 accent-teal-600"
                />
                Cashless enabled
              </label>
            </div>

            <div className="flex justify-end gap-2 mt-6 pt-4 border-t border-slate-100">
              <button
                type="button"
                disabled={pkgSaving}
                onClick={() => setShowPkg(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={pkgSaving}
                className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-5 py-2 text-sm font-semibold disabled:opacity-50 transition"
              >
                {pkgSaving ? "Publishing..." : "Publish package"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
