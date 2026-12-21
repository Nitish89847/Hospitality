"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

type Tab = "plans" | "policies" | "claims";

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
  annual_premium: string;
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

type PolicyAppData = {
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
};

type MyPolicy = {
  id: number;
  policy_number: string;
  insurer_id: number;
  insurer_name: string;
  plan: Plan;
  status: "pending" | "active" | "rejected" | "cancelled";
  is_active: boolean;
  premium: string;
  payment_method: string;
  payment_status: "unpaid" | "paid" | "refunded";
  razorpay_payment_id: string;
  waiting_period_days: number;
  waiting_period_ends_at: string | null;
  provider_note: string;
  can_claim: boolean;
  application: PolicyAppData | null;
  created_at: string;
};

type ClaimDoc = { id: number; doc_type: string; url: string };

type Claim = {
  id: number;
  policy_id: number;
  hospital_id: number;
  hospital_name: string;
  insurer_name: string;
  plan_name: string;
  procedure: string;
  description: string;
  estimated_amount: number;
  approved_amount: number | null;
  stage: string;
  resubmitted: boolean;
  hospital_note: string;
  insurer_note: string;
  payment_status: string;
  payment_reference: string;
  requested_at: string;
  documents: ClaimDoc[];
};

type HospitalOption = {
  id: number;
  name: string;
  city: string;
  in_network: boolean;
};

type PackageOption = {
  id: number;
  name: string;
  description: string;
  price: number;
  cashless_enabled: boolean;
};

const DOC_LABELS: Record<string, string> = {
  bill: "Hospital bill",
  discharge: "Discharge summary",
  reports: "Prescription / reports",
  id: "ID proof",
  other: "Other",
};

const CONDITIONS = [
  "Diabetes",
  "High blood pressure",
  "Heart disease",
  "Asthma or respiratory disease",
  "Thyroid disorder",
  "Kidney disease",
  "Cancer",
  "Other",
] as const;

const EMPTY_ENROLL_FORM = {
  full_name: "",
  date_of_birth: "",
  gender: "male",
  mobile_number: "",
  email: "",
  residential_address: "",
  has_preexisting_disease: "no",
  preexisting_conditions: [] as string[],
  approximate_diagnosis_date: "",
  currently_on_medication: "no",
  medication_details: "",
  payment_method: "upi",
};

const STEPS = ["Submitted", "Hospital review", "Insurer review", "Payment"];

const STAGE_LABEL: Record<string, string> = {
  with_hospital: "Awaiting hospital approval",
  with_insurer: "Awaiting insurer approval",
  payment_processing: "Approved, payment processing",
  paid: "Paid",
  rejected_hospital: "Rejected by hospital",
  rejected_insurer: "Rejected by insurer",
};

const SCHEME_LABELS: Record<string, string> = {
  private: "Private",
  ESI: "ESI",
  "PM-JAY": "PM-JAY",
  state_scheme: "State Scheme",
};

const INPUT_CLS =
  "mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none focus:ring-4 focus:ring-teal-500/15 transition";

function stepInfo(stage: string) {
  const map: Record<string, { done: number; failedAt: number | null }> = {
    with_hospital: { done: 1, failedAt: null },
    with_insurer: { done: 2, failedAt: null },
    payment_processing: { done: 3, failedAt: null },
    paid: { done: 4, failedAt: null },
    rejected_hospital: { done: 1, failedAt: 1 },
    rejected_insurer: { done: 2, failedAt: 2 },
  };
  return map[stage] || map.with_hospital;
}

function Tracker({ stage }: { stage: string }) {
  const { done, failedAt } = stepInfo(stage);
  return (
    <div className="grid grid-cols-4 gap-2 mt-4">
      {STEPS.map((s, i) => {
        const bar =
          i < done
            ? "bg-emerald-500"
            : i === failedAt
              ? "bg-rose-500"
              : i === done
                ? "bg-teal-500"
                : "bg-slate-200";
        const label =
          i === failedAt
            ? "text-rose-700 font-semibold"
            : i < done
              ? "text-slate-800 font-medium"
              : i === done
                ? "text-teal-700 font-semibold"
                : "text-slate-400";
        return (
          <div key={s}>
            <div className={`h-1.5 rounded-full transition-colors ${bar}`} />
            <p className={`text-[11px] mt-1.5 truncate ${label}`}>{s}</p>
          </div>
        );
      })}
    </div>
  );
}

const bearer = (): HeadersInit => ({
  Authorization: `Bearer ${sessionStorage.getItem("access_token")}`,
});

function authHeaders(): HeadersInit {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${sessionStorage.getItem("access_token")}`,
  };
}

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

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || "")
    .join("");
}

async function fetchWithAuth(
  url: string,
  options: RequestInit = {},
  isFormData = false
) {
  const buildHeaders = () => ({
    ...(isFormData ? bearer() : authHeaders()),
    ...(options.headers || {}),
  });

  let res = await fetch(url, { ...options, headers: buildHeaders() });

  if (res.status === 401) {
    const refresh = sessionStorage.getItem("refresh_token");
    if (refresh) {
      const r = await fetch(`${API_URL}/api/token/refresh/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh }),
      });
      if (r.ok) {
        const { access } = await r.json();
        sessionStorage.setItem("access_token", access);
        res = await fetch(url, { ...options, headers: buildHeaders() });
      }
    }
  }
  return res;
}

function formatApiError(data: Record<string, unknown>, fallback: string) {
  if (typeof data?.detail === "string") return data.detail;
  const entries = Object.entries(data || {}).map(([k, v]) => {
    const msg = Array.isArray(v) ? v.join(" ") : String(v);
    return `${k}: ${msg}`;
  });
  return entries.length > 0 ? entries.join(" | ") : fallback;
}

type Status = "loading" | "ready" | "forbidden" | "error";

const NAV_ITEMS: { id: Tab; label: string; icon: React.ReactNode }[] = [
  {
    id: "plans",
    label: "Insurance plans",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5 shrink-0">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 3 4 7v5c0 5 3.5 8.5 8 10 4.5-1.5 8-5 8-10V7l-8-4Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="m9 12 2 2 4-4" />
      </svg>
    ),
  },
  {
    id: "policies",
    label: "My policies",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5 shrink-0">
        <path strokeLinecap="round" strokeLinejoin="round" d="M7 3h7l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M14 3v5h5M9 13h6M9 17h4" />
      </svg>
    ),
  },
  {
    id: "claims",
    label: "My claims",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-5 w-5 shrink-0">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
        <rect x="9" y="3" width="6" height="4" rx="1" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 14h6M9 10h2" />
      </svg>
    ),
  },
];

export default function PatientDashboard() {
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<Tab>("plans");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [insurers, setInsurers] = useState<Insurer[]>([]);
  const [myPolicies, setMyPolicies] = useState<MyPolicy[]>([]);
  const [policiesError, setPoliciesError] = useState(false);
  const [status, setStatus] = useState<Status>("loading");
  const [search, setSearch] = useState("");
  const [scheme, setScheme] = useState("all");
  const [expandedPlan, setExpandedPlan] = useState<number | null>(null);

  const [enrollTarget, setEnrollTarget] = useState<{
    insurerId: number;
    insurerName: string;
    plan: Plan;
  } | null>(null);
  const [enrollForm, setEnrollForm] = useState(EMPTY_ENROLL_FORM);
  const [enrollError, setEnrollError] = useState("");
  const [enrollSaving, setEnrollSaving] = useState(false);

  const [message, setMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [claims, setClaims] = useState<Claim[]>([]);
  const [claimsError, setClaimsError] = useState("");
  const [hospitals, setHospitals] = useState<HospitalOption[]>([]);

  const [showClaim, setShowClaim] = useState(false);
  const [reapplyClaim, setReapplyClaim] = useState<Claim | null>(null);
  const [cPolicy, setCPolicy] = useState("");
  const [cHospital, setCHospital] = useState("");
  const [cProc, setCProc] = useState("");
  const [cAmount, setCAmount] = useState("");
  const [cDesc, setCDesc] = useState("");
  const [packages, setPackages] = useState<PackageOption[]>([]);
  const [cPackage, setCPackage] = useState("");
  const [cDocs, setCDocs] = useState<{ type: string; file: File | null }[]>([
    { type: "bill", file: null },
  ]);
  const [cError, setCError] = useState("");
  const [cSaving, setCSaving] = useState(false);

  const existingDocCount = reapplyClaim?.documents.length ?? 0;
  const maxNewDocs = Math.max(0, 10 - existingDocCount);

  const enrolledPlans = useMemo(
    () =>
      new Set(
        myPolicies
          .filter((p) => p.status === "pending" || p.status === "active")
          .map((p) => p.plan?.id)
      ),
    [myPolicies]
  );

  const hasClaimablePolicy = myPolicies.some((p) => p.can_claim);

  const policyCounts = useMemo(() => {
    let active = 0;
    let pending = 0;
    let waiting = 0;
    let rejected = 0;
    for (const p of myPolicies) {
      if (p.can_claim) active++;
      else if (p.status === "pending") pending++;
      else if (p.status === "active" && p.waiting_period_ends_at) waiting++;
      else if (p.status === "rejected") rejected++;
    }
    return { active, pending, waiting, rejected };
  }, [myPolicies]);

  const totalPlans = useMemo(
    () => insurers.reduce((sum, i) => sum + i.plans.length, 0),
    [insurers]
  );

  async function loadMyPolicies() {
    try {
      const res = await fetchWithAuth(
        `${API_URL}/api/insurance/insurers/my-policies/`
      );
      if (res.status === 401) {
        sessionStorage.clear();
        router.replace("/login");
        return;
      }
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
          fetchWithAuth(`${API_URL}/api/insurance/insurers/`),
          fetchWithAuth(`${API_URL}/api/insurance/insurers/my-policies/`),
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

  async function loadClaims() {
    try {
      const res = await fetchWithAuth(
        `${API_URL}/api/insurance/insurers/claims/`,
        {},
        true
      );
      if (res.status === 401) {
        sessionStorage.clear();
        router.replace("/login");
        return;
      }
      if (res.ok) {
        setClaims(await res.json());
        setClaimsError("");
      } else {
        setClaimsError("Could not load your claims.");
      }
    } catch {
      setClaimsError("Could not load your claims.");
    }
  }

  useEffect(() => {
    if (status === "ready") loadClaims();
  }, [status]);

  function logout() {
    sessionStorage.clear();
    router.push("/login");
  }

  function selectTab(tab: Tab) {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  }

  function openEnrollModal(insurerId: number, insurerName: string, plan: Plan) {
    setEnrollForm(EMPTY_ENROLL_FORM);
    setEnrollError("");
    setMessage(null);
    setEnrollTarget({ insurerId, insurerName, plan });
  }

  function openReapplyPolicyModal(pol: MyPolicy) {
    const app = pol.application;
    setEnrollForm(
      app
        ? {
            full_name: app.full_name || "",
            date_of_birth: app.date_of_birth || "",
            gender: app.gender || "male",
            mobile_number: app.mobile_number || "",
            email: app.email || "",
            residential_address: app.residential_address || "",
            has_preexisting_disease: app.has_preexisting_disease ? "yes" : "no",
            preexisting_conditions: app.preexisting_conditions || [],
            approximate_diagnosis_date: app.approximate_diagnosis_date || "",
            currently_on_medication: app.currently_on_medication ? "yes" : "no",
            medication_details: app.medication_details || "",
            payment_method: pol.payment_method || "upi",
          }
        : EMPTY_ENROLL_FORM
    );
    setEnrollError("");
    setMessage(null);
    setEnrollTarget({
      insurerId: pol.insurer_id,
      insurerName: pol.insurer_name,
      plan: pol.plan,
    });
  }

  function toggleCondition(cond: string) {
    setEnrollForm((prev) => {
      const exists = prev.preexisting_conditions.includes(cond);
      return {
        ...prev,
        preexisting_conditions: exists
          ? prev.preexisting_conditions.filter((c) => c !== cond)
          : [...prev.preexisting_conditions, cond],
      };
    });
  }

  async function finalizeEnrollment(
    insurerId: number,
    payload: Record<string, unknown>
  ) {
    const verifyRes = await fetchWithAuth(
      `${API_URL}/api/insurance/insurers/${insurerId}/enroll-verify/`,
      { method: "POST", body: JSON.stringify(payload) }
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
      throw new Error(
        formatApiError(
          verifyData,
          `Could not verify enrollment (${verifyRes.status}).`
        )
      );
    }

    setMyPolicies((prev) => [verifyData as unknown as MyPolicy, ...prev]);
    setEnrollTarget(null);
    setActiveTab("policies");
    setMessage({
      type: "success",
      text: "Application submitted! Your insurer will review it shortly.",
    });
  }

  async function submitEnrollment(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!enrollTarget) return;
    setEnrollError("");

    const hasDisease = enrollForm.has_preexisting_disease === "yes";
    if (hasDisease && enrollForm.preexisting_conditions.length === 0) {
      setEnrollError("Select at least one applicable pre-existing condition.");
      return;
    }

    const application = {
      full_name: enrollForm.full_name.trim(),
      date_of_birth: enrollForm.date_of_birth,
      gender: enrollForm.gender,
      mobile_number: enrollForm.mobile_number.trim(),
      email: enrollForm.email.trim(),
      residential_address: enrollForm.residential_address.trim(),
      has_preexisting_disease: hasDisease,
      preexisting_conditions: hasDisease
        ? enrollForm.preexisting_conditions
        : [],
      approximate_diagnosis_date:
        hasDisease && enrollForm.approximate_diagnosis_date
          ? enrollForm.approximate_diagnosis_date
          : null,
      currently_on_medication: enrollForm.currently_on_medication === "yes",
      medication_details:
        enrollForm.currently_on_medication === "yes"
          ? enrollForm.medication_details.trim()
          : "",
    };

    const basePayload = {
      plan_id: enrollTarget.plan.id,
      payment_method: enrollForm.payment_method,
      application,
    };

    setEnrollSaving(true);
    try {
      const orderRes = await fetchWithAuth(
        `${API_URL}/api/insurance/insurers/${enrollTarget.insurerId}/enroll-order/`,
        { method: "POST", body: JSON.stringify(basePayload) }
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
        if (orderRes.status === 400) await loadMyPolicies();
        setEnrollError(
          formatApiError(
            orderData,
            `Could not start enrollment (${orderRes.status}).`
          )
        );
        setEnrollSaving(false);
        return;
      }

      if (!orderData.requires_payment) {
        await finalizeEnrollment(enrollTarget.insurerId, basePayload);
        setEnrollSaving(false);
        return;
      }

      if (!window.Razorpay) {
        setEnrollError(
          "Payment window failed to load. Please refresh and try again."
        );
        setEnrollSaving(false);
        return;
      }

      const targetInsurerId = enrollTarget.insurerId;
      const rzp = new window.Razorpay({
        key: orderData.razorpay_key_id,
        amount: orderData.amount,
        currency: orderData.currency,
        name: "Hospitality",
        description: `${enrollTarget.plan.name} — Annual Premium`,
        order_id: orderData.order_id,
        prefill: {
          name: application.full_name,
          email: application.email,
          contact: application.mobile_number,
        },
        config: {
          display: {
            blocks: {
              preferred: {
                name: "Selected payment method",
                instruments: [{ method: enrollForm.payment_method }],
              },
            },
            sequence: ["block.preferred"],
            preferences: { show_default_blocks: true },
          },
        },
        modal: { ondismiss: () => setEnrollSaving(false) },
        handler: async (response: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          try {
            await finalizeEnrollment(targetInsurerId, {
              ...basePayload,
              ...response,
            });
          } catch (err) {
            setEnrollError(
              err instanceof Error ? err.message : "Verification failed."
            );
          } finally {
            setEnrollSaving(false);
          }
        },
      });
      rzp.open();
    } catch (err) {
      setEnrollError(
        err instanceof Error
          ? err.message
          : "Network error. Please try again."
      );
      setEnrollSaving(false);
    }
  }

  function closeClaimModal() {
    setShowClaim(false);
    setReapplyClaim(null);
  }

  async function openClaim() {
    setReapplyClaim(null);
    setCPolicy("");
    setCHospital("");
    setCPackage("");
    setPackages([]);
    setCProc("");
    setCAmount("");
    setCDesc("");
    setCDocs([{ type: "bill", file: null }]);
    setCError("");
    setShowClaim(true);

    try {
      const res = await fetchWithAuth(
        `${API_URL}/api/insurance/insurers/claim-hospitals/`,
        {},
        true
      );
      if (res.status === 401) {
        sessionStorage.clear();
        router.replace("/login");
        return;
      }
      if (res.ok) setHospitals(await res.json());
      else setCError("Could not load hospitals. Please close and try again.");
    } catch {
      setCError("Could not load hospitals. Check your connection.");
    }
  }

  async function openReapplyClaim(c: Claim) {
    setReapplyClaim(c);
    setCPolicy(c.policy_id != null ? String(c.policy_id) : "");
    setCHospital(c.hospital_id != null ? String(c.hospital_id) : "");
    setCPackage("other");
    setPackages([]);
    setCProc(c.procedure);
    setCAmount(String(c.estimated_amount));
    setCDesc(c.description || "");
    setCDocs(c.documents.length < 10 ? [{ type: "bill", file: null }] : []);
    setCError("");
    setShowClaim(true);

    try {
      const requests: Promise<Response>[] = [
        fetchWithAuth(
          `${API_URL}/api/insurance/insurers/claim-hospitals/`,
          {},
          true
        ),
      ];
      if (c.hospital_id != null) {
        requests.push(
          fetchWithAuth(
            `${API_URL}/api/insurance/insurers/claim-packages/?hospital_id=${encodeURIComponent(String(c.hospital_id))}`,
            {},
            true
          )
        );
      }
      const [hRes, pRes] = await Promise.all(requests);
      if (hRes.status === 401 || pRes?.status === 401) {
        sessionStorage.clear();
        router.replace("/login");
        return;
      }
      if (hRes.ok) setHospitals(await hRes.json());
      else setCError("Could not load hospitals. Please close and try again.");

      if (pRes && pRes.ok) {
        const list: PackageOption[] = await pRes.json();
        setPackages(list);
        const matched = list.find((p) => p.name === c.procedure);
        setCPackage(matched ? String(matched.id) : "other");
      }
    } catch {
      setCError("Could not load hospitals. Check your connection.");
    }
  }

  async function pickHospital(id: string) {
    setCHospital(id);
    setCPackage("");
    setPackages([]);
    if (!id) return;

    try {
      const res = await fetchWithAuth(
        `${API_URL}/api/insurance/insurers/claim-packages/?hospital_id=${encodeURIComponent(id)}`,
        {},
        true
      );
      if (res.ok) {
        const list: PackageOption[] = await res.json();
        setPackages(list);
        if (list.length === 0) setCPackage("other");
      } else {
        setCPackage("other");
      }
    } catch {
      setCPackage("other");
    }
  }

  async function submitClaim(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setCError("");

    if (!myPolicies.some((p) => p.id.toString() === cPolicy && p.can_claim)) {
      setCError("Select an active policy that is past its waiting period.");
      return;
    }

    const picked = cDocs.filter((d) => d.file);
    const hasExistingDocs = Boolean(
      reapplyClaim && reapplyClaim.documents.length > 0
    );
    if (picked.length === 0 && !hasExistingDocs) {
      setCError("Attach at least one document.");
      return;
    }

    for (const doc of picked) {
      const file = doc.file!;
      if (!["application/pdf", "image/jpeg", "image/png"].includes(file.type)) {
        setCError("Only PDF, JPG, and PNG files are allowed.");
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        setCError("Each document must be 5 MB or smaller.");
        return;
      }
    }

    if (existingDocCount + picked.length > 10) {
      setCError("You can have at most 10 documents on a claim.");
      return;
    }

    if (!cPackage || cPackage === "other") {
      const amount = Number(cAmount);
      if (!cProc.trim()) {
        setCError("Enter the procedure or treatment.");
        return;
      }
      if (!Number.isFinite(amount) || amount <= 0) {
        setCError("Enter a valid estimated amount greater than zero.");
        return;
      }
    }

    const fd = new FormData();
    fd.append("policy_id", cPolicy);
    fd.append("hospital_id", cHospital);
    if (cPackage && cPackage !== "other") {
      fd.append("package_id", cPackage);
    } else {
      fd.append("procedure", cProc.trim());
      fd.append("estimated_amount", cAmount);
    }
    fd.append("description", cDesc.trim());
    picked.forEach((d) => {
      fd.append("documents", d.file as File);
      fd.append("doc_types", d.type);
    });

    const isReapply = Boolean(reapplyClaim);
    const endpoint = reapplyClaim
      ? `${API_URL}/api/insurance/insurers/claims/${reapplyClaim.id}/reapply/`
      : `${API_URL}/api/insurance/insurers/claims/`;

    setCSaving(true);
    try {
      const res = await fetchWithAuth(
        endpoint,
        { method: "POST", body: fd },
        true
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
        setCError(
          formatApiError(
            data,
            isReapply
              ? "Could not resubmit the claim."
              : "Could not submit the claim."
          )
        );
        return;
      }

      closeClaimModal();
      setActiveTab("claims");
      setMessage({
        type: "success",
        text: isReapply
          ? "Claim resubmitted. The hospital will review it first."
          : "Claim submitted. The hospital will review it first.",
      });
      await loadClaims();
    } catch {
      setCError("Network error. Please try again.");
    } finally {
      setCSaving(false);
    }
  }

  const schemeOptions = useMemo(() => {
    const schemes = new Set<string>();
    insurers.forEach((i) => i.plans.forEach((p) => schemes.add(p.scheme_type)));
    return Array.from(schemes);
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
      <main className="min-h-screen flex items-center justify-center bg-transparent">
        <div className="glass-light rounded-2xl px-6 py-4 flex items-center gap-3">
          <span className="h-4 w-4 rounded-full border-2 border-teal-600 border-t-transparent animate-spin" />
          <span className="text-sm font-medium text-slate-700">
            Loading your health portal...
          </span>
        </div>
      </main>
    );
  }

  if (status === "forbidden") {
    return (
      <main className="min-h-screen flex items-center justify-center bg-transparent p-4">
        <div className="glass-light rounded-3xl p-8 max-w-sm text-center">
          <h1 className="text-xl font-bold text-slate-900 mb-2">
            Patients only
          </h1>
          <p className="text-slate-600 text-sm mb-5">
            This workspace is only available to patient accounts.
          </p>
          <button
            onClick={logout}
            className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-5 py-2.5 text-sm font-semibold transition"
          >
            Log out
          </button>
        </div>
      </main>
    );
  }

  if (status === "error") {
    return (
      <main className="min-h-screen flex items-center justify-center bg-transparent p-4">
        <div className="glass-light rounded-3xl p-8 max-w-sm text-center">
          <p className="text-rose-600 font-medium mb-4">
            Could not load insurance plans.
          </p>
          <button
            onClick={() => window.location.reload()}
            className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-5 py-2.5 text-sm font-semibold transition"
          >
            Retry
          </button>
        </div>
      </main>
    );
  }

  const getTabCount = (id: Tab) => {
    if (id === "plans") return totalPlans;
    if (id === "policies") return myPolicies.length;
    return claims.length;
  };

  const tabHeader: Record<Tab, { title: string; subtitle: string }> = {
    plans: {
      title: "Insurance plans",
      subtitle:
        "Compare coverage, room limits, and premiums to find the right fit.",
    },
    policies: {
      title: "My policies",
      subtitle:
        "Track approval status, waiting periods, policy numbers, and refunds.",
    },
    claims: {
      title: "My claims",
      subtitle:
        "Submit new cashless claims, follow progress, or resubmit declined ones.",
    },
  };

  const sidebarContent = (
    <div className="flex flex-col h-full">
      {/* Brand */}
      <div className="px-5 pt-6 pb-5 border-b border-slate-200/70">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="h-10 w-10 rounded-xl bg-gradient-to-br from-teal-500 to-emerald-600 text-white flex items-center justify-center shadow-sm shadow-teal-600/30">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-5 w-5"
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
            </span>
            <div className="leading-tight">
              <p className="font-bold text-slate-900 text-base tracking-tight">
                Hospitality
              </p>
              <p className="text-[11px] font-medium text-teal-700">
                Patient Portal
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
      </div>

      {/* Navigation tabs */}
      <nav className="flex-1 px-3 py-5 space-y-1.5 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => selectTab(item.id)}
              className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition ${
                active
                  ? "bg-gradient-to-r from-teal-600 to-emerald-600 text-white shadow-md shadow-teal-600/20"
                  : "text-slate-700 hover:bg-slate-100/90 hover:text-slate-900"
              }`}
            >
              <span className="flex items-center gap-3">
                {item.icon}
                <span>{item.label}</span>
              </span>
              <span
                className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                  active
                    ? "bg-white/20 text-white"
                    : "bg-slate-200/80 text-slate-600"
                }`}
              >
                {getTabCount(item.id)}
              </span>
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
            strokeWidth="1.9"
            className="h-5 w-5 shrink-0"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"
            />
          </svg>
          <span>Log out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-transparent">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 lg:left-0 z-30 bg-white/85 backdrop-blur-xl border-r border-slate-200/80 shadow-sm">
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
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Mobile top header */}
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
          <span className="font-bold text-slate-900 text-sm">
            {tabHeader[activeTab].title}
          </span>
          <span className="w-8" />
        </header>

        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 py-7 sm:py-9">
          {/* Page heading */}
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-6">
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
                {tabHeader[activeTab].title}
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                {tabHeader[activeTab].subtitle}
              </p>
            </div>

            {activeTab === "claims" && (
              <div className="flex items-center gap-2">
                <button
                  onClick={loadClaims}
                  className="rounded-xl border border-slate-200 bg-white/90 hover:bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-xs transition"
                >
                  Refresh
                </button>
                <button
                  onClick={openClaim}
                  disabled={!hasClaimablePolicy}
                  className="rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white px-4 py-2 text-sm font-semibold shadow-sm shadow-teal-600/20 disabled:opacity-50 transition"
                >
                  + New claim
                </button>
              </div>
            )}

            {activeTab === "policies" && (
              <button
                onClick={loadMyPolicies}
                className="self-start sm:self-auto rounded-xl border border-slate-200 bg-white/90 hover:bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-xs transition"
              >
                Refresh
              </button>
            )}
          </div>

          {/* Global status banner */}
          {message && (
            <div
              role="status"
              className={`mb-6 flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-medium border animate-fade-up ${
                message.type === "success"
                  ? "bg-emerald-50/95 text-emerald-800 border-emerald-200"
                  : "bg-rose-50/95 text-rose-700 border-rose-200"
              }`}
            >
              <span>{message.text}</span>
              <button
                type="button"
                onClick={() => setMessage(null)}
                className="text-current/70 hover:text-current text-base leading-none"
                aria-label="Dismiss"
              >
                ×
              </button>
            </div>
          )}

          {/* TAB 1: INSURANCE PLANS */}
          {activeTab === "plans" && (
            <section className="space-y-6 animate-fade-up">
              {/* Filter bar */}
              <div className="glass-light rounded-2xl p-4 flex flex-col gap-3">
                <div className="flex flex-col sm:flex-row gap-3">
                  <div className="relative flex-1">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"
                    >
                      <circle cx="11" cy="11" r="7" />
                      <path strokeLinecap="round" d="m20 20-3.5-3.5" />
                    </svg>
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search insurer or plan name..."
                      className="w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none focus:ring-4 focus:ring-teal-500/15"
                    />
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setScheme("all")}
                      className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition ${
                        scheme === "all"
                          ? "bg-slate-900 text-white border-slate-900"
                          : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      All
                    </button>
                    {schemeOptions.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setScheme(s)}
                        className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition ${
                          scheme === s
                            ? "bg-teal-600 text-white border-teal-600"
                            : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
                        }`}
                      >
                        {SCHEME_LABELS[s] || s}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {filtered.length === 0 ? (
                <div className="glass-light rounded-3xl p-12 text-center">
                  <p className="text-slate-700 font-semibold">
                    No plans match your search.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearch("");
                      setScheme("all");
                    }}
                    className="mt-3 text-sm font-semibold text-teal-700 hover:underline"
                  >
                    Clear filters
                  </button>
                </div>
              ) : (
                <div className="space-y-5">
                  {filtered.map((ins) => (
                    <div
                      key={ins.id}
                      className="glass-light rounded-3xl p-5 sm:p-6"
                    >
                      <div className="flex items-center justify-between gap-3 mb-4 pb-4 border-b border-slate-100">
                        <div className="flex items-center gap-3">
                          <span className="h-11 w-11 rounded-2xl bg-gradient-to-br from-teal-50 to-emerald-100 text-teal-800 font-bold text-sm flex items-center justify-center border border-teal-200/60">
                            {initials(ins.name)}
                          </span>
                          <div>
                            <h2 className="text-lg font-bold text-slate-900">
                              {ins.name}
                            </h2>
                            <p className="text-xs text-slate-500">
                              {ins.plans.length} available plan
                              {ins.plans.length > 1 ? "s" : ""}
                            </p>
                          </div>
                        </div>

                        <span
                          className={`text-xs font-semibold px-3 py-1 rounded-full border ${
                            ins.insurer_type === "government"
                              ? "bg-sky-50 text-sky-700 border-sky-200"
                              : "bg-slate-50 text-slate-700 border-slate-200"
                          }`}
                        >
                          {ins.insurer_type === "government"
                            ? "Government"
                            : "Private"}
                        </span>
                      </div>

                      <div className="space-y-3">
                        {ins.plans.map((plan) => {
                          const open = expandedPlan === plan.id;
                          const enrolled = enrolledPlans.has(plan.id);
                          const room = plan.room_eligibility || {};
                          const procedures = plan.covered_procedures || [];
                          const exclusions = plan.exclusions || [];
                          const isFree = Number(plan.annual_premium) <= 0;

                          return (
                            <div
                              key={plan.id}
                              className="rounded-2xl border border-slate-200/90 bg-white/90 overflow-hidden transition hover:border-teal-300"
                            >
                              <div className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <p className="font-bold text-slate-900 text-base">
                                      {plan.name}
                                    </p>
                                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-100">
                                      {SCHEME_LABELS[plan.scheme_type] ||
                                        plan.scheme_type}
                                    </span>
                                  </div>

                                  <div className="mt-2.5 flex flex-wrap gap-x-6 gap-y-2 text-sm">
                                    <div>
                                      <span className="block text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                                        Cover
                                      </span>
                                      <span className="font-bold text-slate-900">
                                        {formatINR(plan.sum_insured)}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="block text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                                        Annual premium
                                      </span>
                                      <span className="font-bold text-teal-700">
                                        {isFree
                                          ? "Free"
                                          : `${formatINR(plan.annual_premium)}/yr`}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="block text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                                        Co-pay
                                      </span>
                                      <span className="font-semibold text-slate-700">
                                        {Number(plan.co_pay_percent)}%
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedPlan(open ? null : plan.id)
                                    }
                                    className="rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3.5 py-2 text-sm font-medium text-slate-700 transition"
                                  >
                                    {open ? "Hide details" : "Details"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openEnrollModal(ins.id, ins.name, plan)
                                    }
                                    disabled={enrolled}
                                    className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 text-sm font-semibold shadow-xs disabled:opacity-50 disabled:bg-slate-400 transition"
                                  >
                                    {enrolled ? "Applied" : "Enroll"}
                                  </button>
                                </div>
                              </div>

                              {open && (
                                <div className="border-t border-slate-100 bg-slate-50/70 px-5 py-4 grid gap-5 sm:grid-cols-3 text-sm">
                                  <div>
                                    <h4 className="font-bold text-slate-900 mb-2">
                                      Room eligibility
                                    </h4>
                                    <ul className="text-slate-700 space-y-1">
                                      {room.category && (
                                        <li>
                                          Category:{" "}
                                          <span className="capitalize font-medium">
                                            {pretty(room.category)}
                                          </span>
                                        </li>
                                      )}
                                      {room.cap_per_day !== undefined && (
                                        <li>
                                          Room cap:{" "}
                                          <span className="font-medium">
                                            {formatINR(room.cap_per_day)}/day
                                          </span>
                                        </li>
                                      )}
                                      {room.icu_covered !== undefined && (
                                        <li>
                                          ICU:{" "}
                                          <span className="font-medium">
                                            {room.icu_covered
                                              ? "Covered"
                                              : "Not covered"}
                                          </span>
                                        </li>
                                      )}
                                      {room.icu_cap_per_day !== undefined && (
                                        <li>
                                          ICU cap:{" "}
                                          <span className="font-medium">
                                            {formatINR(room.icu_cap_per_day)}
                                            /day
                                          </span>
                                        </li>
                                      )}
                                    </ul>
                                  </div>

                                  <div>
                                    <h4 className="font-bold text-slate-900 mb-2">
                                      Covered procedures
                                    </h4>
                                    {procedures.length ? (
                                      <div className="flex flex-wrap gap-1.5">
                                        {procedures.map((p) => (
                                          <span
                                            key={p}
                                            className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200/70 text-xs font-medium capitalize"
                                          >
                                            {pretty(p)}
                                          </span>
                                        ))}
                                      </div>
                                    ) : (
                                      <p className="text-slate-500 text-xs">
                                        None listed
                                      </p>
                                    )}
                                  </div>

                                  <div>
                                    <h4 className="font-bold text-slate-900 mb-2">
                                      Exclusions
                                    </h4>
                                    {exclusions.length ? (
                                      <div className="flex flex-wrap gap-1.5">
                                        {exclusions.map((x) => (
                                          <span
                                            key={x}
                                            className="px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200/70 text-xs font-medium capitalize"
                                          >
                                            {pretty(x)}
                                          </span>
                                        ))}
                                      </div>
                                    ) : (
                                      <p className="text-slate-500 text-xs">
                                        None listed
                                      </p>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* TAB 2: MY POLICIES */}
          {activeTab === "policies" && (
            <section className="space-y-6 animate-fade-up">
              {myPolicies.length > 0 && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                  {[
                    {
                      label: "Active",
                      value: policyCounts.active,
                      cls: "text-emerald-700",
                    },
                    {
                      label: "Pending review",
                      value: policyCounts.pending,
                      cls: "text-amber-700",
                    },
                    {
                      label: "Waiting period",
                      value: policyCounts.waiting,
                      cls: "text-sky-700",
                    },
                    {
                      label: "Rejected",
                      value: policyCounts.rejected,
                      cls: "text-rose-700",
                    },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className="glass-light rounded-2xl p-4"
                    >
                      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                        {stat.label}
                      </p>
                      <p className={`mt-1 text-2xl font-extrabold ${stat.cls}`}>
                        {stat.value}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {policiesError && (
                <div className="rounded-2xl px-4 py-3 text-sm bg-rose-50 text-rose-700 border border-rose-200">
                  Could not load your enrolled policies. Please refresh.
                </div>
              )}

              {myPolicies.length === 0 ? (
                <div className="glass-light rounded-3xl p-12 text-center">
                  <p className="font-bold text-slate-900">No policies yet</p>
                  <p className="mt-1 text-sm text-slate-600">
                    Explore available plans and submit your first application.
                  </p>
                  <button
                    type="button"
                    onClick={() => selectTab("plans")}
                    className="mt-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-5 py-2.5 text-sm font-semibold transition"
                  >
                    Browse insurance plans
                  </button>
                </div>
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  {myPolicies.map((pol) => {
                    const accent =
                      pol.can_claim
                        ? "border-l-emerald-500"
                        : pol.status === "pending"
                          ? "border-l-amber-400"
                          : pol.status === "rejected"
                            ? "border-l-rose-500"
                            : pol.status === "active" && pol.waiting_period_ends_at
                              ? "border-l-sky-500"
                              : "border-l-slate-300";

                    return (
                      <div
                        key={pol.id}
                        className={`glass-light rounded-2xl p-5 border-l-4 ${accent}`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="font-bold text-slate-900 text-base">
                              {pol.plan?.name}
                            </p>
                            <p className="text-sm text-slate-600">
                              {pol.insurer_name}
                            </p>
                          </div>

                          {pol.status === "pending" ? (
                            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
                              Pending review
                            </span>
                          ) : pol.status === "rejected" ? (
                            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap">
                              Rejected
                            </span>
                          ) : pol.status === "active" &&
                            !pol.can_claim &&
                            pol.waiting_period_ends_at ? (
                            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-sky-50 text-sky-700 border border-sky-200 whitespace-nowrap">
                              Waiting period
                            </span>
                          ) : pol.can_claim ? (
                            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                              Active
                            </span>
                          ) : (
                            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 whitespace-nowrap">
                              Inactive
                            </span>
                          )}
                        </div>

                        <div className="mt-4 grid grid-cols-3 gap-3 text-sm pt-3 border-t border-slate-100">
                          <div>
                            <span className="block text-[11px] text-slate-400 font-semibold uppercase">
                              Cover
                            </span>
                            <span className="font-bold text-slate-900">
                              {formatINR(pol.plan?.sum_insured)}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[11px] text-slate-400 font-semibold uppercase">
                              Premium
                            </span>
                            <span className="font-semibold text-slate-800">
                              {Number(pol.premium) > 0
                                ? formatINR(pol.premium)
                                : "Free"}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[11px] text-slate-400 font-semibold uppercase">
                              Co-pay
                            </span>
                            <span className="font-semibold text-slate-800">
                              {Number(pol.plan?.co_pay_percent)}%
                            </span>
                          </div>
                        </div>

                        <p className="text-xs text-slate-500 mt-3">
                          {SCHEME_LABELS[pol.plan?.scheme_type] ||
                            pol.plan?.scheme_type}{" "}
                          · Applied {formatDate(pol.created_at)}
                          {pol.policy_number && ` · ${pol.policy_number}`}
                        </p>

                        {pol.status === "active" &&
                          !pol.can_claim &&
                          pol.waiting_period_ends_at && (
                            <div className="mt-3 rounded-xl bg-amber-50 border border-amber-200/80 px-3.5 py-2 text-xs text-amber-800">
                              Claims open on{" "}
                              <span className="font-bold">
                                {formatDate(pol.waiting_period_ends_at)}
                              </span>{" "}
                              after your waiting period ends.
                            </div>
                          )}

                        {pol.status === "rejected" && (
                          <div className="mt-3 space-y-2">
                            {pol.provider_note && (
                              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700">
                                <span className="font-semibold">Reason:</span>{" "}
                                {pol.provider_note}
                              </div>
                            )}

                            {pol.payment_status === "refunded" && (
                              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs text-emerald-800 font-medium">
                                Refund of {formatINR(pol.premium)} issued
                                {pol.razorpay_payment_id
                                  ? ` (ref: ${pol.razorpay_payment_id})`
                                  : ""}
                                .
                              </div>
                            )}

                            <div className="flex justify-end pt-1">
                              <button
                                type="button"
                                disabled={enrolledPlans.has(pol.plan?.id)}
                                onClick={() => openReapplyPolicyModal(pol)}
                                className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-1.5 text-xs font-semibold disabled:opacity-50 transition"
                              >
                                {enrolledPlans.has(pol.plan?.id)
                                  ? "Reapplied"
                                  : "Reapply"}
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
          )}

          {/* TAB 3: MY CLAIMS */}
          {activeTab === "claims" && (
            <section className="space-y-4 animate-fade-up">
              {claimsError && (
                <div className="rounded-2xl px-4 py-3 text-sm bg-rose-50 text-rose-700 border border-rose-200">
                  {claimsError}
                </div>
              )}

              {!hasClaimablePolicy && (
                <div className="rounded-2xl px-4 py-3 text-sm bg-amber-50 text-amber-800 border border-amber-200">
                  You need an active policy past its waiting period before you
                  can file a claim.
                </div>
              )}

              {claims.length === 0 ? (
                <div className="glass-light rounded-3xl p-12 text-center">
                  <p className="font-bold text-slate-900">No claims yet</p>
                  <p className="mt-1 text-sm text-slate-600">
                    When you need cashless care, submit a claim here to track
                    every step.
                  </p>
                  {hasClaimablePolicy && (
                    <button
                      onClick={openClaim}
                      className="mt-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-5 py-2.5 text-sm font-semibold transition"
                    >
                      + New claim
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  {claims.map((c) => (
                    <div key={c.id} className="glass-light rounded-2xl p-5">
                      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-bold text-slate-900 text-base">
                              {c.procedure}
                            </p>
                            {c.resubmitted && (
                              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                                Resubmitted
                              </span>
                            )}
                          </div>
                          <p className="text-sm text-slate-600 mt-0.5">
                            {c.hospital_name} · {c.insurer_name} ({c.plan_name})
                            · {formatDate(c.requested_at)}
                          </p>
                        </div>

                        <div className="sm:text-right shrink-0">
                          <p className="text-lg font-extrabold text-slate-900">
                            {formatINR(c.approved_amount ?? c.estimated_amount)}
                          </p>
                          <p
                            className={`text-xs font-semibold ${
                              c.stage.startsWith("rejected")
                                ? "text-rose-600"
                                : c.stage === "paid"
                                  ? "text-emerald-700"
                                  : "text-teal-700"
                            }`}
                          >
                            {STAGE_LABEL[c.stage] || c.stage}
                          </p>
                        </div>
                      </div>

                      <Tracker stage={c.stage} />

                      {c.stage === "rejected_hospital" && c.hospital_note && (
                        <div className="mt-3 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700">
                          <span className="font-semibold">Hospital note:</span>{" "}
                          {c.hospital_note}
                        </div>
                      )}

                      {c.stage === "rejected_insurer" && c.insurer_note && (
                        <div className="mt-3 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700">
                          <span className="font-semibold">Insurer note:</span>{" "}
                          {c.insurer_note}
                        </div>
                      )}

                      {c.stage === "paid" && (
                        <div className="mt-3 rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs text-emerald-800">
                          <span className="font-semibold">
                            Payment reference:
                          </span>{" "}
                          {c.payment_reference}
                        </div>
                      )}

                      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap gap-2">
                          {c.documents.map((d) => (
                            <a
                              key={d.id}
                              href={d.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 hover:bg-teal-50 hover:text-teal-700 px-2.5 py-1 text-xs font-medium text-slate-700 transition"
                            >
                              {DOC_LABELS[d.doc_type] || d.doc_type}
                            </a>
                          ))}
                        </div>

                        {(c.stage === "rejected_hospital" ||
                          c.stage === "rejected_insurer") && (
                          <button
                            type="button"
                            disabled={!hasClaimablePolicy}
                            onClick={() => void openReapplyClaim(c)}
                            className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-1.5 text-xs font-semibold disabled:opacity-50 transition"
                          >
                            Reapply
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </main>
      </div>

      {/* Submit / reapply claim modal */}
      {showClaim && (
        <div
          className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget && !cSaving) closeClaimModal();
          }}
        >
          <form
            onSubmit={submitClaim}
            aria-labelledby="claim-modal-title"
            className="bg-white rounded-3xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 sm:p-7 my-8"
          >
            <div className="flex items-start justify-between gap-3 mb-5">
              <div>
                <h2
                  id="claim-modal-title"
                  className="text-xl font-bold text-slate-900"
                >
                  {reapplyClaim ? "Reapply rejected claim" : "Submit a claim"}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  The hospital reviews your request first, then your insurer.
                </p>
              </div>
              <button
                type="button"
                disabled={cSaving}
                onClick={closeClaimModal}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                ✕
              </button>
            </div>

            {reapplyClaim &&
              (reapplyClaim.hospital_note || reapplyClaim.insurer_note) && (
                <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
                  <p className="font-semibold">Previous rejection reason</p>
                  <p className="mt-0.5">
                    {reapplyClaim.stage === "rejected_insurer"
                      ? reapplyClaim.insurer_note
                      : reapplyClaim.hospital_note}
                  </p>
                </div>
              )}

            {cError && (
              <p
                role="alert"
                className="mb-4 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700"
              >
                {cError}
              </p>
            )}

            <div className="space-y-4">
              <label className="block">
                <span className="text-sm font-semibold text-slate-700">
                  Policy
                </span>
                <select
                  value={cPolicy}
                  onChange={(e) => setCPolicy(e.target.value)}
                  required
                  className={INPUT_CLS}
                >
                  <option value="">Select a policy</option>
                  {myPolicies
                    .filter((p) => p.can_claim)
                    .map((p) => (
                      <option key={p.id} value={String(p.id)}>
                        {p.insurer_name} - {p.plan?.name}
                        {p.policy_number ? ` (${p.policy_number})` : ""}
                      </option>
                    ))}
                </select>
              </label>

              <label className="block">
                <span className="text-sm font-semibold text-slate-700">
                  Hospital
                </span>
                <select
                  value={cHospital}
                  onChange={(e) => pickHospital(e.target.value)}
                  required
                  className={INPUT_CLS}
                >
                  <option value="">Select a hospital</option>
                  {hospitals.map((h) => (
                    <option key={h.id} value={String(h.id)}>
                      {h.name}
                      {h.city && h.city !== "Not set" ? `, ${h.city}` : ""}
                      {h.in_network ? " (in your network)" : ""}
                    </option>
                  ))}
                </select>
                {hospitals.length === 0 && (
                  <span className="block text-xs text-slate-500 mt-1">
                    No hospitals are available right now.
                  </span>
                )}
              </label>

              {cHospital && packages.length > 0 && (
                <label className="block">
                  <span className="text-sm font-semibold text-slate-700">
                    Hospital package
                  </span>
                  <select
                    value={cPackage}
                    onChange={(e) => setCPackage(e.target.value)}
                    required
                    className={INPUT_CLS}
                  >
                    <option value="">Select a package or Other</option>
                    {packages.map((p) => (
                      <option key={p.id} value={String(p.id)}>
                        {p.name} - {formatINR(p.price)}
                        {p.cashless_enabled ? " (cashless)" : ""}
                      </option>
                    ))}
                    <option value="other">Other (enter manually)</option>
                  </select>
                </label>
              )}

              {cPackage &&
                cPackage !== "other" &&
                (() => {
                  const sel = packages.find((p) => String(p.id) === cPackage);
                  return sel ? (
                    <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3.5 text-xs text-slate-700">
                      <p className="font-bold text-slate-900">{sel.name}</p>
                      {sel.description && (
                        <p className="mt-1">{sel.description}</p>
                      )}
                      <p className="mt-1.5">
                        Fixed price:{" "}
                        <span className="font-bold text-teal-800">
                          {formatINR(sel.price)}
                        </span>
                      </p>
                    </div>
                  ) : null;
                })()}

              {cHospital && cPackage === "other" && (
                <div className="grid sm:grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-sm font-semibold text-slate-700">
                      Procedure / treatment
                    </span>
                    <input
                      value={cProc}
                      onChange={(e) => setCProc(e.target.value)}
                      required
                      maxLength={250}
                      className={INPUT_CLS}
                      placeholder="Enter treatment"
                    />
                  </label>
                  <label className="block">
                    <span className="text-sm font-semibold text-slate-700">
                      Estimated amount (₹)
                    </span>
                    <input
                      type="number"
                      min="1"
                      step="0.01"
                      value={cAmount}
                      onChange={(e) => setCAmount(e.target.value)}
                      required
                      className={INPUT_CLS}
                      placeholder="Enter amount"
                    />
                  </label>
                </div>
              )}

              <label className="block">
                <span className="text-sm font-semibold text-slate-700">
                  Details (optional)
                </span>
                <textarea
                  value={cDesc}
                  onChange={(e) => setCDesc(e.target.value)}
                  rows={2}
                  maxLength={2000}
                  className={INPUT_CLS}
                  placeholder="Additional notes about the claim"
                />
              </label>

              <div>
                <p className="text-sm font-semibold text-slate-700 mb-1.5">
                  Documents (PDF, JPG or PNG, max 5 MB each)
                </p>
                {reapplyClaim && existingDocCount > 0 && (
                  <p className="text-xs text-slate-500 mb-2">
                    {existingDocCount} existing document
                    {existingDocCount > 1 ? "s" : ""} will be kept.{" "}
                    {maxNewDocs > 0
                      ? `You can attach up to ${maxNewDocs} more.`
                      : "Maximum of 10 documents reached."}
                  </p>
                )}

                <div className="space-y-2.5">
                  {cDocs.map((d, i) => (
                    <div
                      key={i}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 flex flex-col sm:flex-row sm:items-center gap-2"
                    >
                      <select
                        aria-label={`Document ${i + 1} type`}
                        value={d.type}
                        onChange={(e) =>
                          setCDocs((prev) =>
                            prev.map((x, j) =>
                              j === i ? { ...x, type: e.target.value } : x
                            )
                          )
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                      >
                        {Object.entries(DOC_LABELS).map(([v, l]) => (
                          <option key={v} value={v}>
                            {l}
                          </option>
                        ))}
                      </select>

                      <input
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                        aria-label={`Upload document ${i + 1}`}
                        onChange={(e) => {
                          const file = e.target.files?.[0] || null;
                          setCDocs((prev) =>
                            prev.map((x, j) => (j === i ? { ...x, file } : x))
                          );
                        }}
                        className="flex-1 min-w-0 text-xs text-slate-700"
                      />

                      {cDocs.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setCDocs((prev) => prev.filter((_, j) => j !== i))
                          }
                          className="text-xs font-semibold text-rose-600 hover:underline self-start sm:self-auto"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                {cDocs.length < maxNewDocs && (
                  <button
                    type="button"
                    onClick={() =>
                      setCDocs((prev) => [
                        ...prev,
                        { type: "other", file: null },
                      ])
                    }
                    className="mt-2.5 text-xs font-semibold text-teal-700 hover:underline"
                  >
                    + Add another document
                  </button>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 mt-6 pt-4 border-t border-slate-100">
              <button
                type="button"
                disabled={cSaving}
                onClick={closeClaimModal}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={cSaving || hospitals.length === 0}
                className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-5 py-2 text-sm font-semibold disabled:opacity-50 transition"
              >
                {cSaving
                  ? "Submitting..."
                  : reapplyClaim
                    ? "Resubmit claim"
                    : "Submit claim"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Enrollment modal */}
      {enrollTarget && (
        <div
          className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget && !enrollSaving) {
              setEnrollTarget(null);
            }
          }}
        >
          <form
            onSubmit={submitEnrollment}
            className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 sm:p-8 my-8"
          >
            <div className="flex items-start justify-between gap-3 mb-5 pb-4 border-b border-slate-100">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  Apply for {enrollTarget.plan.name}
                </h2>
                <p className="text-sm text-slate-600 mt-0.5">
                  {enrollTarget.insurerName} · Cover{" "}
                  {formatINR(enrollTarget.plan.sum_insured)}
                </p>
              </div>
              <button
                type="button"
                disabled={enrollSaving}
                onClick={() => setEnrollTarget(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                ✕
              </button>
            </div>

            {enrollError && (
              <p
                role="alert"
                className="mb-5 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-700"
              >
                {enrollError}
              </p>
            )}

            {/* 1. Personal information */}
            <h3 className="text-xs font-bold text-teal-700 uppercase tracking-wider mb-3">
              1. Personal information
            </h3>
            <div className="grid gap-3.5 sm:grid-cols-2 mb-7">
              <label className="block sm:col-span-2">
                <span className="text-sm font-semibold text-slate-700">
                  Full name *
                </span>
                <input
                  type="text"
                  required
                  value={enrollForm.full_name}
                  onChange={(e) =>
                    setEnrollForm({ ...enrollForm, full_name: e.target.value })
                  }
                  className={INPUT_CLS}
                />
              </label>

              <label className="block">
                <span className="text-sm font-semibold text-slate-700">
                  Date of birth *
                </span>
                <input
                  type="date"
                  required
                  value={enrollForm.date_of_birth}
                  onChange={(e) =>
                    setEnrollForm({
                      ...enrollForm,
                      date_of_birth: e.target.value,
                    })
                  }
                  className={INPUT_CLS}
                />
              </label>

              <label className="block">
                <span className="text-sm font-semibold text-slate-700">
                  Gender
                </span>
                <select
                  value={enrollForm.gender}
                  onChange={(e) =>
                    setEnrollForm({ ...enrollForm, gender: e.target.value })
                  }
                  className={INPUT_CLS}
                >
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="other">Other</option>
                </select>
              </label>

              <label className="block">
                <span className="text-sm font-semibold text-slate-700">
                  Mobile number *
                </span>
                <input
                  type="tel"
                  required
                  value={enrollForm.mobile_number}
                  onChange={(e) =>
                    setEnrollForm({
                      ...enrollForm,
                      mobile_number: e.target.value,
                    })
                  }
                  className={INPUT_CLS}
                />
              </label>

              <label className="block">
                <span className="text-sm font-semibold text-slate-700">
                  Email address *
                </span>
                <input
                  type="email"
                  required
                  value={enrollForm.email}
                  onChange={(e) =>
                    setEnrollForm({ ...enrollForm, email: e.target.value })
                  }
                  className={INPUT_CLS}
                />
              </label>

              <label className="block sm:col-span-2">
                <span className="text-sm font-semibold text-slate-700">
                  Residential address *
                </span>
                <textarea
                  rows={2}
                  required
                  value={enrollForm.residential_address}
                  onChange={(e) =>
                    setEnrollForm({
                      ...enrollForm,
                      residential_address: e.target.value,
                    })
                  }
                  className={INPUT_CLS}
                />
              </label>
            </div>

            {/* 2. Medical history */}
            <h3 className="text-xs font-bold text-teal-700 uppercase tracking-wider mb-1">
              2. Medical history
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              Share any medical conditions diagnosed before applying.
            </p>

            <div className="space-y-4 mb-7 rounded-2xl bg-slate-50/80 border border-slate-200/80 p-4">
              <div>
                <p className="text-sm font-semibold text-slate-800 mb-2">
                  Do you have any pre-existing disease or medical condition? *
                </p>
                <div className="flex gap-3 text-sm">
                  {(["yes", "no"] as const).map((val) => {
                    const active = enrollForm.has_preexisting_disease === val;
                    return (
                      <label
                        key={val}
                        className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-xl border cursor-pointer font-medium transition ${
                          active
                            ? "border-teal-600 bg-teal-50 text-teal-800"
                            : "border-slate-200 bg-white text-slate-700"
                        }`}
                      >
                        <input
                          type="radio"
                          name="has_preexisting_disease"
                          value={val}
                          checked={active}
                          onChange={(e) =>
                            setEnrollForm({
                              ...enrollForm,
                              has_preexisting_disease: e.target.value,
                            })
                          }
                          className="accent-teal-600"
                        />
                        {val === "yes" ? "Yes" : "No"}
                      </label>
                    );
                  })}
                </div>
              </div>

              {enrollForm.has_preexisting_disease === "yes" && (
                <>
                  <div>
                    <p className="text-sm font-semibold text-slate-800 mb-2">
                      Select applicable conditions
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm text-slate-800">
                      {CONDITIONS.map((cond) => (
                        <label
                          key={cond}
                          className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 cursor-pointer transition ${
                            enrollForm.preexisting_conditions.includes(cond)
                              ? "border-teal-500 bg-teal-50/70"
                              : "border-slate-200 bg-white"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={enrollForm.preexisting_conditions.includes(
                              cond
                            )}
                            onChange={() => toggleCondition(cond)}
                            className="accent-teal-600"
                          />
                          <span className="text-xs font-medium">{cond}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <label className="block">
                    <span className="text-sm font-semibold text-slate-700">
                      Approximate diagnosis date
                    </span>
                    <input
                      type="date"
                      value={enrollForm.approximate_diagnosis_date}
                      onChange={(e) =>
                        setEnrollForm({
                          ...enrollForm,
                          approximate_diagnosis_date: e.target.value,
                        })
                      }
                      className={INPUT_CLS}
                    />
                  </label>
                </>
              )}

              <div>
                <p className="text-sm font-semibold text-slate-800 mb-2">
                  Are you currently taking medication or receiving treatment?
                </p>
                <div className="flex gap-3 text-sm">
                  {(["yes", "no"] as const).map((val) => {
                    const active = enrollForm.currently_on_medication === val;
                    return (
                      <label
                        key={val}
                        className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-xl border cursor-pointer font-medium transition ${
                          active
                            ? "border-teal-600 bg-teal-50 text-teal-800"
                            : "border-slate-200 bg-white text-slate-700"
                        }`}
                      >
                        <input
                          type="radio"
                          name="currently_on_medication"
                          value={val}
                          checked={active}
                          onChange={(e) =>
                            setEnrollForm({
                              ...enrollForm,
                              currently_on_medication: e.target.value,
                            })
                          }
                          className="accent-teal-600"
                        />
                        {val === "yes" ? "Yes" : "No"}
                      </label>
                    );
                  })}
                </div>
              </div>

              {enrollForm.currently_on_medication === "yes" && (
                <label className="block">
                  <span className="text-sm font-semibold text-slate-700">
                    Medication or treatment details
                  </span>
                  <textarea
                    rows={2}
                    value={enrollForm.medication_details}
                    onChange={(e) =>
                      setEnrollForm({
                        ...enrollForm,
                        medication_details: e.target.value,
                      })
                    }
                    className={INPUT_CLS}
                  />
                </label>
              )}
            </div>

            {/* 3. Payment */}
            <h3 className="text-xs font-bold text-teal-700 uppercase tracking-wider mb-1">
              3. Annual premium payment
            </h3>
            <p className="text-xs text-slate-500 mb-3">
              One-time annual payment. Automatically refunded if your
              application isn&apos;t approved.
            </p>

            <div className="space-y-2 mb-4">
              {[
                { id: "upi", title: "UPI", sub: "Pay using a supported UPI app" },
                {
                  id: "card",
                  title: "Debit / Credit Card",
                  sub: "Use your Visa, Mastercard, or RuPay card",
                },
                {
                  id: "netbanking",
                  title: "Net banking",
                  sub: "Pay directly through your bank",
                },
              ].map((m) => {
                const active = enrollForm.payment_method === m.id;
                return (
                  <label
                    key={m.id}
                    className={`flex items-start gap-3 border rounded-2xl p-3.5 cursor-pointer transition ${
                      active
                        ? "border-teal-600 bg-teal-50/50 ring-2 ring-teal-500/15"
                        : "border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <input
                      type="radio"
                      name="payment_method"
                      value={m.id}
                      checked={active}
                      onChange={(e) =>
                        setEnrollForm({
                          ...enrollForm,
                          payment_method: e.target.value,
                        })
                      }
                      className="mt-1 accent-teal-600"
                    />
                    <div>
                      <p className="text-sm font-bold text-slate-900">
                        {m.title}
                      </p>
                      <p className="text-xs text-slate-600">{m.sub}</p>
                    </div>
                  </label>
                );
              })}
            </div>

            <div className="flex items-center justify-between rounded-2xl bg-slate-900 text-white px-5 py-4 mb-6">
              <span className="text-sm text-slate-300 font-medium">
                Annual premium
              </span>
              <span className="text-xl font-extrabold">
                {Number(enrollTarget.plan.annual_premium) > 0
                  ? formatINR(enrollTarget.plan.annual_premium)
                  : "Free"}
              </span>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={enrollSaving}
                onClick={() => setEnrollTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={enrollSaving}
                className="rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white px-5 py-2.5 text-sm font-semibold shadow-md shadow-teal-600/25 disabled:opacity-50 transition"
              >
                {enrollSaving
                  ? "Processing..."
                  : Number(enrollTarget.plan.annual_premium) > 0
                    ? `Pay ${formatINR(enrollTarget.plan.annual_premium)} & Submit`
                    : "Submit application"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}