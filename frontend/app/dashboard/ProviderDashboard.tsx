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
  patient: string;
  hospital_name: string;
  plan: string;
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
  text.split(",").map((item) => item.trim()).filter(Boolean);

const PERIODS: { key: Period; label: string }[] = [
  { key: "week", label: "Weekly" },
  { key: "month", label: "Monthly" },
  { key: "year", label: "Yearly" },
];

// Shown until the server returns figures.
const EMPTY = {
  gross_written_premium: { value: 0, change: null as number | null },
  active_policies: { value: 0, change: null as number | null },
  pending_underwriting: { value: 0 },
};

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

function errorText(data: any, fallback: string) {
  if (typeof data?.detail === "string") return data.detail;
  const first = data && Object.values(data)[0];
  if (Array.isArray(first)) return first.join(" ");
  if (typeof first === "string") return first;
  return fallback;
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
    return <span className="text-sm text-gray-500">No prior data</span>;
  }

  const up = change > 0;
  const color =
    change === 0
      ? "text-gray-500"
      : (lowerIsBetter ? !up : up)
        ? "text-green-600"
        : "text-red-600";

  return (
    <span className={`text-sm font-medium ${color}`}>
      {up ? "+" : ""}
      {change.toFixed(1)}
      {unit}
    </span>
  );
}

export default function ProviderDashboard() {
  const router = useRouter();

  const [period, setPeriod] = useState<Period>("month");
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [plans, setPlans] = useState<Plan[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  // Policy applications (underwriting)
  const [applications, setApplications] = useState<PolicyApplicationItem[]>([]);
  const [appView, setAppView] = useState<"pending" | "active" | "rejected" | "all">("pending");
  const [waitingDaysById, setWaitingDaysById] = useState<Record<number, string>>({});
  const [noteById, setNoteById] = useState<Record<number, string>>({});

  // Claims
  const [claims, setClaims] = useState<InsClaim[]>([]);
  const [claimView, setClaimView] = useState<"review" | "payment" | "all">(
    "review",
  );
  const [payingClaimId, setPayingClaimId] = useState<number | null>(null);

  const loadStats = useCallback(
    async (p: Period) => {
      setLoading(true);
      setError("");

      try {
        const res = await fetch(
          `${API_URL}/api/insurance/provider/stats/?period=${p}`,
          { headers: authHeaders() },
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

        const data = await res.json().catch(() => ({}));

        if (!res.ok) {
          const msg: string = data.detail || "";
          setError(msg.includes("No insurer company") ? "" : msg);
          return;
        }

        setStats(data);
      } catch {
        setError("Network error. Please try again.");
      } finally {
        setLoading(false);
      }
    },
    [router],
  );

  useEffect(() => {
    loadStats(period);
  }, [period, loadStats]);

  const loadPlans = useCallback(async () => {
    try {
      const res = await fetch(
        `${API_URL}/api/insurance/provider/plans/`,
        { headers: authHeaders() },
      );

      if (res.ok) setPlans(await res.json());
    } catch {
      // Keep the dashboard usable if plans cannot be loaded.
    }
  }, []);

  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  const loadApplications = useCallback(async () => {
    try {
      const res = await fetch(
        `${API_URL}/api/insurance/provider/applications/?status=${appView}`,
        { headers: authHeaders() },
      );
      if (res.ok) setApplications(await res.json());
    } catch {
      // Retries when tab changes or page reloads.
    }
  }, [appView]);

  useEffect(() => {
    loadApplications();
  }, [loadApplications]);

  async function decideApplication(id: number, decision: "approve" | "reject") {
    const waitingDays = Number(waitingDaysById[id] ?? "30");
    let note = noteById[id] || "";
    if (decision === "reject" && !note.trim()) {
      note = window.prompt("Reason for rejection (shown to the patient)") || "";
    }

    try {
      const res = await fetch(
        `${API_URL}/api/insurance/provider/applications/${id}/decide/`,
        {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify(
            decision === "approve"
              ? { decision, waiting_period_days: waitingDays, note }
              : { decision, note },
          ),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(errorText(data, "Could not update the application."));
        return;
      }

      setError("");
      setNotice(
        decision === "approve"
          ? `Application #${id} approved with a ${waitingDays}-day waiting period.`
          : data.payment_status === "refunded"
            ? `Application #${id} rejected and refund issued${data.refund_id ? ` (${data.refund_id})` : ""}.`
            : `Application #${id} rejected.`,
      );
      await loadApplications();
      await loadStats(period);
    } catch {
      setError("Network error. Could not update the application.");
    }
  }

  const loadClaims = useCallback(async () => {
    try {
      const res = await fetch(
        `${API_URL}/api/insurance/provider/claims/?view=${claimView}`,
        { headers: authHeaders() },
      );

      if (res.ok) setClaims(await res.json());
    } catch {
      // Claims will be retried when the view changes or the page reloads.
    }
  }, [claimView]);

  useEffect(() => {
    loadClaims();
  }, [loadClaims]);

  async function claimAction(
    id: number,
    path: "decide" | "pay",
    body: Record<string, unknown>,
  ) {
    try {
      const res = await fetch(
        `${API_URL}/api/insurance/provider/claims/${id}/${path}/`,
        {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify(body),
        },
      );

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(errorText(data, "Could not update the claim."));
        return;
      }

      setError("");
      setNotice(
        path === "pay"
          ? `Claim #${id} marked as paid.`
          : `Claim #${id} updated.`,
      );

      await loadClaims();
      await loadStats(period);
    } catch {
      setError("Network error. Could not update the claim.");
    }
  }

  function reject(id: number) {
    const note =
      window.prompt("Reason for rejection (shown to the patient)") || "";

    void claimAction(id, "decide", { decision: "reject", note });
  }

  async function payWithRazorpay(c: InsClaim) {
    setError("");
    setNotice("");
    setPayingClaimId(c.id);

    try {
      const orderRes = await fetch(
        `${API_URL}/api/insurance/provider/claims/${c.id}/pay-order/`,
        {
          method: "POST",
          headers: authHeaders(),
        },
      );

      if (orderRes.status === 401) {
        sessionStorage.clear();
        router.replace("/login");
        return;
      }

      const orderData = await orderRes.json().catch(() => ({}));
      if (!orderRes.ok) {
        setError(errorText(orderData, "Could not start Razorpay payment."));
        setPayingClaimId(null);
        return;
      }

      if (!window.Razorpay) {
        setError(
          "Razorpay checkout failed to load. Please refresh and try again.",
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
        modal: {
          ondismiss: () => setPayingClaimId(null),
        },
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
              },
            );

            if (verifyRes.status === 401) {
              sessionStorage.clear();
              router.replace("/login");
              return;
            }

            const verifyData = await verifyRes.json().catch(() => ({}));
            if (!verifyRes.ok) {
              setError(errorText(verifyData, "Payment verification failed."));
              return;
            }

            setNotice(
              `Claim #${c.id} paid via Razorpay (${response.razorpay_payment_id}).`,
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
              form.icu_covered === "yes"
                ? Number(form.icu_cap_per_day)
                : 0,
          },
          covered_procedures: toList(form.covered),
          exclusions: toList(form.excluded),
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setFormError(
          errorText(data, `Could not register the policy (${res.status}).`),
        );
        return;
      }

      setShowForm(false);
      setNotice(`${data.name} is now available to patients.`);
      loadPlans();
      loadStats(period);
    } catch {
      setFormError("Network error. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const view = stats ?? EMPTY;

  const field = (
    key: keyof typeof EMPTY_FORM,
    label: string,
    props: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <label className="block mb-3">
      <span className="text-sm font-medium text-gray-700">{label}</span>
      <input
        {...props}
        value={form[key]}
        onChange={(e) =>
          setForm({ ...form, [key]: e.target.value })
        }
        className="mt-1 w-full border rounded px-3 py-2 text-gray-900"
      />
    </label>
  );

  return (
    <main className="min-h-screen bg-gray-50">
      <div className="max-w-6xl mx-auto px-4 py-6">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-semibold text-gray-900">
              {stats?.insurer || "Insurance Provider"}
            </h1>
            <p className="text-sm text-gray-600">Portfolio overview</p>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <div className="inline-flex rounded border bg-white overflow-hidden">
              {PERIODS.map((p) => (
                <button
                  key={p.key}
                  onClick={() => setPeriod(p.key)}
                  className={`px-4 py-2 text-sm font-medium ${
                    period === p.key
                      ? "bg-blue-600 text-white"
                      : "text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <button
              onClick={openForm}
              className="bg-blue-600 text-white rounded px-4 py-2 text-sm font-medium hover:bg-blue-700"
            >
              + Register new policy
            </button>
          </div>
        </div>

        {notice && (
          <div className="mb-4 rounded px-4 py-2 text-sm bg-green-50 text-green-700 border border-green-200">
            {notice}
          </div>
        )}

        {error && (
          <div className="mb-4 rounded px-4 py-3 text-sm bg-red-50 text-red-700 border border-red-200">
            {error}
          </div>
        )}

        <div
          className={`grid gap-4 sm:grid-cols-2 lg:grid-cols-3 ${
            loading ? "opacity-60" : ""
          }`}
        >
          <div className="bg-white rounded-lg shadow-sm border p-5">
            <p className="text-sm text-gray-600">Gross Written Premium</p>
            <p className="text-2xl font-semibold text-gray-900 mt-2">
              {formatMoney(view.gross_written_premium.value)}
            </p>
            <div className="mt-2">
              <Change
                change={view.gross_written_premium.change}
                current={view.gross_written_premium.value}
              />
            </div>
          </div>

          <div className="bg-white rounded-lg shadow-sm border p-5">
            <p className="text-sm text-gray-600">Active Policies Issued</p>
            <p className="text-2xl font-semibold text-gray-900 mt-2">
              {view.active_policies.value.toLocaleString(LOCALE)}
            </p>
            <div className="mt-2">
              <Change
                change={view.active_policies.change}
                current={view.active_policies.value}
              />
            </div>
          </div>

          <div className="bg-white rounded-lg shadow-sm border p-5">
            <p className="text-sm text-gray-600">Pending Underwriting</p>
            <p className="text-2xl font-semibold text-gray-900 mt-2">
              {view.pending_underwriting.value}
            </p>
            <p
              className={`mt-2 text-sm font-medium ${
                view.pending_underwriting.value > 0
                  ? "text-amber-600"
                  : "text-green-600"
              }`}
            >
              {view.pending_underwriting.value > 0
                ? "Action Required"
                : "All clear"}
            </p>
          </div>
        </div>

        {stats && (
          <p className="text-xs text-gray-500 mt-3">
            Changes compare the selected period with the {stats.compare_label}.
            Pending underwriting is a live count.
          </p>
        )}

        {!stats && loading && (
          <p className="text-gray-600">Loading dashboard...</p>
        )}

        <section className="bg-white rounded-lg shadow-sm border p-5 mt-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-2">
            Your policies
          </h2>

          {plans.length === 0 ? (
            <p className="text-sm text-gray-600">
              No policies registered yet.
            </p>
          ) : (
            <ul className="divide-y">
              {plans.map((p) => (
                <li
                  key={p.id}
                  className="py-2 flex flex-wrap justify-between gap-2 text-gray-800"
                >
                  <span>{p.name}</span>
                  <span className="text-sm text-gray-600">
                    Cover {formatMoney(Number(p.sum_insured))} · Premium{" "}
                    {formatMoney(Number(p.annual_premium))} a year
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Policy applications (Underwriting) */}
        <section className="bg-white rounded-lg shadow-sm border mt-8">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-4 border-b">
            <h3 className="font-semibold text-gray-900">
              Policy Applications (Underwriting)
            </h3>

            <div className="inline-flex self-start rounded border overflow-hidden">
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
                  onClick={() => setAppView(k)}
                  className={`px-3 py-1.5 text-sm ${
                    appView === k
                      ? "bg-blue-600 text-white"
                      : "text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {applications.length === 0 ? (
            <p className="p-6 text-sm text-gray-600 text-center">
              No policy applications here.
            </p>
          ) : (
            <div className="divide-y">
              {applications.map((app) => {
                const daysVal = waitingDaysById[app.id] ?? "30";
                const info = app.application;
                return (
                  <div key={app.id} className="p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                      <div>
                        <p className="font-medium text-gray-900">
                          {info?.full_name || app.owner_username || `Policy #${app.id}`} —{" "}
                          {app.plan?.name}
                        </p>
                        <p className="text-sm text-gray-600">
                          Premium {formatMoney(Number(app.premium))} ·{" "}
                          {app.payment_status === "paid"
                            ? `Paid (${app.payment_method.toUpperCase()} · ${app.razorpay_payment_id})`
                            : app.payment_status === "refunded"
                              ? `Refunded (${app.payment_method.toUpperCase()} · ${app.razorpay_payment_id})`
                              : "Unpaid"}
                        </p>
                      </div>

                      <span className="text-xs px-2 py-1 rounded bg-gray-100 text-gray-700 self-start capitalize">
                        {app.status}
                        {app.status === "active" && app.waiting_period_days > 0
                          ? ` · ${app.waiting_period_days}d wait`
                          : ""}
                      </span>
                    </div>

                    {info && (
                      <div className="grid gap-3 sm:grid-cols-2 text-sm bg-gray-50 rounded p-3">
                        <div className="space-y-1 text-gray-700">
                          <p className="font-medium text-gray-900">Personal Info</p>
                          <p>DOB: {info.date_of_birth} · Gender: {info.gender}</p>
                          <p>Mobile: {info.mobile_number} · Email: {info.email}</p>
                          <p>Address: {info.residential_address}</p>
                        </div>

                        <div className="space-y-1 text-gray-700">
                          <p className="font-medium text-gray-900">Medical History</p>
                          <p>
                            Pre-existing condition:{" "}
                            {info.has_preexisting_disease
                              ? info.preexisting_conditions.join(", ")
                              : "None declared"}
                          </p>
                          {info.approximate_diagnosis_date && (
                            <p>Approx. diagnosis date: {info.approximate_diagnosis_date}</p>
                          )}
                          <p>
                            Current medication/treatment:{" "}
                            {info.currently_on_medication
                              ? info.medication_details || "Yes"
                              : "No"}
                          </p>
                        </div>
                      </div>
                    )}

                    {app.status === "pending" && (
                      <div className="flex flex-wrap items-end gap-3 pt-1">
                        <div>
                          <label className="block text-xs font-medium text-gray-700 mb-1">
                            Waiting Period (days)
                          </label>
                          <div className="flex items-center gap-1.5">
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
                              className="w-24 border rounded px-2 py-1.5 text-sm text-gray-900"
                            />
                            {["0", "30", "90", "180", "365"].map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() =>
                                  setWaitingDaysById((prev) => ({
                                    ...prev,
                                    [app.id]: preset,
                                  }))
                                }
                                className={`px-2 py-1 text-xs rounded border ${
                                  daysVal === preset
                                    ? "bg-blue-50 border-blue-500 text-blue-700"
                                    : "text-gray-600 hover:bg-gray-50"
                                }`}
                              >
                                {preset}d
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="flex-1 min-w-[180px]">
                          <label className="block text-xs font-medium text-gray-700 mb-1">
                            Insurer note (optional)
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
                            placeholder="Underwriting note"
                            className="w-full border rounded px-2 py-1.5 text-sm text-gray-900"
                          />
                        </div>

                        <div className="flex gap-2">
                          <button
                            onClick={() => void decideApplication(app.id, "approve")}
                            className="bg-green-600 text-white rounded px-3 py-1.5 text-sm hover:bg-green-700"
                          >
                            Approve &amp; Set Waiting Period
                          </button>
                          <button
                            onClick={() => void decideApplication(app.id, "reject")}
                            className="border border-red-300 text-red-700 rounded px-3 py-1.5 text-sm hover:bg-red-50"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Hospital-approved claims */}
        <section className="bg-white rounded-lg shadow-sm border mt-8">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-4 border-b">
            <h3 className="font-semibold text-gray-900">
              Claims (hospital-approved)
            </h3>

            <div className="inline-flex self-start rounded border overflow-hidden">
              {(
                [
                  ["review", "To review"],
                  ["payment", "Payment"],
                  ["all", "All"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => setClaimView(k)}
                  className={`px-3 py-1.5 text-sm ${
                    claimView === k
                      ? "bg-blue-600 text-white"
                      : "text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {claims.length === 0 ? (
            <p className="p-6 text-sm text-gray-600 text-center">
              No claims here.
            </p>
          ) : (
            <div className="divide-y">
              {claims.map((c) => (
                <div
                  key={c.id}
                  className="p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900">{c.procedure}</p>

                    <p className="text-sm text-gray-600">
                      {c.patient} · {c.hospital_name} · {c.plan}
                    </p>

                    {c.description && (
                      <p className="text-sm text-gray-600 mt-1">
                        {c.description}
                      </p>
                    )}

                    {c.documents && c.documents.length > 0 && (
                      <div className="flex flex-wrap gap-3 mt-1">
                        {c.documents.map((d) => (
                          <a
                            key={d.id}
                            href={d.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-xs text-blue-600 underline"
                          >
                            {d.doc_type}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <p className="text-sm font-medium text-gray-900">
                      {formatMoney(
                        c.approved_amount ?? c.estimated_amount,
                      )}
                    </p>

                    {c.insurer_status === "pending" && (
                      <>
                        <button
                          onClick={() =>
                            void claimAction(c.id, "decide", {
                              decision: "approve",
                            })
                          }
                          className="bg-green-600 text-white rounded px-3 py-1.5 text-sm hover:bg-green-700"
                        >
                          Approve
                        </button>

                        <button
                          onClick={() => reject(c.id)}
                          className="border border-red-300 text-red-700 rounded px-3 py-1.5 text-sm hover:bg-red-50"
                        >
                          Reject
                        </button>
                      </>
                    )}

                    {c.insurer_status === "approved" &&
                      c.payment_status === "processing" && (
                        <button
                          onClick={() => void payWithRazorpay(c)}
                          disabled={payingClaimId === c.id}
                          className="bg-blue-600 text-white rounded px-3 py-1.5 text-sm hover:bg-blue-700 disabled:opacity-50"
                        >
                          {payingClaimId === c.id
                            ? "Opening Razorpay..."
                            : "Pay with Razorpay"}
                        </button>
                      )}

                    {c.payment_status === "paid" && (
                      <span className="text-xs px-2 py-1 rounded bg-green-50 text-green-700">
                        Paid{c.payment_reference ? ` · ${c.payment_reference}` : ""}
                      </span>
                    )}

                    {c.insurer_status === "rejected" && (
                      <span className="text-xs px-2 py-1 rounded bg-red-50 text-red-700">
                        Rejected
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {showForm && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={submit}
            className="bg-white rounded-lg shadow-md w-full max-w-md max-h-full overflow-y-auto p-6"
          >
            <h2 className="text-lg font-semibold text-gray-900 mb-4">
              Register new policy
            </h2>

            {formError && (
              <p className="text-red-600 text-sm mb-3">{formError}</p>
            )}

            {field("name", "Policy name", { required: true })}

            <label className="block mb-3">
              <span className="text-sm font-medium text-gray-700">
                Scheme type
              </span>
              <select
                value={form.scheme_type}
                onChange={(e) =>
                  setForm({ ...form, scheme_type: e.target.value })
                }
                className="mt-1 w-full border rounded px-3 py-2 text-gray-900 bg-white"
              >
                {SCHEMES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>

            {field("sum_insured", "Sum insured (₹)", {
              type: "number",
              min: 0,
              step: "0.01",
              required: true,
            })}

            {field("annual_premium", "Annual premium (₹)", {
              type: "number",
              min: 0,
              step: "0.01",
              required: true,
            })}

            {field("co_pay_percent", "Co-pay % (optional)", {
              type: "number",
              min: 0,
              max: 100,
              step: "0.01",
            })}

            <label className="block mb-3">
              <span className="text-sm font-medium text-gray-700">
                Room category
              </span>
              <select
                value={form.room_category}
                onChange={(e) =>
                  setForm({ ...form, room_category: e.target.value })
                }
                className="mt-1 w-full border rounded px-3 py-2 text-gray-900 bg-white"
              >
                <option value="general">General ward</option>
                <option value="semi_private">Semi-private</option>
                <option value="private">Private</option>
              </select>
            </label>

            {field("cap_per_day", "Room cap per day (₹)", {
              type: "number",
              min: 0,
              required: true,
            })}

            <label className="block mb-3">
              <span className="text-sm font-medium text-gray-700">
                ICU covered
              </span>
              <select
                value={form.icu_covered}
                onChange={(e) =>
                  setForm({ ...form, icu_covered: e.target.value })
                }
                className="mt-1 w-full border rounded px-3 py-2 text-gray-900 bg-white"
              >
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            </label>

            {form.icu_covered === "yes" &&
              field("icu_cap_per_day", "ICU cap per day (₹)", {
                type: "number",
                min: 0,
                required: true,
              })}

            {field("covered", "Covered procedures (comma separated)")}
            {field("excluded", "Exclusions (comma separated)")}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="border rounded px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>

              <button
                type="submit"
                disabled={saving}
                className="bg-blue-600 text-white rounded px-4 py-2 text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
              >
                {saving ? "Registering..." : "Register policy"}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}