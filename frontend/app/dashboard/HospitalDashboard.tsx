
"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";
const BASE = `${API_URL}/api/insurance/hospital`;
const CURRENCY = "INR";
const LOCALE = "en-IN";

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
  patient: string;
  insurer: string;
  plan: string;
  procedure: string;
  description?: string;
  insurer_status?: string;
  documents?: {
    id: number;
    doc_type: string;
    url: string;
  }[];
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

const money = (v: number) =>
  new Intl.NumberFormat(LOCALE, {
    style: "currency",
    currency: CURRENCY,
    maximumFractionDigits: 0,
  }).format(v);

function headers(): HeadersInit {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${sessionStorage.getItem("access_token")}`,
  };
}

function errText(data: any, fallback: string) {
  if (typeof data?.detail === "string") return data.detail;

  const first = data && Object.values(data)[0];

  if (Array.isArray(first)) return first.join(" ");

  return fallback;
}

const STATUS_STYLE: Record<string, string> = {
  pending: "bg-amber-50 text-amber-700",
  approved: "bg-green-50 text-green-700",
  rejected: "bg-red-50 text-red-700",
};

export default function HospitalDashboard() {
  const router = useRouter();

  const [stats, setStats] = useState<Stats | null>(null);
  const [preauths, setPreauths] = useState<PreAuth[]>([]);
  const [packages, setPackages] = useState<Pkg[]>([]);
  const [filter, setFilter] = useState<"pending" | "all">("pending");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);

  const [showPkg, setShowPkg] = useState(false);
  const [pName, setPName] = useState("");
  const [pPrice, setPPrice] = useState("");
  const [pCashless, setPCashless] = useState(true);
  const [pSpecialty, setPSpecialty] = useState("");
  const [pDays, setPDays] = useState("");
  const [pRoom, setPRoom] = useState("");
  const [pInclusions, setPInclusions] = useState("");
  const [pkgError, setPkgError] = useState("");

  const call = useCallback(
    async (path: string) => {
      const res = await fetch(`${BASE}/${path}`, {
        headers: headers(),
      });

      if (res.status === 401) {
        sessionStorage.clear();
        router.replace("/login");
        throw new Error("auth");
      }

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(errText(data, "Request failed."));
      }

      return data;
    },
    [router]
  );

  const loadAll = useCallback(async () => {
    try {
      const [s, pk] = await Promise.all([
        call("stats/"),
        call("packages/"),
      ]);

      setStats(s);
      setPackages(pk);
      setError("");
    } catch (e: any) {
      if (e.message !== "auth") setError(e.message);
    }
  }, [call]);

  const loadPreauths = useCallback(async () => {
    try {
      const data = await call(
        filter === "pending" ? "preauths/?status=pending" : "preauths/"
      );

      setPreauths(data);
    } catch (e: any) {
      if (e.message !== "auth") setError(e.message);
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

    const data = await res.json().catch(() => ({}));

    return { ok: res.ok, data };
  }

  async function decide(
    id: number,
    decision: "approve" | "reject"
  ) {
    let note = "";

    if (decision === "reject") {
      const reason = window.prompt(
        "Reason for rejection (shown to the patient)"
      );

      if (reason === null) return;

      note = reason.trim();

      if (!note) {
        setError("Please provide a reason for rejecting this case.");
        return;
      }
    }

    setBusyId(id);
    setNotice("");
    setError("");

    try {
      const { ok, data } = await post(
        `preauths/${id}/decide/`,
        { decision, note }
      );

      if (!ok) {
        setError(errText(data, "Could not update the case."));
        return;
      }

      setNotice(
        `Case #${id} ${
          decision === "approve" ? "approved" : "rejected"
        }.`
      );

      await Promise.all([loadAll(), loadPreauths()]);
    } catch {
      setError("Network error. Could not update the case.");
    } finally {
      setBusyId(null);
    }
  }

  async function toggle(
    id: number,
    field: "is_active" | "cashless_enabled"
  ) {
    try {
      const { ok, data } = await post(`packages/${id}/toggle/`, {
        field,
      });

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

    try {
      const { ok, data } = await post("packages/", {
        name: pName.trim(),
        price: pPrice,
        cashless_enabled: pCashless,
        specialty: pSpecialty,
        stay_days: pDays === "" ? null : Number(pDays),
        room_class: pRoom,
        inclusions: pInclusions.trim(),
      });

      if (!ok) {
        setPkgError(errText(data, "Could not create the package."));
        return;
      }

      setShowPkg(false);
      setNotice(`Package "${pName.trim()}" published.`);

      await loadAll();
    } catch {
      setPkgError("Network error. Could not create the package.");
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
      <main className="min-h-screen flex items-center justify-center bg-gray-50">
        {error ? (
          <div className="text-center max-w-md">
            <p className="text-red-600 mb-4">{error}</p>
            <button
              onClick={() => {
                setError("");
                loadAll();
                loadPreauths();
              }}
              className="bg-blue-600 text-white rounded px-4 py-2 text-sm hover:bg-blue-700"
            >
              Retry
            </button>
          </div>
        ) : (
          <p className="text-gray-600">Loading...</p>
        )}
      </main>
    );
  }

  const {
    pending_preauths: pa,
    approved_claims_mtd: ac,
    packages: pk,
  } = stats;

  return (
    <main className="min-h-screen bg-gray-50">
      <div className="max-w-6xl mx-auto px-4 py-6">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4 mb-6">
          <div>
            {stats.is_verified && (
              <span className="text-xs font-medium px-2 py-1 rounded bg-green-50 text-green-700">
                Verified Hospital Provider Only
              </span>
            )}

            <h1 className="text-2xl font-semibold text-gray-900 mt-2">
              {stats.name}
              {stats.accreditations && ` — ${stats.accreditations}`}
            </h1>

            <h2 className="text-lg text-gray-800">
              Clinical Operations &amp; Pre-Authorization Hub
            </h2>

            <p className="text-sm text-gray-600 max-w-2xl">
              Verify cashless insurance pre-authorizations, and publish
              fixed-rate medical care packages.
            </p>
          </div>

          <button
            onClick={openPkg}
            className="bg-blue-600 text-white rounded px-4 py-2 text-sm font-medium hover:bg-blue-700 whitespace-nowrap"
          >
            + Offer New Care Package / Procedure
          </button>
        </div>

        {notice && (
          <div
            role="status"
            className="mb-4 rounded px-4 py-2 text-sm bg-green-50 text-green-700 border border-green-200"
          >
            {notice}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-4 rounded px-4 py-2 text-sm bg-red-50 text-red-700 border border-red-200"
          >
            {error}
          </div>
        )}

        {/* Dashboard statistics */}
        <div className="grid gap-4 sm:grid-cols-3 mb-8">
          <div className="bg-white rounded-lg shadow-sm border p-5">
            <p className="text-sm text-gray-600">
              Pending Pre-Authorizations
            </p>
            <p className="text-2xl font-semibold text-gray-900 mt-2">
              {pa.count} Cases
            </p>
            <p className="text-sm text-amber-600 font-medium mt-1">
              {money(pa.estimated)} Est.
            </p>
            <p className="text-xs text-gray-600 mt-2">
              Avg. TPA/Insurer turnaround:{" "}
              {pa.avg_turnaround_minutes !== null
                ? `${pa.avg_turnaround_minutes} mins`
                : "no data"}
            </p>
          </div>

          <div className="bg-white rounded-lg shadow-sm border p-5">
            <p className="text-sm text-gray-600">
              Approved Cashless Claims MTD
            </p>
            <p className="text-2xl font-semibold text-gray-900 mt-2">
              {money(ac.value)}
            </p>
            <p
              className={`text-sm font-medium mt-1 ${
                ac.change === null
                  ? "text-gray-500"
                  : ac.change >= 0
                    ? "text-green-600"
                    : "text-red-600"
              }`}
            >
              {ac.change === null
                ? "No prior data"
                : `${ac.change >= 0 ? "+" : ""}${ac.change}%`}
            </p>
            <p className="text-xs text-gray-600 mt-2">
              {ac.clean_claim_rate !== null
                ? `${ac.clean_claim_rate}% clean-claim first-pass approval`
                : "No decided claims yet"}
            </p>
          </div>

          <div className="bg-white rounded-lg shadow-sm border p-5">
            <p className="text-sm text-gray-600">Offered Care Packages</p>
            <p className="text-2xl font-semibold text-gray-900 mt-2">
              {pk.active} Active
            </p>
            <p className="text-sm text-green-600 font-medium mt-1">
              {pk.cashless} Cashless Enabled
            </p>
            <p className="text-xs text-gray-600 mt-2">
              Published to {pk.networks} partnered payer networks
            </p>
          </div>
        </div>

        {/* Pre-authorizations */}
        <section className="bg-white rounded-lg shadow-sm border mb-8">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-4 border-b">
            <h3 className="font-semibold text-gray-900">
              Pre-authorization requests
            </h3>

            <div className="inline-flex rounded border overflow-hidden self-start">
              {(["pending", "all"] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`px-3 py-1.5 text-sm ${
                    filter === f
                      ? "bg-blue-600 text-white"
                      : "text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  {f === "pending" ? "Pending" : "All"}
                </button>
              ))}
            </div>
          </div>

          {preauths.length === 0 ? (
            <p className="p-6 text-sm text-gray-600 text-center">
              No cases to show.
            </p>
          ) : (
            <div className="divide-y">
              {preauths.map((p) => (
                <div
                  key={p.id}
                  className="p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900">
                      {p.procedure}
                    </p>

                    {p.description && (
                      <p className="text-sm text-gray-600 mt-1">
                        {p.description}
                      </p>
                    )}

                    {p.documents && p.documents.length > 0 && (
                      <div className="flex flex-wrap gap-3 mt-1">
                        {p.documents.map((d) => (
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

                    {p.status === "approved" &&
                      p.insurer_status === "pending" && (
                        <p className="text-xs text-blue-600 mt-1">
                          Sent to insurer for approval
                        </p>
                      )}

                    <p className="text-sm text-gray-600 mt-1">
                      {p.patient} · {p.insurer} ({p.plan}) ·{" "}
                      {new Date(p.requested_at).toLocaleDateString(LOCALE)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <p className="text-sm font-medium text-gray-900">
                      {money(p.approved_amount ?? p.estimated_amount)}
                    </p>

                    <span
                      className={`text-xs px-2 py-1 rounded ${
                        STATUS_STYLE[p.status] ||
                        "bg-gray-100 text-gray-700"
                      }`}
                    >
                      {p.status}
                    </span>

                    {p.status === "pending" && (
                      <>
                        <button
                          disabled={busyId === p.id}
                          onClick={() => decide(p.id, "approve")}
                          className="bg-green-600 text-white rounded px-3 py-1.5 text-sm hover:bg-green-700 disabled:opacity-50"
                        >
                          {busyId === p.id ? "Saving..." : "Approve"}
                        </button>

                        <button
                          disabled={busyId === p.id}
                          onClick={() => decide(p.id, "reject")}
                          className="border border-red-300 text-red-700 rounded px-3 py-1.5 text-sm hover:bg-red-50 disabled:opacity-50"
                        >
                          Reject
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Care packages */}
        <section className="bg-white rounded-lg shadow-sm border">
          <div className="p-4 border-b">
            <h3 className="font-semibold text-gray-900">Care packages</h3>
          </div>

          {packages.length === 0 ? (
            <p className="p-6 text-sm text-gray-600 text-center">
              No packages yet. Offer your first one above.
            </p>
          ) : (
            <div className="divide-y">
              {packages.map((p) => (
                <div
                  key={p.id}
                  className="p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3"
                >
                  <div>
                    <p className="font-medium text-gray-900">{p.name}</p>

                    {(p.specialty ||
                      p.room_class ||
                      p.stay_days != null) && (
                      <p className="text-sm text-gray-600">
                        {[
                          p.specialty,
                          p.room_class,
                          p.stay_days != null &&
                            `${p.stay_days} day stay`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    )}

                    {p.description && (
                      <p className="text-sm text-gray-600">
                        {p.description}
                      </p>
                    )}

                    {p.inclusions && (
                      <p className="text-sm text-gray-600">
                        Includes: {p.inclusions}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-sm">
                    <span className="font-medium text-gray-900">
                      {money(Number(p.price))}
                    </span>

                    <label className="flex items-center gap-1 text-gray-700">
                      <input
                        type="checkbox"
                        checked={p.cashless_enabled}
                        onChange={() => toggle(p.id, "cashless_enabled")}
                      />
                      Cashless
                    </label>

                    <label className="flex items-center gap-1 text-gray-700">
                      <input
                        type="checkbox"
                        checked={p.is_active}
                        onChange={() => toggle(p.id, "is_active")}
                      />
                      Active
                    </label>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* New care package modal */}
      {showPkg && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50 overflow-y-auto">
          <form
            onSubmit={createPackage}
            className="bg-white rounded-lg shadow-md w-full max-w-md max-h-full overflow-y-auto p-6 my-6"
          >
            <h2 className="text-lg font-semibold text-gray-900 mb-4">
              Offer new care package
            </h2>

            {pkgError && (
              <p role="alert" className="text-red-600 text-sm mb-3">
                {pkgError}
              </p>
            )}

            <label className="block mb-3">
              <span className="text-sm font-medium text-gray-700">
                Care package / procedure name *
              </span>
              <input
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                required
                className="mt-1 w-full border rounded px-3 py-2 text-gray-900"
              />
            </label>

            <label className="block mb-3">
              <span className="text-sm font-medium text-gray-700">
                Specialty department *
              </span>
              <select
                value={pSpecialty}
                onChange={(e) => setPSpecialty(e.target.value)}
                required
                className="mt-1 w-full border rounded px-3 py-2 text-gray-900 bg-white"
              >
                <option value="">Select a department</option>
                {SPECIALTIES.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            </label>

            <label className="block mb-3">
              <span className="text-sm font-medium text-gray-700">
                Fixed bundle price (₹) *
              </span>
              <input
                type="number"
                min="1"
                step="0.01"
                value={pPrice}
                onChange={(e) => setPPrice(e.target.value)}
                required
                className="mt-1 w-full border rounded px-3 py-2 text-gray-900"
              />
            </label>

            <label className="block mb-3">
              <span className="text-sm font-medium text-gray-700">
                Estimated stay (days)
              </span>
              <input
                type="number"
                min="0"
                step="1"
                value={pDays}
                onChange={(e) => setPDays(e.target.value)}
                className="mt-1 w-full border rounded px-3 py-2 text-gray-900"
              />
            </label>

            <label className="block mb-3">
              <span className="text-sm font-medium text-gray-700">
                Ward / room class
              </span>
              <select
                value={pRoom}
                onChange={(e) => setPRoom(e.target.value)}
                className="mt-1 w-full border rounded px-3 py-2 text-gray-900 bg-white"
              >
                <option value="">Select a room class</option>
                {ROOM_CLASSES.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            </label>

            <label className="block mb-3">
              <span className="text-sm font-medium text-gray-700">
                Included diagnostics &amp; clinical inclusions
              </span>
              <textarea
                value={pInclusions}
                onChange={(e) => setPInclusions(e.target.value)}
                rows={3}
                placeholder="e.g. ECG, blood tests, surgeon fees, medicines"
                className="mt-1 w-full border rounded px-3 py-2 text-gray-900"
              />
            </label>

            <label className="flex items-center gap-2 mb-5 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={pCashless}
                onChange={(e) => setPCashless(e.target.checked)}
              />
              Cashless enabled
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPkg(false)}
                className="border rounded px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>

              <button
                type="submit"
                className="bg-blue-600 text-white rounded px-4 py-2 text-sm font-medium hover:bg-blue-700"
              >
                Publish package
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
