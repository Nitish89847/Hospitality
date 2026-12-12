"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

type RoomEligibility = {
  category?: string;
  cap_per_day?: number;
  icu_covered?: boolean;
  icu_cap_per_day?: number;
};

type Plan = {
  id: number;
  name: string;
  scheme_type: string;
  sum_insured: string;
  room_eligibility: RoomEligibility | null;
  covered_procedures: string[] | null;
  exclusions: string[] | null;
  co_pay_percent: string;
};

type Insurer = {
  id: number;
  name: string;
  insurer_type: string;
  plans: Plan[];
};

type MyPolicy = {
  id: number;
  policy_number: string;
  insurer_id: number;
  insurer_name: string;
  plan: Plan;
  is_active: boolean;
  created_at: string;
};

type Status = "loading" | "ready" | "forbidden" | "error";

const SCHEME_LABELS: Record<string, string> = {
  private: "Private",
  ESI: "ESI",
  "PM-JAY": "PM-JAY",
  state_scheme: "State Scheme",
};

function formatINR(value: string | number | undefined | null) {
  if (value === undefined || value === null) return "-";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(Number(value));
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function pretty(text: string) {
  return text.replace(/_/g, " ");
}

function authHeaders(): HeadersInit {
  const token = sessionStorage.getItem("access_token");
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
}

export default function PatientDashboard() {
  const router = useRouter();
  const [insurers, setInsurers] = useState<Insurer[]>([]);
  const [myPolicies, setMyPolicies] = useState<MyPolicy[]>([]);
  const [policiesError, setPoliciesError] = useState(false);
  const [status, setStatus] = useState<Status>("loading");
  const [search, setSearch] = useState("");
  const [scheme, setScheme] = useState("all");
  const [expandedPlan, setExpandedPlan] = useState<number | null>(null);
  const [enrollingId, setEnrollingId] = useState<number | null>(null);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Plan ids the patient is already enrolled in
  const enrolledPlans = useMemo(
    () => new Set(myPolicies.map((p) => p.plan?.id)),
    [myPolicies]
  );

  async function loadMyPolicies() {
    try {
      const res = await fetch(`${API_URL}/api/insurance/insurers/my-policies/`, {
        headers: authHeaders(),
      });
      if (res.ok) {
        setMyPolicies(await res.json());
        setPoliciesError(false);
      } else {
        setPoliciesError(true);
      }
    } catch {
      setPoliciesError(true);
    }
  }

  useEffect(() => {
    async function load() {
      const token = sessionStorage.getItem("access_token");
      if (!token) {
        router.replace("/login");
        return;
      }
      try {
        const [insurersRes, policiesRes] = await Promise.all([
          fetch(`${API_URL}/api/insurance/insurers/`, { headers: authHeaders() }),
          fetch(`${API_URL}/api/insurance/insurers/my-policies/`, { headers: authHeaders() }),
        ]);

        if (insurersRes.status === 401 || policiesRes.status === 401) {
          sessionStorage.clear();
          router.replace("/login");
          return;
        }
        if (insurersRes.status === 403) {
          setStatus("forbidden");
          return;
        }
        if (!insurersRes.ok) throw new Error("Failed to load insurers");

        setInsurers(await insurersRes.json());

        // my-policies failing should not stop the plans from showing
        if (policiesRes.ok) {
          setMyPolicies(await policiesRes.json());
        } else {
          setPoliciesError(true);
        }
        setStatus("ready");
      } catch {
        setStatus("error");
      }
    }
    load();
  }, [router]);

  function logout() {
    sessionStorage.clear();
    router.push("/login");
  }

  async function enroll(insurerId: number, planId: number) {
    setEnrollingId(planId);
    setMessage(null);
    try {
      const res = await fetch(`${API_URL}/api/insurance/insurers/${insurerId}/enroll/`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ plan_id: planId }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setMyPolicies((prev) => [data as MyPolicy, ...prev]);
        setMessage({ type: "success", text: "You are now enrolled in this plan." });
      } else if (res.status === 400) {
        await loadMyPolicies();
        setMessage({ type: "error", text: data.detail || "Already enrolled." });
      } else {
        setMessage({ type: "error", text: data.detail || "Enrollment failed." });
      }
    } catch {
      setMessage({ type: "error", text: "Network error. Please try again." });
    } finally {
      setEnrollingId(null);
    }
  }

  const schemeOptions = useMemo(() => {
    const set = new Set<string>();
    insurers.forEach((i) => i.plans.forEach((p) => set.add(p.scheme_type)));
    return Array.from(set);
  }, [insurers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return insurers
      .map((ins) => {
        const insurerMatches = ins.name.toLowerCase().includes(q);
        const plans = ins.plans.filter(
          (p) =>
            (scheme === "all" || p.scheme_type === scheme) &&
            (insurerMatches || p.name.toLowerCase().includes(q))
        );
        return { ...ins, plans };
      })
      .filter((ins) => ins.plans.length > 0);
  }, [insurers, search, scheme]);

  if (status === "loading") {
    return (
      <main className="min-h-screen flex items-center justify-center bg-gray-50">
        <p className="text-gray-600">Loading plans...</p>
      </main>
    );
  }

  if (status === "forbidden") {
    return (
      <main className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="bg-white p-8 rounded-lg shadow-md max-w-sm text-center">
          <h1 className="text-xl font-semibold text-gray-900 mb-2">Patients only</h1>
          <p className="text-gray-600 text-sm mb-4">
            This dashboard is only available to patient accounts.
          </p>
          <button
            onClick={logout}
            className="bg-blue-600 text-white rounded px-4 py-2 font-medium hover:bg-blue-700"
          >
            Log out
          </button>
        </div>
      </main>
    );
  }

  if (status === "error") {
    return (
      <main className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="bg-white p-8 rounded-lg shadow-md max-w-sm text-center">
          <p className="text-red-600 mb-4">Could not load insurance plans.</p>
          <button
            onClick={() => window.location.reload()}
            className="bg-blue-600 text-white rounded px-4 py-2 font-medium hover:bg-blue-700"
          >
            Retry
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-gray-50">

      <div className="max-w-5xl mx-auto px-4 py-6">
        {/* My policies */}
        <section className="mb-8">
          <h2 className="text-lg font-medium text-gray-900 mb-3">
            My policies ({myPolicies.length})
          </h2>
          {policiesError && (
            <p className="mb-3 rounded px-4 py-2 text-sm bg-red-50 text-red-700 border border-red-200">
              Could not load your enrolled policies. Plans below are still available.
            </p>
          )}
          {myPolicies.length === 0 ? (
            <p className="text-sm text-gray-600 bg-white rounded-lg shadow-sm p-4">
              You are not enrolled in any plan yet. Pick one below.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {myPolicies.map((pol) => (
                <div key={pol.id} className="bg-white rounded-lg shadow-sm border p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-gray-900">{pol.insurer_name}</p>
                      <p className="text-sm text-gray-700">{pol.plan?.name}</p>
                    </div>
                    <span
                      className={`text-xs px-2 py-1 rounded ${
                        pol.is_active
                          ? "bg-green-50 text-green-700"
                          : "bg-gray-100 text-gray-600"
                      }`}
                    >
                      {pol.is_active ? "Active" : "Inactive"}
                    </span>
                  </div>
                  <p className="text-sm text-gray-600 mt-2">
                    {SCHEME_LABELS[pol.plan?.scheme_type] || pol.plan?.scheme_type} · Cover{" "}
                    {formatINR(pol.plan?.sum_insured)} · Co-pay {Number(pol.plan?.co_pay_percent)}%
                  </p>
                  <p className="text-xs text-gray-500 mt-1">
                    Enrolled {formatDate(pol.created_at)}
                    {pol.policy_number && ` · Policy no. ${pol.policy_number}`}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Browse plans */}
        <h2 className="text-lg font-medium text-gray-900 mb-1">Insurance plans</h2>
        <p className="text-sm text-gray-600 mb-4">
          Compare plans from different insurers and enroll in the one that fits you.
        </p>

        <div className="flex flex-col sm:flex-row gap-3 mb-4">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search insurer or plan..."
            className="flex-1 border rounded px-3 py-2 text-gray-900 bg-white"
          />
          <select
            value={scheme}
            onChange={(e) => setScheme(e.target.value)}
            className="border rounded px-3 py-2 text-gray-900 bg-white"
          >
            <option value="all">All schemes</option>
            {schemeOptions.map((s) => (
              <option key={s} value={s}>
                {SCHEME_LABELS[s] || s}
              </option>
            ))}
          </select>
        </div>

        {message && (
          <div
            className={`mb-4 rounded px-4 py-2 text-sm ${
              message.type === "success"
                ? "bg-green-50 text-green-700 border border-green-200"
                : "bg-red-50 text-red-700 border border-red-200"
            }`}
          >
            {message.text}
          </div>
        )}

        {filtered.length === 0 ? (
          <p className="text-gray-600 text-center py-12">No plans match your search.</p>
        ) : (
          <div className="space-y-6">
            {filtered.map((ins) => (
              <section key={ins.id} className="bg-white rounded-lg shadow-md p-5">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-lg font-semibold text-gray-900">{ins.name}</h3>
                  <span className="text-xs px-2 py-1 rounded bg-gray-100 text-gray-700">
                    {ins.insurer_type === "government" ? "Government" : "Private"}
                  </span>
                </div>

                <div className="space-y-3">
                  {ins.plans.map((plan) => {
                    const open = expandedPlan === plan.id;
                    const enrolled = enrolledPlans.has(plan.id);
                    const room = plan.room_eligibility || {};
                    const procedures = plan.covered_procedures || [];
                    const exclusions = plan.exclusions || [];
                    return (
                      <div key={plan.id} className="border rounded-lg">
                        <div className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                          <div>
                            <p className="font-medium text-gray-900">{plan.name}</p>
                            <p className="text-sm text-gray-600">
                              {SCHEME_LABELS[plan.scheme_type] || plan.scheme_type} · Cover{" "}
                              {formatINR(plan.sum_insured)} · Co-pay {Number(plan.co_pay_percent)}%
                            </p>
                          </div>
                          <div className="flex gap-2">
                            <button
                              onClick={() => setExpandedPlan(open ? null : plan.id)}
                              className="border rounded px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
                            >
                              {open ? "Hide details" : "View details"}
                            </button>
                            <button
                              onClick={() => enroll(ins.id, plan.id)}
                              disabled={enrolled || enrollingId === plan.id}
                              className="bg-blue-600 text-white rounded px-3 py-1.5 text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
                            >
                              {enrolled
                                ? "Enrolled"
                                : enrollingId === plan.id
                                ? "Enrolling..."
                                : "Enroll"}
                            </button>
                          </div>
                        </div>

                        {open && (
                          <div className="border-t px-4 py-4 grid gap-4 sm:grid-cols-3 text-sm">
                            <div>
                              <h4 className="font-medium text-gray-900 mb-1">Room eligibility</h4>
                              <ul className="text-gray-700 space-y-0.5">
                                {room.category && <li>Category: {pretty(room.category)}</li>}
                                {room.cap_per_day !== undefined && (
                                  <li>Room cap: {formatINR(room.cap_per_day)}/day</li>
                                )}
                                {room.icu_covered !== undefined && (
                                  <li>ICU: {room.icu_covered ? "Covered" : "Not covered"}</li>
                                )}
                                {room.icu_cap_per_day !== undefined && (
                                  <li>ICU cap: {formatINR(room.icu_cap_per_day)}/day</li>
                                )}
                              </ul>
                            </div>
                            <div>
                              <h4 className="font-medium text-gray-900 mb-1">Covered procedures</h4>
                              {procedures.length ? (
                                <ul className="list-disc list-inside text-gray-700">
                                  {procedures.map((p) => (
                                    <li key={p}>{pretty(p)}</li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="text-gray-500">None listed</p>
                              )}
                            </div>
                            <div>
                              <h4 className="font-medium text-gray-900 mb-1">Exclusions</h4>
                              {exclusions.length ? (
                                <ul className="list-disc list-inside text-gray-700">
                                  {exclusions.map((x) => (
                                    <li key={x}>{pretty(x)}</li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="text-gray-500">None listed</p>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}