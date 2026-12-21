"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";
const CURRENCY = "INR";
const LOCALE = "en-IN";

type Tab = "overview" | "policies" | "applications" | "claims";
type Period = "week" | "month" | "year";
type Metric = { value: number; change: number | null };

type Stats = {
  insurer: string;
  period: Period;
  compare_label: string;
  gross_written_premium: Metric;
  active_policies: Metric;
  pending_underwriting: { value: number };
};

type Plan = {
  id: number;
  name: string;
  scheme_type: string;
  sum_insured: string;
  annual_premium: string;
};

type InsClaim = {
  id: number;
  patient: string | number;
  patient_name?: string;
  hospital_name: string;
  plan: string | number;
  plan_name?: string;
  procedure: string;
  description: string;
  estimated_amount: number;
  approved_amount: number | null;
  insurer_status: string;
  payment_status: string;
  payment_reference: string;
  documents: { id: number; doc_type: string; url: string }[];
};

type PolicyApplicationItem = {
  id: number;
  owner_username?: string;
  policy_number: string;
  status: "pending" | "active" | "rejected" | "cancelled";
  premium: string;
  payment_method: string;
  payment_status: string;
  razorpay_payment_id: string;
  waiting_period_days: number;
  waiting_period_ends_at: string | null;
  provider_note: string;
  created_at: string;
  plan: { id: number; name: string; scheme_type: string; sum_insured: string };
  application: {
    full_name: string;
    date_of_birth: string;
    gender: string;
    mobile_number: string;
    email: string;
    residential_address: string;
    has_preexisting_disease: boolean;
    preexisting_conditions: string[];
    approximate_diagnosis_date: string | null;
    currently_on_medication: boolean;
    medication_details: string;
  } | null;
};

const SCHEMES = [
  { value: "private", label: "Private" },
  { value: "ESI", label: "ESI" },
  { value: "PM-JAY", label: "PM-JAY" },
  { value: "state_scheme", label: "State Scheme" },
];

const SCHEME_LABELS: Record<string, string> = {
  private: "Private",
  ESI: "ESI",
  "PM-JAY": "PM-JAY",
  state_scheme: "State Scheme",
};

const DOC_LABELS: Record<string, string> = {
  bill: "Hospital bill",
  discharge: "Discharge summary",
  reports: "Prescription / reports",
  id: "ID proof",
  other: "Other document",
};

const EMPTY_FORM = {
  name: "",
  scheme_type: "private",
  sum_insured: "",
  annual_premium: "",
  co_pay_percent: "",
  covered: "",
  excluded: "",
  room_category: "semi_private",
  cap_per_day: "",
  icu_covered: "yes",
  icu_cap_per_day: "",
};

const toList = (text: string) =>
  text
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

const PERIODS: { key: Period; label: string }[] = [
  { key: "week", label: "Weekly" },
  { key: "month", label: "Monthly" },
  { key: "year", label: "Yearly" },
];

const EMPTY = {
  gross_written_premium: { value: 0, change: null as number | null },
  active_policies: { value: 0, change: null as number | null },
  pending_underwriting: { value: 0 },
};

const INPUT_CLS =
  "mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none focus:ring-4 focus:ring-teal-500/15 transition";

function authHeaders(): HeadersInit {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${sessionStorage.getItem("access_token")}`,
  };
}

function formatMoney(v: number) {
  return new Intl.NumberFormat(LOCALE, {
    style: "currency",
    currency: CURRENCY,
    maximumFractionDigits: 0,
  }).format(v);
}

function errorText(data: Record<string, unknown>, fallback: string) {
  if (typeof data?.detail === "string") return data.detail;
  const first = data && Object.values(data)[0];
  if (Array.isArray(first)) return first.join(" ");
  if (typeof first === "string") return first;
  return fallback;
}

function formatAppDate(iso?: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(LOCALE, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || "")
    .join("");
}

function parseDocMeta(url: string) {
  try {
    const raw = decodeURIComponent(
      url.split("?")[0].split("/").pop() || "document"
    );
    const ext = (raw.split(".").pop() || "").toUpperCase();
    const filename = raw
      .replace(/_[A-Za-z0-9]{7}(?=\.[^.]+$)/, "")
      .replace(/_/g, " ");
    return { filename, ext: ext || "FILE", isPdf: ext === "PDF" };
  } catch {
    return { filename: "Document", ext: "FILE", isPdf: false };
  }
}

function Change({
  change,
  current,
  lowerIsBetter = false,
  unit = "%",
}: {
  current: number;
  change: number | null;
  lowerIsBetter?: boolean;
  unit?: string;
}) {
  if (change === null && current === 0) change = 0;
  if (change === null) {
    return <span className="text-sm text-slate-500">No prior data</span>;
  }

  const up = change > 0;
  const color =
    change === 0
      ? "text-slate-500"
      : (lowerIsBetter ? !up : up)
        ? "text-emerald-700"
        : "text-rose-600";

  return (
    <span className={`text-sm font-semibold ${color}`}>
      {up ? "+" : ""}
      {change.toFixed(1)}
      {unit}
    </span>
  );
}

const NAV_ITEMS: { id: Tab; label: string; icon: React.ReactNode }[] = [
  {
    id: "overview",
    label: "Portfolio overview",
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
    id: "policies",
    label: "Your policies",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5 shrink-0">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 3 4 7v5c0 5 3.5 8.5 8 10 4.5-1.5 8-5 8-10V7l-8-4Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="m9 12 2 2 4-4" />
      </svg>
    ),
  },
  {
    id: "applications",
    label: "Policy applications",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5 shrink-0">
        <path strokeLinecap="round" strokeLinejoin="round" d="M7 3h7l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M14 3v5h5M9 13h6M9 17h4" />
      </svg>
    ),
  },
  {
    id: "claims",
    label: "Claims",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5 shrink-0">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
        <rect x="9" y="3" width="6" height="4" rx="1" />
        <path strokeLinecap="round" strokeLinejoin="round" d="m9 14 2 2 4-4" />
      </svg>
    ),
  },
];

export default function ProviderDashboard() {
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<Tab>("overview");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [period, setPeriod] = useState<Period>("month");
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Rename insurer modal
  const [showRename, setShowRename] = useState(false);
  const [newName, setNewName] = useState("");
  const [renameError, setRenameError] = useState("");
  const [renameSaving, setRenameSaving] = useState(false);

  // Policies / plans
  const [plans, setPlans] = useState<Plan[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  // Policy applications (underwriting)
  const [applications, setApplications] = useState<PolicyApplicationItem[]>([]);
  const [appView, setAppView] = useState<
    "pending" | "active" | "rejected" | "all"
  >("pending");
  const [waitingDaysById, setWaitingDaysById] = useState<
    Record<number, string>
  >({});
  const [noteById, setNoteById] = useState<Record<number, string>>({});
  const [busyAppId, setBusyAppId] = useState<number | null>(null);
  const [rejectAppTarget, setRejectAppTarget] =
    useState<PolicyApplicationItem | null>(null);
  const [rejectAppReason, setRejectAppReason] = useState("");

  // Claims
  const [claims, setClaims] = useState<InsClaim[]>([]);
  const [claimView, setClaimView] = useState<"review" | "payment" | "all">(
    "review"
  );
  const [payingClaimId, setPayingClaimId] = useState<number | null>(null);
  const [rejectClaimTarget, setRejectClaimTarget] = useState<InsClaim | null>(
    null
  );
  const [rejectClaimReason, setRejectClaimReason] = useState("");

  const loadStats = useCallback(
    async (p: Period) => {
      setLoading(true);
      setError("");
      try {
        const res = await fetch(
          `${API_URL}/api/insurance/provider/stats/?period=${p}`,
          { headers: authHeaders() }
        );
        if (res.status === 401) {
          sessionStorage.clear();
          router.replace("/login");
          return;
        }
        if (res.status === 403) {
          setError("This dashboard is only available to insurance providers.");
          return;
        }
        const data = (await res.json().catch(() => ({}))) as Record<
          string,
          unknown
        >;
        if (!res.ok) {
          const msg = typeof data.detail === "string" ? data.detail : "";
          setError(msg.includes("No insurer company") ? "" : msg);
          return;
        }
        setStats(data as unknown as Stats);
      } catch {
        setError("Network error. Please try again.");
      } finally {
        setLoading(false);
      }
    },
    [router]
  );

  useEffect(() => {
    loadStats(period);
  }, [period, loadStats]);

  const loadPlans = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/insurance/provider/plans/`, {
        headers: authHeaders(),
      });
      if (res.status === 401) {
        sessionStorage.clear();
        router.replace("/login");
        return;
      }
      if (res.ok) setPlans(await res.json());
    } catch {
      // Retries on reload
    }
  }, [router]);

  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  const loadApplications = useCallback(async () => {
    try {
      const res = await fetch(
        `${API_URL}/api/insurance/provider/applications/?status=${appView}`,
        { headers: authHeaders() }
      );
      if (res.status === 401) {
        sessionStorage.clear();
        router.replace("/login");
        return;
      }
      if (res.ok) setApplications(await res.json());
    } catch {
      // Retries on tab change or reload
    }
  }, [appView, router]);

  useEffect(() => {
    loadApplications();
  }, [loadApplications]);

  const loadClaims = useCallback(async () => {
    try {
      const res = await fetch(
        `${API_URL}/api/insurance/provider/claims/?view=${claimView}`,
        { headers: authHeaders() }
      );
      if (res.status === 401) {
        sessionStorage.clear();
        router.replace("/login");
        return;
      }
      if (res.ok) setClaims(await res.json());
    } catch {
      // Retries on view change or reload
    }
  }, [claimView, router]);

  useEffect(() => {
    loadClaims();
  }, [loadClaims]);

  function logout() {
    sessionStorage.clear();
    router.push("/login");
  }

  function selectTab(tab: Tab) {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  }

  function openRename() {
    setNewName(stats?.insurer || "");
    setRenameError("");
    setShowRename(true);
  }

  async function saveInsurerName(e: React.FormEvent<HTMLFormElement>) {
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
      const res = await fetch(`${API_URL}/api/insurance/provider/name/`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ name: trimmed }),
      });
      if (res.status === 401) {
        sessionStorage.clear();
        router.replace("/login");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      if (!res.ok) {
        setRenameError(errorText(data, "Could not update provider name."));
        return;
      }
      const updated = typeof data.name === "string" ? data.name : trimmed;
      setStats((prev) => (prev ? { ...prev, insurer: updated } : prev));
      setShowRename(false);
      setNotice(`Insurer name updated to "${updated}".`);
    } catch {
      setRenameError("Network error. Please try again.");
    } finally {
      setRenameSaving(false);
    }
  }

  async function decideApplication(
    id: number,
    decision: "approve" | "reject",
    overrideNote?: string
  ) {
    const waitingDays = Number(waitingDaysById[id] ?? "30");
    const note = (overrideNote ?? noteById[id] ?? "").trim();

    if (decision === "reject" && !note) {
      const target = applications.find((a) => a.id === id) || null;
      setRejectAppTarget(target);
      setRejectAppReason("");
      return;
    }

    setBusyAppId(id);
    setError("");
    setNotice("");
    try {
      const res = await fetch(
        `${API_URL}/api/insurance/provider/applications/${id}/decide/`,
        {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify(
            decision === "approve"
              ? { decision, waiting_period_days: waitingDays, note }
              : { decision, note }
          ),
        }
      );
      if (res.status === 401) {
        sessionStorage.clear();
        router.replace("/login");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      if (!res.ok) {
        setError(errorText(data, "Could not update the application."));
        return;
      }

      setRejectAppTarget(null);
      setRejectAppReason("");
      setNotice(
        decision === "approve"
          ? `Application #${id} approved with a ${waitingDays}-day waiting period.`
          : data.payment_status === "refunded"
            ? `Application #${id} rejected and refund issued${
                data.refund_id ? ` (${String(data.refund_id)})` : ""
              }.`
            : `Application #${id} rejected.`
      );
      await loadApplications();
      await loadStats(period);
    } catch {
      setError("Network error. Could not update the application.");
    } finally {
      setBusyAppId(null);
    }
  }

  async function claimAction(
    id: number,
    path: "decide" | "pay",
    body: Record<string, unknown>
  ) {
    try {
      const res = await fetch(
        `${API_URL}/api/insurance/provider/claims/${id}/${path}/`,
        {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify(body),
        }
      );
      if (res.status === 401) {
        sessionStorage.clear();
        router.replace("/login");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      if (!res.ok) {
        setError(errorText(data, "Could not update the claim."));
        return;
      }
      setError("");
      setRejectClaimTarget(null);
      setRejectClaimReason("");
      setNotice(
        path === "pay" ? `Claim #${id} marked as paid.` : `Claim #${id} updated.`
      );
      await loadClaims();
      await loadStats(period);
    } catch {
      setError("Network error. Could not update the claim.");
    }
  }

  async function payWithRazorpay(c: InsClaim) {
    setError("");
    setNotice("");
    setPayingClaimId(c.id);
    try {
      const orderRes = await fetch(
        `${API_URL}/api/insurance/provider/claims/${c.id}/pay-order/`,
        { method: "POST", headers: authHeaders() }
      );
      if (orderRes.status === 401) {
        sessionStorage.clear();
        router.replace("/login");
        return;
      }
      const orderData = (await orderRes.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      if (!orderRes.ok) {
        setError(errorText(orderData, "Could not start Razorpay payment."));
        setPayingClaimId(null);
        return;
      }
      if (!window.Razorpay) {
        setError(
          "Payment window failed to load. Please refresh and try again."
        );
        setPayingClaimId(null);
        return;
      }

      const rzp = new window.Razorpay({
        key: orderData.razorpay_key_id,
        amount: orderData.amount,
        currency: orderData.currency,
        name: stats?.insurer || "Hospitality",
        description: `Claim #${c.id} — ${c.hospital_name} (${c.procedure})`,
        order_id: orderData.order_id,
        modal: { ondismiss: () => setPayingClaimId(null) },
        handler: async (response: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          try {
            const verifyRes = await fetch(
              `${API_URL}/api/insurance/provider/claims/${c.id}/pay-verify/`,
              {
                method: "POST",
                headers: authHeaders(),
                body: JSON.stringify(response),
              }
            );
            if (verifyRes.status === 401) {
              sessionStorage.clear();
              router.replace("/login");
              return;
            }
            const verifyData = (await verifyRes.json().catch(() => ({}))) as Record<
              string,
              unknown
            >;
            if (!verifyRes.ok) {
              setError(errorText(verifyData, "Payment verification failed."));
              return;
            }
            setNotice(
              `Claim #${c.id} paid via Razorpay (${response.razorpay_payment_id}).`
            );
            await loadClaims();
            await loadStats(period);
          } catch {
            setError("Network error while verifying payment.");
          } finally {
            setPayingClaimId(null);
          }
        },
      });
      rzp.open();
    } catch {
      setError("Network error. Could not start Razorpay payment.");
      setPayingClaimId(null);
    }
  }

  function openForm() {
    setForm(EMPTY_FORM);
    setFormError("");
    setNotice("");
    setShowForm(true);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    setSaving(true);
    try {
      const res = await fetch(`${API_URL}/api/insurance/provider/plans/`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          name: form.name.trim(),
          scheme_type: form.scheme_type,
          sum_insured: form.sum_insured,
          annual_premium: form.annual_premium,
          co_pay_percent: form.co_pay_percent || "0",
          room_eligibility: {
            category: form.room_category,
            cap_per_day: Number(form.cap_per_day),
            icu_covered: form.icu_covered === "yes",
            icu_cap_per_day:
              form.icu_covered === "yes" ? Number(form.icu_cap_per_day) : 0,
          },
          covered_procedures: toList(form.covered),
          exclusions: toList(form.excluded),
        }),
      });
      if (res.status === 401) {
        sessionStorage.clear();
        router.replace("/login");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      if (!res.ok) {
        setFormError(
          errorText(data, `Could not register the policy (${res.status}).`)
        );
        return;
      }
      setShowForm(false);
      setNotice(`${String(data.name)} is now available to patients.`);
      loadPlans();
      loadStats(period);
    } catch {
      setFormError("Network error. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const view = stats ?? EMPTY;
  const insurerName = stats?.insurer || "Insurance Provider";

  const getTabBadge = (id: Tab) => {
    if (id === "policies") return plans.length;
    if (id === "applications") return view.pending_underwriting.value;
    if (id === "claims") return claims.length;
    return null;
  };

  const field = (
    key: keyof typeof EMPTY_FORM,
    label: string,
    props: React.InputHTMLAttributes<HTMLInputElement> = {}
  ) => (
    <label className="block">
      <span className="text-sm font-semibold text-slate-700">{label}</span>
      <input
        {...props}
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        className={INPUT_CLS}
      />
    </label>
  );

  const sidebarContent = (
    <div className="flex flex-col h-full">
      {/* Brand + Insurer name */}
      <div className="px-5 pt-6 pb-5 border-b border-slate-200/70">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="h-10 w-10 shrink-0 rounded-xl bg-gradient-to-br from-indigo-600 to-teal-600 text-white flex items-center justify-center shadow-sm shadow-indigo-600/25">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
                <path d="M12 5v14M5 12h14" />
              </svg>
            </span>
            <div className="leading-tight min-w-0">
              <p className="font-bold text-slate-900 text-base tracking-tight truncate">
                Hospitality
              </p>
              <p className="text-[11px] font-medium text-indigo-700">
                Insurer Portal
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
          title="Rename insurer"
        >
          <div className="min-w-0">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Insurer name
            </span>
            <span className="block text-xs font-bold text-slate-800 truncate">
              {insurerName}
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
                  ? "bg-gradient-to-r from-indigo-600 to-teal-600 text-white shadow-md shadow-indigo-600/20"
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
                      : item.id === "applications" && badge > 0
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

      {/* Main content */}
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
            {insurerName}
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

          {/* TAB 1: PORTFOLIO OVERVIEW */}
          {activeTab === "overview" && (
            <section className="space-y-6 animate-fade-up">
              <div className="glass-light rounded-3xl p-6 sm:p-8 flex flex-col md:flex-row md:items-center md:justify-between gap-5">
                <div>
                  <div className="flex flex-wrap items-center gap-3">
                    <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
                      {insurerName}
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
                  <p className="mt-1.5 text-sm text-slate-600">
                    Portfolio overview
                  </p>
                </div>

                <div className="inline-flex self-start md:self-auto rounded-xl border border-slate-200 bg-white/95 p-1 shadow-xs">
                  {PERIODS.map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => setPeriod(p.key)}
                      className={`px-4 py-1.5 rounded-lg text-sm font-semibold transition ${
                        period === p.key
                          ? "bg-indigo-600 text-white shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div
                className={`grid gap-4 sm:grid-cols-2 lg:grid-cols-3 transition-opacity ${
                  loading ? "opacity-60" : ""
                }`}
              >
                <div className="glass-light rounded-2xl p-6 border-t-4 border-t-teal-500">
                  <p className="text-sm font-medium text-slate-600">
                    Gross Written Premium
                  </p>
                  <p className="text-3xl font-extrabold text-slate-900 mt-2">
                    {formatMoney(view.gross_written_premium.value)}
                  </p>
                  <div className="mt-3 pt-3 border-t border-slate-100">
                    <Change
                      change={view.gross_written_premium.change}
                      current={view.gross_written_premium.value}
                    />
                  </div>
                </div>

                <div className="glass-light rounded-2xl p-6 border-t-4 border-t-indigo-500">
                  <p className="text-sm font-medium text-slate-600">
                    Active Policies Issued
                  </p>
                  <p className="text-3xl font-extrabold text-slate-900 mt-2">
                    {view.active_policies.value.toLocaleString(LOCALE)}
                  </p>
                  <div className="mt-3 pt-3 border-t border-slate-100">
                    <Change
                      change={view.active_policies.change}
                      current={view.active_policies.value}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => selectTab("applications")}
                  className="glass-light rounded-2xl p-6 text-left border-t-4 border-t-amber-400 transition hover:-translate-y-0.5 hover:border-indigo-300"
                >
                  <p className="text-sm font-medium text-slate-600">
                    Pending Underwriting
                  </p>
                  <p className="text-3xl font-extrabold text-slate-900 mt-2">
                    {view.pending_underwriting.value}
                  </p>
                  <p
                    className={`mt-3 pt-3 border-t border-slate-100 text-sm font-semibold ${
                      view.pending_underwriting.value > 0
                        ? "text-amber-700"
                        : "text-emerald-700"
                    }`}
                  >
                    {view.pending_underwriting.value > 0
                      ? "Action Required →"
                      : "All clear"}
                  </p>
                </button>
              </div>

              {stats && (
                <p className="text-xs text-slate-500">
                  Changes compare the selected period with the{" "}
                  {stats.compare_label}. Pending underwriting is a live count.
                </p>
              )}
            </section>
          )}

          {/* TAB 2: YOUR POLICIES */}
          {activeTab === "policies" && (
            <section className="space-y-5 animate-fade-up">
              <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
                <div>
                  <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
                    Your policies
                  </h1>
                  <p className="mt-1 text-sm text-slate-600">
                    Plans published by {insurerName} that patients can enroll in.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={openForm}
                  className="self-start sm:self-auto rounded-xl bg-gradient-to-r from-indigo-600 to-teal-600 hover:from-indigo-500 hover:to-teal-500 text-white px-4 py-2.5 text-sm font-semibold shadow-sm shadow-indigo-600/20 whitespace-nowrap transition"
                >
                  + Register new policy
                </button>
              </div>

              {plans.length === 0 ? (
                <div className="glass-light rounded-3xl p-12 text-center">
                  <p className="font-bold text-slate-900">
                    No policies registered yet
                  </p>
                  <p className="mt-1 text-sm text-slate-600">
                    Create your first health insurance plan so patients can
                    apply.
                  </p>
                  <button
                    type="button"
                    onClick={openForm}
                    className="mt-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 text-sm font-semibold transition"
                  >
                    + Register new policy
                  </button>
                </div>
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  {plans.map((p) => (
                    <div
                      key={p.id}
                      className="glass-light rounded-2xl p-5 border-l-4 border-l-indigo-500 flex flex-col justify-between gap-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h2 className="font-extrabold text-slate-900 text-base">
                            {p.name}
                          </h2>
                          <span className="inline-block mt-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                            {SCHEME_LABELS[p.scheme_type] || p.scheme_type}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100 text-sm">
                        <div>
                          <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            Cover
                          </span>
                          <span className="font-extrabold text-slate-900 text-base">
                            {formatMoney(Number(p.sum_insured))}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            Annual premium
                          </span>
                          <span className="font-bold text-teal-700 text-base">
                            {Number(p.annual_premium) > 0
                              ? `${formatMoney(Number(p.annual_premium))} / yr`
                              : "Free"}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* TAB 3: POLICY APPLICATIONS (UNDERWRITING) */}
          {activeTab === "applications" && (
            <section className="space-y-5 animate-fade-up">
              <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
                <div>
                  <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
                    Policy Applications (Underwriting)
                  </h1>
                  <p className="mt-1 text-sm text-slate-600">
                    Inspect medical history, set waiting periods, or decline
                    with automatic refund.
                  </p>
                </div>

                <div className="inline-flex self-start sm:self-auto rounded-xl border border-slate-200 bg-white/95 p-1 shadow-xs">
                  {(
                    [
                      ["pending", "Pending"],
                      ["active", "Approved"],
                      ["rejected", "Rejected"],
                      ["all", "All"],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setAppView(k)}
                      className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition ${
                        appView === k
                          ? "bg-indigo-600 text-white shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {applications.length === 0 ? (
                <div className="glass-light rounded-3xl p-12 text-center">
                  <p className="font-bold text-slate-900">
                    No policy applications here.
                  </p>
                  <p className="mt-1 text-sm text-slate-600">
                    New applications matching this filter will appear here.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {applications.map((app) => {
                    const daysVal = waitingDaysById[app.id] ?? "30";
                    const info = app.application;
                    const applicantName =
                      info?.full_name ||
                      app.owner_username ||
                      `Policy #${app.id}`;

                    const accent =
                      app.status === "active"
                        ? "border-l-emerald-500"
                        : app.status === "rejected"
                          ? "border-l-rose-500"
                          : "border-l-amber-400";

                    const statusBadge =
                      app.status === "active"
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : app.status === "rejected"
                          ? "bg-rose-50 text-rose-700 border-rose-200"
                          : "bg-amber-50 text-amber-800 border-amber-200";

                    const statusLabel =
                      app.status === "pending"
                        ? "Pending review"
                        : app.status === "active"
                          ? "Approved"
                          : app.status;

                    return (
                      <article
                        key={app.id}
                        className={`glass-light rounded-3xl p-5 sm:p-6 border-l-4 ${accent} space-y-5`}
                      >
                        {/* Header */}
                        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 pb-4 border-b border-slate-100">
                          <div className="flex items-start gap-3.5 min-w-0">
                            <span className="h-11 w-11 shrink-0 rounded-2xl bg-gradient-to-br from-indigo-50 to-teal-100 text-indigo-800 font-bold text-sm flex items-center justify-center border border-indigo-200/70">
                              {initials(applicantName)}
                            </span>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <h2 className="font-extrabold text-slate-900 text-lg tracking-tight">
                                  {applicantName}
                                </h2>
                                <span
                                  className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full border capitalize ${statusBadge}`}
                                >
                                  <span
                                    className={`h-1.5 w-1.5 rounded-full ${
                                      app.status === "active"
                                        ? "bg-emerald-500"
                                        : app.status === "rejected"
                                          ? "bg-rose-500"
                                          : "bg-amber-500"
                                    }`}
                                  />
                                  {statusLabel}
                                  {app.status === "active" &&
                                  app.waiting_period_days > 0
                                    ? ` · ${app.waiting_period_days}d wait`
                                    : ""}
                                </span>
                              </div>
                              <p className="mt-1 text-sm text-slate-600">
                                Plan:{" "}
                                <span className="font-semibold text-indigo-800">
                                  {app.plan?.name}
                                </span>{" "}
                                · Applied {formatAppDate(app.created_at)}
                              </p>
                            </div>
                          </div>

                          <div className="sm:text-right shrink-0 space-y-1">
                            <p className="text-lg font-extrabold text-slate-900">
                              {Number(app.premium) > 0
                                ? formatMoney(Number(app.premium))
                                : "Free"}
                            </p>
                            <div className="flex flex-wrap sm:justify-end items-center gap-1.5 text-[11px]">
                              {app.payment_status === "paid" ? (
                                <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                                  Paid · {app.payment_method.toUpperCase()}
                                </span>
                              ) : app.payment_status === "refunded" ? (
                                <span className="px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200 font-semibold">
                                  Refunded · {app.payment_method.toUpperCase()}
                                </span>
                              ) : (
                                <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 font-semibold">
                                  Unpaid
                                </span>
                              )}
                              {app.razorpay_payment_id && (
                                <span className="font-mono text-[11px] text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
                                  {app.razorpay_payment_id}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Personal & Medical details */}
                        {info && (
                          <div className="grid gap-4 lg:grid-cols-2">
                            <div className="rounded-2xl bg-slate-50/90 border border-slate-200/80 p-4 space-y-3">
                              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                Personal details
                              </p>
                              <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
                                <div>
                                  <dt className="text-[11px] font-semibold text-slate-400">
                                    Date of birth
                                  </dt>
                                  <dd className="font-semibold text-slate-800">
                                    {formatAppDate(info.date_of_birth)}
                                  </dd>
                                </div>
                                <div>
                                  <dt className="text-[11px] font-semibold text-slate-400">
                                    Gender
                                  </dt>
                                  <dd className="font-semibold text-slate-800 capitalize">
                                    {info.gender}
                                  </dd>
                                </div>
                                <div>
                                  <dt className="text-[11px] font-semibold text-slate-400">
                                    Mobile
                                  </dt>
                                  <dd className="font-semibold text-slate-800">
                                    <a
                                      href={`tel:${info.mobile_number}`}
                                      className="hover:text-teal-700"
                                    >
                                      {info.mobile_number}
                                    </a>
                                  </dd>
                                </div>
                                <div className="min-w-0">
                                  <dt className="text-[11px] font-semibold text-slate-400">
                                    Email
                                  </dt>
                                  <dd className="font-semibold text-slate-800 truncate">
                                    <a
                                      href={`mailto:${info.email}`}
                                      className="hover:text-teal-700"
                                    >
                                      {info.email}
                                    </a>
                                  </dd>
                                </div>
                                <div className="col-span-2">
                                  <dt className="text-[11px] font-semibold text-slate-400">
                                    Residential address
                                  </dt>
                                  <dd className="font-medium text-slate-800">
                                    {info.residential_address}
                                  </dd>
                                </div>
                              </dl>
                            </div>

                            <div className="rounded-2xl bg-slate-50/90 border border-slate-200/80 p-4 space-y-3">
                              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                Medical declaration
                              </p>

                              <div>
                                <p className="text-[11px] font-semibold text-slate-400 mb-1.5">
                                  Pre-existing conditions
                                </p>
                                {info.has_preexisting_disease ? (
                                  <div className="flex flex-wrap gap-1.5">
                                    {info.preexisting_conditions.map((cond) => (
                                      <span
                                        key={cond}
                                        className="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-xs font-semibold"
                                      >
                                        {cond}
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-semibold">
                                    ✓ None declared
                                  </span>
                                )}
                              </div>

                              {info.approximate_diagnosis_date && (
                                <div>
                                  <p className="text-[11px] font-semibold text-slate-400">
                                    Approximate diagnosis date
                                  </p>
                                  <p className="text-sm font-semibold text-slate-800">
                                    {formatAppDate(
                                      info.approximate_diagnosis_date
                                    )}
                                  </p>
                                </div>
                              )}

                              <div>
                                <p className="text-[11px] font-semibold text-slate-400 mb-1">
                                  Current medication / treatment
                                </p>
                                {info.currently_on_medication ? (
                                  <div className="rounded-xl bg-white border border-slate-200 px-3 py-2 text-xs text-slate-800">
                                    {info.medication_details || "Yes"}
                                  </div>
                                ) : (
                                  <span className="inline-block px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold">
                                    No
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Decision summary for reviewed apps */}
                        {app.status !== "pending" &&
                          (app.provider_note || app.waiting_period_ends_at) && (
                            <div className="rounded-2xl bg-slate-50 border border-slate-200/80 px-4 py-3 text-xs text-slate-700 flex flex-wrap gap-x-6 gap-y-1">
                              {app.waiting_period_ends_at && (
                                <span>
                                  <span className="font-semibold text-slate-900">
                                    Waiting period ends:
                                  </span>{" "}
                                  {formatAppDate(app.waiting_period_ends_at)}
                                </span>
                              )}
                              {app.provider_note && (
                                <span>
                                  <span className="font-semibold text-slate-900">
                                    Underwriting note:
                                  </span>{" "}
                                  {app.provider_note}
                                </span>
                              )}
                            </div>
                          )}

                        {/* Underwriting decision controls */}
                        {app.status === "pending" && (
                          <div className="rounded-2xl bg-slate-50/85 border border-slate-200/80 p-4 flex flex-col lg:flex-row lg:items-end gap-4">
                            <div>
                              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                                Waiting period
                              </label>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <div className="relative">
                                  <input
                                    type="number"
                                    min={0}
                                    max={3650}
                                    value={daysVal}
                                    onChange={(e) =>
                                      setWaitingDaysById((prev) => ({
                                        ...prev,
                                        [app.id]: e.target.value,
                                      }))
                                    }
                                    className="w-24 rounded-xl border border-slate-300 bg-white pl-3 pr-11 py-2 text-sm font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none"
                                  />
                                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400">
                                    days
                                  </span>
                                </div>
                                {["0", "30", "90", "180", "365"].map(
                                  (preset) => (
                                    <button
                                      key={preset}
                                      type="button"
                                      onClick={() =>
                                        setWaitingDaysById((prev) => ({
                                          ...prev,
                                          [app.id]: preset,
                                        }))
                                      }
                                      className={`px-2.5 py-2 text-xs font-semibold rounded-xl border transition ${
                                        daysVal === preset
                                          ? "bg-indigo-600 border-indigo-600 text-white"
                                          : "bg-white border-slate-200 text-slate-600 hover:bg-slate-100"
                                      }`}
                                    >
                                      {preset}d
                                    </button>
                                  )
                                )}
                              </div>
                            </div>

                            <div className="flex-1 min-w-[200px]">
                              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                                Underwriting note (optional)
                              </label>
                              <input
                                type="text"
                                value={noteById[app.id] || ""}
                                onChange={(e) =>
                                  setNoteById((prev) => ({
                                    ...prev,
                                    [app.id]: e.target.value,
                                  }))
                                }
                                placeholder="e.g. Standard 30-day waiting period applied"
                                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
                              />
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={busyAppId === app.id}
                                onClick={() =>
                                  void decideApplication(app.id, "approve")
                                }
                                className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-sm font-semibold shadow-xs disabled:opacity-50 transition"
                              >
                                {busyAppId === app.id
                                  ? "Saving..."
                                  : "Approve & Set Waiting Period"}
                              </button>
                              <button
                                type="button"
                                disabled={busyAppId === app.id}
                                onClick={() =>
                                  void decideApplication(app.id, "reject")
                                }
                                className="rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 px-4 py-2 text-sm font-semibold disabled:opacity-50 transition"
                              >
                                Reject
                              </button>
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* TAB 4: CLAIMS (HOSPITAL-APPROVED) */}
          {activeTab === "claims" && (
            <section className="space-y-5 animate-fade-up">
              <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
                <div>
                  <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
                    Claims (hospital-approved)
                  </h1>
                  <p className="mt-1 text-sm text-slate-600">
                    Review verified hospital pre-authorizations and settle
                    approved claims.
                  </p>
                </div>

                <div className="inline-flex self-start sm:self-auto rounded-xl border border-slate-200 bg-white/95 p-1 shadow-xs">
                  {(
                    [
                      ["review", "To review"],
                      ["payment", "Payment"],
                      ["all", "All"],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setClaimView(k)}
                      className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition ${
                        claimView === k
                          ? "bg-indigo-600 text-white shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {claims.length === 0 ? (
                <div className="glass-light rounded-3xl p-12 text-center">
                  <p className="font-bold text-slate-900">No claims here.</p>
                  <p className="mt-1 text-sm text-slate-600">
                    Hospital-approved claims in this queue will appear here.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {claims.map((c) => {
                    const patientLabel =
                      c.patient_name || `Patient #${c.patient}`;
                    const planLabel = c.plan_name || `Plan #${c.plan}`;
                    return (
                      <article
                        key={c.id}
                        className="glass-light rounded-3xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-5"
                      >
                        <div className="min-w-0 flex-1 space-y-3">
                          <h2 className="font-extrabold text-slate-900 text-lg">
                            {c.procedure}
                          </h2>
                          <p className="text-sm text-slate-600">
                            {patientLabel} · {c.hospital_name} · {planLabel}
                          </p>
                          {c.description && (
                            <p className="text-sm text-slate-600">
                              {c.description}
                            </p>
                          )}

                          {c.documents && c.documents.length > 0 && (
                            <div className="grid sm:grid-cols-2 gap-2.5 pt-1">
                              {c.documents.map((d) => {
                                const meta = parseDocMeta(d.url);
                                return (
                                  <a
                                    key={d.id}
                                    href={d.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-white/95 hover:border-indigo-400 px-3 py-2 transition"
                                  >
                                    <span
                                      className={`h-8 w-10 shrink-0 rounded-lg text-[10px] font-extrabold flex items-center justify-center border ${
                                        meta.isPdf
                                          ? "bg-rose-50 text-rose-700 border-rose-200"
                                          : "bg-sky-50 text-sky-700 border-sky-200"
                                      }`}
                                    >
                                      {meta.ext.slice(0, 4)}
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <p className="text-xs font-bold text-slate-900 truncate">
                                        {DOC_LABELS[d.doc_type] || d.doc_type}
                                      </p>
                                      <p className="text-[11px] text-slate-500 truncate">
                                        {meta.filename}
                                      </p>
                                    </div>
                                  </a>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        <div className="shrink-0 lg:w-52 lg:pl-6 lg:border-l lg:border-slate-200/70 flex flex-row lg:flex-col items-center lg:items-end justify-between gap-3 pt-3 lg:pt-0 border-t lg:border-t-0 border-slate-100">
                          <div className="lg:text-right">
                            <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                              Claim amount
                            </span>
                            <span className="text-2xl font-extrabold text-slate-900">
                              {formatMoney(
                                c.approved_amount ?? c.estimated_amount
                              )}
                            </span>
                          </div>

                          {c.insurer_status === "pending" && (
                            <div className="flex items-center gap-2 lg:w-full">
                              <button
                                type="button"
                                onClick={() =>
                                  void claimAction(c.id, "decide", {
                                    decision: "approve",
                                  })
                                }
                                className="flex-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-sm font-semibold transition"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRejectClaimTarget(c);
                                  setRejectClaimReason("");
                                }}
                                className="flex-1 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 px-3.5 py-2 text-sm font-semibold transition"
                              >
                                Reject
                              </button>
                            </div>
                          )}

                          {c.insurer_status === "approved" &&
                            c.payment_status === "processing" && (
                              <button
                                type="button"
                                onClick={() => void payWithRazorpay(c)}
                                disabled={payingClaimId === c.id}
                                className="lg:w-full rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 text-sm font-semibold disabled:opacity-50 transition"
                              >
                                {payingClaimId === c.id
                                  ? "Opening Razorpay..."
                                  : "Pay with Razorpay"}
                              </button>
                            )}

                          {c.payment_status === "paid" && (
                            <span className="text-xs font-semibold px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                              Paid
                              {c.payment_reference
                                ? ` · ${c.payment_reference}`
                                : ""}
                            </span>
                          )}

                          {c.insurer_status === "rejected" && (
                            <span className="text-xs font-semibold px-3 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                              Rejected
                            </span>
                          )}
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

      {/* Rename insurer modal */}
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
            onSubmit={saveInsurerName}
            className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-6 sm:p-7"
          >
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  Rename insurance provider
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  This display name appears on all plans and policies.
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
                Provider display name *
              </span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={255}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Star Health Insurance"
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
                className="rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2 text-sm font-semibold disabled:opacity-50 transition"
              >
                {renameSaving ? "Saving..." : "Save name"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reject policy application modal */}
      {rejectAppTarget && (
        <div
          className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 z-50"
          onClick={(e) => {
            if (e.target === e.currentTarget && busyAppId === null) {
              setRejectAppTarget(null);
            }
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void decideApplication(
                rejectAppTarget.id,
                "reject",
                rejectAppReason.trim() || "Application declined by insurer"
              );
            }}
            className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-6 sm:p-7"
          >
            <h2 className="text-xl font-bold text-slate-900">
              Reject application
            </h2>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              {rejectAppTarget.application?.full_name ||
                rejectAppTarget.owner_username}{" "}
              — {rejectAppTarget.plan?.name}. Paid premiums will be refunded
              automatically.
            </p>
            <label className="block mb-5">
              <span className="text-sm font-semibold text-slate-700">
                Reason for rejection (shown to the patient) *
              </span>
              <textarea
                rows={3}
                required
                maxLength={255}
                value={rejectAppReason}
                onChange={(e) => setRejectAppReason(e.target.value)}
                placeholder="Explain why the application was declined"
                className={INPUT_CLS}
                autoFocus
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busyAppId === rejectAppTarget.id}
                onClick={() => setRejectAppTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyAppId === rejectAppTarget.id}
                className="rounded-xl bg-rose-600 hover:bg-rose-700 text-white px-5 py-2 text-sm font-semibold disabled:opacity-50"
              >
                {busyAppId === rejectAppTarget.id
                  ? "Rejecting..."
                  : "Reject & Refund"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reject claim modal */}
      {rejectClaimTarget && (
        <div
          className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 z-50"
          onClick={(e) => {
            if (e.target === e.currentTarget) setRejectClaimTarget(null);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void claimAction(rejectClaimTarget.id, "decide", {
                decision: "reject",
                note: rejectClaimReason.trim(),
              });
            }}
            className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-6 sm:p-7"
          >
            <h2 className="text-xl font-bold text-slate-900">Reject claim</h2>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              {rejectClaimTarget.procedure} · {rejectClaimTarget.hospital_name}
            </p>
            <label className="block mb-5">
              <span className="text-sm font-semibold text-slate-700">
                Reason for rejection (shown to the patient) *
              </span>
              <textarea
                rows={3}
                required
                maxLength={255}
                value={rejectClaimReason}
                onChange={(e) => setRejectClaimReason(e.target.value)}
                placeholder="Explain why this claim was rejected"
                className={INPUT_CLS}
                autoFocus
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectClaimTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-rose-600 hover:bg-rose-700 text-white px-5 py-2 text-sm font-semibold"
              >
                Confirm reject
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Register new policy modal */}
      {showForm && (
        <div
          className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) setShowForm(false);
          }}
        >
          <form
            onSubmit={submit}
            className="bg-white rounded-3xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 sm:p-7 my-6"
          >
            <div className="flex items-start justify-between gap-3 mb-5 pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  Register new policy
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Publish a new health insurance plan for patients.
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => setShowForm(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                ✕
              </button>
            </div>

            {formError && (
              <p
                role="alert"
                className="mb-4 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700"
              >
                {formError}
              </p>
            )}

            <div className="space-y-4">
              {field("name", "Policy name *", { required: true })}

              <div className="grid sm:grid-cols-2 gap-3.5">
                <label className="block">
                  <span className="text-sm font-semibold text-slate-700">
                    Scheme type
                  </span>
                  <select
                    value={form.scheme_type}
                    onChange={(e) =>
                      setForm({ ...form, scheme_type: e.target.value })
                    }
                    className={INPUT_CLS}
                  >
                    {SCHEMES.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>

                {field("co_pay_percent", "Co-pay % (optional)", {
                  type: "number",
                  min: 0,
                  max: 100,
                  step: "0.01",
                })}
              </div>

              <div className="grid sm:grid-cols-2 gap-3.5">
                {field("sum_insured", "Sum insured (₹) *", {
                  type: "number",
                  min: 0,
                  step: "0.01",
                  required: true,
                })}
                {field("annual_premium", "Annual premium (₹) *", {
                  type: "number",
                  min: 0,
                  step: "0.01",
                  required: true,
                })}
              </div>

              <div className="grid sm:grid-cols-2 gap-3.5">
                <label className="block">
                  <span className="text-sm font-semibold text-slate-700">
                    Room category
                  </span>
                  <select
                    value={form.room_category}
                    onChange={(e) =>
                      setForm({ ...form, room_category: e.target.value })
                    }
                    className={INPUT_CLS}
                  >
                    <option value="general">General ward</option>
                    <option value="semi_private">Semi-private</option>
                    <option value="private">Private</option>
                  </select>
                </label>

                {field("cap_per_day", "Room cap per day (₹) *", {
                  type: "number",
                  min: 0,
                  required: true,
                })}
              </div>

              <div className="grid sm:grid-cols-2 gap-3.5">
                <label className="block">
                  <span className="text-sm font-semibold text-slate-700">
                    ICU covered
                  </span>
                  <select
                    value={form.icu_covered}
                    onChange={(e) =>
                      setForm({ ...form, icu_covered: e.target.value })
                    }
                    className={INPUT_CLS}
                  >
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                  </select>
                </label>

                {form.icu_covered === "yes" &&
                  field("icu_cap_per_day", "ICU cap per day (₹) *", {
                    type: "number",
                    min: 0,
                    required: true,
                  })}
              </div>

              {field("covered", "Covered procedures (comma separated)")}
              {field("excluded", "Exclusions (comma separated)")}
            </div>

            <div className="flex justify-end gap-2 mt-6 pt-4 border-t border-slate-100">
              <button
                type="button"
                disabled={saving}
                onClick={() => setShowForm(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2 text-sm font-semibold disabled:opacity-50 transition"
              >
                {saving ? "Registering..." : "Register policy"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}