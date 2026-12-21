"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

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

type ClaimDoc = {
  id: number;
  doc_type: string;
  url: string;
};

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
    <div className="flex items-center gap-1 mt-3">
      {STEPS.map((s, i) => {
        const color =
          i < done
            ? "bg-green-500"
            : i === failedAt
              ? "bg-red-500"
              : i === done
                ? "bg-blue-500"
                : "bg-gray-300";

        return (
          <div key={s} className="flex-1">
            <div className={`h-1.5 rounded ${color}`} />
            <p className="text-[11px] text-gray-600 mt-1">{s}</p>
          </div>
        );
      })}
    </div>
  );
}

const bearer = (): HeadersInit => ({
  Authorization: `Bearer ${sessionStorage.getItem("access_token")}`,
});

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

export default function PatientDashboard() {
  const router = useRouter();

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
  const [cPackage, setCPackage] = useState(""); // "" = not chosen, "other" = manual, else package id

  const [cDocs, setCDocs] = useState<
    { type: string; file: File | null }[]
  >([{ type: "bill", file: null }]);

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

        if (!insurersRes.ok) {
          throw new Error("Failed to load insurers");
        }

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

  function logout() {
    sessionStorage.clear();
    router.push("/login");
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
      {
        method: "POST",
        body: JSON.stringify(payload),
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
      throw new Error(
        formatApiError(
          verifyData,
          `Could not verify enrollment (${verifyRes.status}).`
        )
      );
    }

    setMyPolicies((prev) => [verifyData as unknown as MyPolicy, ...prev]);
    setEnrollTarget(null);
    setMessage({
      type: "success",
      text: "Application submitted! Waiting for insurance provider review.",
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
      preexisting_conditions: hasDisease ? enrollForm.preexisting_conditions : [],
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
        {
          method: "POST",
          body: JSON.stringify(basePayload),
        }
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
          "Razorpay checkout failed to load. Please refresh and try again."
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
        modal: {
          ondismiss: () => setEnrollSaving(false),
        },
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
    if (status === "ready") {
      loadClaims();
    }
  }, [status]);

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

      if (res.ok) {
        setHospitals(await res.json());
      } else {
        setCError("Could not load hospitals. Please close and try again.");
      }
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

      if (hRes.ok) {
        setHospitals(await hRes.json());
      } else {
        setCError("Could not load hospitals. Please close and try again.");
      }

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
        // Keep manual entry available if packages cannot be loaded.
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

      const allowedTypes = [
        "application/pdf",
        "image/jpeg",
        "image/png",
      ];

      if (!allowedTypes.includes(file.type)) {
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
        {
          method: "POST",
          body: fd,
        },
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

    insurers.forEach((i) =>
      i.plans.forEach((p) => schemes.add(p.scheme_type))
    );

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
      <main className="min-h-screen flex items-center justify-center bg-gray-50">
        <p className="text-gray-600">Loading plans...</p>
      </main>
    );
  }

  if (status === "forbidden") {
    return (
      <main className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="bg-white p-8 rounded-lg shadow-md max-w-sm text-center">
          <h1 className="text-xl font-semibold text-gray-900 mb-2">
            Patients only
          </h1>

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
          <p className="text-red-600 mb-4">
            Could not load insurance plans.
          </p>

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
              Could not load your enrolled policies. Plans below are still
              available.
            </p>
          )}

          {myPolicies.length === 0 ? (
            <p className="text-sm text-gray-600 bg-white rounded-lg shadow-sm p-4">
              You are not enrolled in any plan yet. Pick one below.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {myPolicies.map((pol) => (
                <div
                  key={pol.id}
                  className="bg-white rounded-lg shadow-sm border p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-gray-900">
                        {pol.insurer_name}
                      </p>
                      <p className="text-sm text-gray-700">
                        {pol.plan?.name}
                      </p>
                    </div>

                    {(() => {
                      if (pol.status === "pending") {
                        return (
                          <span className="text-xs px-2 py-1 rounded bg-amber-50 text-amber-700">
                            Pending Insurer Review
                          </span>
                        );
                      }
                      if (pol.status === "rejected") {
                        return (
                          <span className="text-xs px-2 py-1 rounded bg-red-50 text-red-700">
                            Rejected
                          </span>
                        );
                      }
                      if (
                        pol.status === "active" &&
                        !pol.can_claim &&
                        pol.waiting_period_ends_at
                      ) {
                        return (
                          <span className="text-xs px-2 py-1 rounded bg-blue-50 text-blue-700">
                            Waiting Period (until{" "}
                            {formatDate(pol.waiting_period_ends_at)})
                          </span>
                        );
                      }
                      if (pol.can_claim) {
                        return (
                          <span className="text-xs px-2 py-1 rounded bg-green-50 text-green-700">
                            Active
                          </span>
                        );
                      }
                      return (
                        <span className="text-xs px-2 py-1 rounded bg-gray-100 text-gray-600">
                          Inactive
                        </span>
                      );
                    })()}
                  </div>

                  <p className="text-sm text-gray-600 mt-2">
                    {SCHEME_LABELS[pol.plan?.scheme_type] ||
                      pol.plan?.scheme_type}{" "}
                    · Cover {formatINR(pol.plan?.sum_insured)} · Co-pay{" "}
                    {Number(pol.plan?.co_pay_percent)}%
                  </p>

                  <p className="text-xs text-gray-500 mt-1">
                    Enrolled {formatDate(pol.created_at)}
                    {pol.policy_number && ` · Policy no. ${pol.policy_number}`}
                  </p>

                  {pol.status === "active" &&
                    !pol.can_claim &&
                    pol.waiting_period_ends_at && (
                      <p className="text-xs text-amber-700 mt-1">
                        Claims cannot be filed during the waiting period (ends{" "}
                        {formatDate(pol.waiting_period_ends_at)}).
                      </p>
                    )}

                  {pol.status === "rejected" && (
                    <div className="mt-2 space-y-1.5">
                      {pol.provider_note && (
                        <p className="text-xs text-red-700">
                          Insurer note: {pol.provider_note}
                        </p>
                      )}

                      {pol.payment_status === "refunded" && (
                        <p className="text-xs text-green-700 font-medium">
                          Premium of {formatINR(pol.premium)} refunded
                          {pol.razorpay_payment_id
                            ? ` (original payment: ${pol.razorpay_payment_id})`
                            : ""}
                          .
                        </p>
                      )}

                      <div className="flex justify-end pt-1">
                        <button
                          type="button"
                          disabled={enrolledPlans.has(pol.plan?.id)}
                          onClick={() => openReapplyPolicyModal(pol)}
                          className="bg-blue-600 text-white rounded px-3 py-1.5 text-xs font-medium hover:bg-blue-700 disabled:opacity-50"
                        >
                          {enrolledPlans.has(pol.plan?.id)
                            ? "Reapplied"
                            : "Reapply"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* My claims */}
        <section className="mb-8">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-medium text-gray-900">
              My claims ({claims.length})
            </h2>

            <div className="flex gap-2">
              <button
                onClick={loadClaims}
                className="border rounded px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
              >
                Refresh
              </button>

              <button
                onClick={openClaim}
                disabled={!hasClaimablePolicy}
                className="bg-blue-600 text-white rounded px-3 py-1.5 text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
              >
                + New claim
              </button>
            </div>
          </div>

          {claimsError && (
            <p className="mb-3 rounded px-4 py-2 text-sm bg-red-50 text-red-700 border border-red-200">
              {claimsError}
            </p>
          )}

          {!hasClaimablePolicy && (
            <p className="text-sm text-gray-600 mb-3">
              You need an active policy past its waiting period to file a claim.
            </p>
          )}

          {claims.length === 0 ? (
            <p className="text-sm text-gray-600 bg-white rounded-lg shadow-sm p-4">
              No claims yet.
            </p>
          ) : (
            <div className="space-y-3">
              {claims.map((c) => (
                <div
                  key={c.id}
                  className="bg-white rounded-lg shadow-sm border p-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                    <div>
                      <p className="font-semibold text-gray-900">
                        {c.procedure}
                        {c.resubmitted && (
                          <span className="ml-2 text-xs font-normal px-2 py-0.5 rounded bg-amber-50 text-amber-700">
                            Resubmitted
                          </span>
                        )}
                      </p>

                      <p className="text-sm text-gray-600">
                        {c.hospital_name} · {c.insurer_name} ({c.plan_name}) ·{" "}
                        {formatDate(c.requested_at)}
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="font-medium text-gray-900">
                        {formatINR(
                          c.approved_amount ?? c.estimated_amount
                        )}
                      </p>

                      <p
                        className={`text-xs font-medium ${
                          c.stage.startsWith("rejected")
                            ? "text-red-600"
                            : c.stage === "paid"
                              ? "text-green-600"
                              : "text-blue-600"
                        }`}
                      >
                        {STAGE_LABEL[c.stage] || c.stage}
                      </p>
                    </div>
                  </div>

                  <Tracker stage={c.stage} />

                  {c.stage === "rejected_hospital" && c.hospital_note && (
                    <p className="text-sm text-red-700 mt-2">
                      Hospital note: {c.hospital_note}
                    </p>
                  )}

                  {c.stage === "rejected_insurer" && c.insurer_note && (
                    <p className="text-sm text-red-700 mt-2">
                      Insurer note: {c.insurer_note}
                    </p>
                  )}

                  {c.stage === "paid" && (
                    <p className="text-sm text-green-700 mt-2">
                      Payment reference: {c.payment_reference}
                    </p>
                  )}

                  {c.documents.length > 0 && (
                    <div className="flex flex-wrap gap-3 mt-2">
                      {c.documents.map((d) => (
                        <a
                          key={d.id}
                          href={d.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs text-blue-600 underline"
                        >
                          {DOC_LABELS[d.doc_type] || d.doc_type}
                        </a>
                      ))}
                    </div>
                  )}

                  {(c.stage === "rejected_hospital" ||
                    c.stage === "rejected_insurer") && (
                    <div className="mt-3 flex justify-end">
                      <button
                        type="button"
                        disabled={!hasClaimablePolicy}
                        onClick={() => void openReapplyClaim(c)}
                        className="bg-blue-600 text-white rounded px-3 py-1.5 text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
                      >
                        Reapply
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Browse plans */}
        <h2 className="text-lg font-medium text-gray-900 mb-1">
          Insurance plans
        </h2>

        <p className="text-sm text-gray-600 mb-4">
          Compare plans from different insurers and enroll in the one that
          fits you.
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
          <p className="text-gray-600 text-center py-12">
            No plans match your search.
          </p>
        ) : (
          <div className="space-y-6">
            {filtered.map((ins) => (
              <section
                key={ins.id}
                className="bg-white rounded-lg shadow-md p-5"
              >
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-lg font-semibold text-gray-900">
                    {ins.name}
                  </h3>

                  <span className="text-xs px-2 py-1 rounded bg-gray-100 text-gray-700">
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

                    return (
                      <div key={plan.id} className="border rounded-lg">
                        <div className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                          <div>
                            <p className="font-medium text-gray-900">
                              {plan.name}
                            </p>

                            <p className="text-sm text-gray-600">
                              {SCHEME_LABELS[plan.scheme_type] ||
                                plan.scheme_type}{" "}
                              · Cover {formatINR(plan.sum_insured)} · Premium{" "}
                              {formatINR(plan.annual_premium)}/yr · Co-pay{" "}
                              {Number(plan.co_pay_percent)}%
                            </p>
                          </div>

                          <div className="flex gap-2">
                            <button
                              onClick={() =>
                                setExpandedPlan(open ? null : plan.id)
                              }
                              className="border rounded px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
                            >
                              {open ? "Hide details" : "View details"}
                            </button>

                            <button
                              onClick={() => openEnrollModal(ins.id, ins.name, plan)}
                              disabled={enrolled}
                              className="bg-blue-600 text-white rounded px-3 py-1.5 text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
                            >
                              {enrolled ? "Applied / Enrolled" : "Enroll"}
                            </button>
                          </div>
                        </div>

                        {open && (
                          <div className="border-t px-4 py-4 grid gap-4 sm:grid-cols-3 text-sm">
                            <div>
                              <h4 className="font-medium text-gray-900 mb-1">
                                Room eligibility
                              </h4>

                              <ul className="text-gray-700 space-y-0.5">
                                {room.category && (
                                  <li>Category: {pretty(room.category)}</li>
                                )}

                                {room.cap_per_day !== undefined && (
                                  <li>
                                    Room cap: {formatINR(room.cap_per_day)}/day
                                  </li>
                                )}

                                {room.icu_covered !== undefined && (
                                  <li>
                                    ICU:{" "}
                                    {room.icu_covered
                                      ? "Covered"
                                      : "Not covered"}
                                  </li>
                                )}

                                {room.icu_cap_per_day !== undefined && (
                                  <li>
                                    ICU cap:{" "}
                                    {formatINR(room.icu_cap_per_day)}/day
                                  </li>
                                )}
                              </ul>
                            </div>

                            <div>
                              <h4 className="font-medium text-gray-900 mb-1">
                                Covered procedures
                              </h4>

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
                              <h4 className="font-medium text-gray-900 mb-1">
                                Exclusions
                              </h4>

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

      {/* Submit / reapply claim modal */}
      {showClaim && (
        <div
          className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget && !cSaving) {
              closeClaimModal();
            }
          }}
        >
          <form
            onSubmit={submitClaim}
            aria-labelledby="claim-modal-title"
            className="bg-white rounded-lg shadow-md w-full max-w-lg p-6 my-8"
          >
            <h2
              id="claim-modal-title"
              className="text-lg font-semibold text-gray-900 mb-4"
            >
              {reapplyClaim ? "Reapply rejected claim" : "Submit a claim"}
            </h2>

            {reapplyClaim &&
              (reapplyClaim.hospital_note || reapplyClaim.insurer_note) && (
                <div className="mb-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  <p className="font-medium">Previous rejection reason</p>
                  <p>
                    {reapplyClaim.stage === "rejected_insurer"
                      ? reapplyClaim.insurer_note
                      : reapplyClaim.hospital_note}
                  </p>
                </div>
              )}

            {cError && (
              <p
                role="alert"
                className="text-red-600 text-sm mb-3"
              >
                {cError}
              </p>
            )}

            <label className="block mb-3">
              <span className="text-sm font-medium text-gray-700">
                Policy
              </span>

              <select
                value={cPolicy}
                onChange={(e) => setCPolicy(e.target.value)}
                required
                className="mt-1 w-full border rounded px-3 py-2 text-gray-900 bg-white"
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

            <label className="block mb-3">
              <span className="text-sm font-medium text-gray-700">
                Hospital
              </span>

              <select
                value={cHospital}
                onChange={(e) => pickHospital(e.target.value)}
                required
                className="mt-1 w-full border rounded px-3 py-2 text-gray-900 bg-white"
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
                <span className="block text-xs text-gray-500 mt-1">
                  No hospitals are available. Check that the hospital list
                  endpoint is returning data.
                </span>
              )}
            </label>

            {cHospital && packages.length > 0 && (
              <label className="block mb-3">
                <span className="text-sm font-medium text-gray-700">Hospital package</span>
                <select
                  value={cPackage}
                  onChange={(e) => setCPackage(e.target.value)}
                  required
                  className="mt-1 w-full border rounded px-3 py-2 text-gray-900 bg-white"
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

            {cPackage && cPackage !== "other" && (() => {
              const sel = packages.find((p) => String(p.id) === cPackage);
              return sel ? (
                <div className="mb-3 rounded border bg-gray-50 p-3 text-sm text-gray-700">
                  <p className="font-medium text-gray-900">{sel.name}</p>
                  {sel.description && <p className="mt-1">{sel.description}</p>}
                  <p className="mt-1">
                    Fixed price: <span className="font-medium">{formatINR(sel.price)}</span>
                  </p>
                </div>
              ) : null;
            })()}

            {cHospital && cPackage === "other" && (
              <>
                <label className="block mb-3">
                  <span className="text-sm font-medium text-gray-700">Procedure / treatment</span>
                  <input
                    value={cProc}
                    onChange={(e) => setCProc(e.target.value)}
                    required
                    maxLength={250}
                    className="mt-1 w-full border rounded px-3 py-2 text-gray-900"
                    placeholder="Enter procedure or treatment"
                  />
                </label>
                <label className="block mb-3">
                  <span className="text-sm font-medium text-gray-700">Estimated amount (₹)</span>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    value={cAmount}
                    onChange={(e) => setCAmount(e.target.value)}
                    required
                    className="mt-1 w-full border rounded px-3 py-2 text-gray-900"
                    placeholder="Enter amount"
                  />
                </label>
              </>
            )}

            <label className="block mb-3">
              <span className="text-sm font-medium text-gray-700">
                Details (optional)
              </span>

              <textarea
                value={cDesc}
                onChange={(e) => setCDesc(e.target.value)}
                rows={2}
                maxLength={2000}
                className="mt-1 w-full border rounded px-3 py-2 text-gray-900"
                placeholder="Additional information about the claim"
              />
            </label>

            <p className="text-sm font-medium text-gray-700 mb-1">
              Documents (PDF, JPG or PNG, max 5 MB each)
            </p>

            {reapplyClaim && existingDocCount > 0 && (
              <p className="text-xs text-gray-600 mb-2">
                {existingDocCount} existing document
                {existingDocCount > 1 ? "s" : ""} will be kept.
                {maxNewDocs > 0
                  ? ` You can optionally attach up to ${maxNewDocs} more.`
                  : " Maximum of 10 documents reached."}
              </p>
            )}

            {cDocs.map((d, i) => (
              <div
                key={i}
                className="flex flex-col sm:flex-row sm:items-center gap-2 mb-3"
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
                  className="border rounded px-2 py-2 text-sm text-gray-900 bg-white"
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
                      prev.map((x, j) =>
                        j === i ? { ...x, file } : x
                      )
                    );
                  }}
                  className="flex-1 min-w-0 text-sm text-gray-700"
                />

                {cDocs.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setCDocs((prev) =>
                        prev.filter((_, j) => j !== i)
                      )
                    }
                    className="text-sm text-red-600 hover:underline self-start sm:self-auto"
                  >
                    Remove
                  </button>
                )}

                {d.file && (
                  <span className="text-xs text-gray-500 break-all">
                    {d.file.name}
                  </span>
                )}
              </div>
            ))}

            {cDocs.length < maxNewDocs && (
              <button
                type="button"
                onClick={() =>
                  setCDocs((prev) => [
                    ...prev,
                    { type: "other", file: null },
                  ])
                }
                className="text-sm text-blue-600 hover:underline mb-5"
              >
                + Add another document
              </button>
            )}

            <div className="flex justify-end gap-2 mt-3">
              <button
                type="button"
                disabled={cSaving}
                onClick={closeClaimModal}
                className="border rounded px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                Cancel
              </button>

              <button
                type="submit"
                disabled={cSaving || hospitals.length === 0}
                className="bg-blue-600 text-white rounded px-4 py-2 text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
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

      {/* Enrollment form & Razorpay modal */}
      {enrollTarget && (
        <div
          className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget && !enrollSaving) {
              setEnrollTarget(null);
            }
          }}
        >
          <form
            onSubmit={submitEnrollment}
            className="bg-white rounded-lg shadow-md w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 my-8"
          >
            <h2 className="text-lg font-semibold text-gray-900">
              Enroll in {enrollTarget.plan.name}
            </h2>
            <p className="text-sm text-gray-600 mb-4">
              {enrollTarget.insurerName} · Cover{" "}
              {formatINR(enrollTarget.plan.sum_insured)}
            </p>

            {enrollError && (
              <p role="alert" className="text-red-600 text-sm mb-4">
                {enrollError}
              </p>
            )}

            {/* Section 1: Personal information */}
            <h3 className="text-sm font-semibold text-gray-900 uppercase tracking-wide mb-3">
              Personal information
            </h3>

            <div className="grid gap-3 sm:grid-cols-2 mb-6">
              <label className="block sm:col-span-2">
                <span className="text-sm font-medium text-gray-700">Full name *</span>
                <input
                  type="text"
                  required
                  value={enrollForm.full_name}
                  onChange={(e) =>
                    setEnrollForm({ ...enrollForm, full_name: e.target.value })
                  }
                  className="mt-1 w-full border rounded px-3 py-2 text-gray-900"
                />
              </label>

              <label className="block">
                <span className="text-sm font-medium text-gray-700">Date of birth *</span>
                <input
                  type="date"
                  required
                  value={enrollForm.date_of_birth}
                  onChange={(e) =>
                    setEnrollForm({ ...enrollForm, date_of_birth: e.target.value })
                  }
                  className="mt-1 w-full border rounded px-3 py-2 text-gray-900"
                />
              </label>

              <label className="block">
                <span className="text-sm font-medium text-gray-700">Gender</span>
                <select
                  value={enrollForm.gender}
                  onChange={(e) =>
                    setEnrollForm({ ...enrollForm, gender: e.target.value })
                  }
                  className="mt-1 w-full border rounded px-3 py-2 text-gray-900 bg-white"
                >
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="other">Other</option>
                </select>
              </label>

              <label className="block">
                <span className="text-sm font-medium text-gray-700">Mobile number *</span>
                <input
                  type="tel"
                  required
                  value={enrollForm.mobile_number}
                  onChange={(e) =>
                    setEnrollForm({ ...enrollForm, mobile_number: e.target.value })
                  }
                  className="mt-1 w-full border rounded px-3 py-2 text-gray-900"
                />
              </label>

              <label className="block">
                <span className="text-sm font-medium text-gray-700">Email address *</span>
                <input
                  type="email"
                  required
                  value={enrollForm.email}
                  onChange={(e) =>
                    setEnrollForm({ ...enrollForm, email: e.target.value })
                  }
                  className="mt-1 w-full border rounded px-3 py-2 text-gray-900"
                />
              </label>

              <label className="block sm:col-span-2">
                <span className="text-sm font-medium text-gray-700">Residential address *</span>
                <textarea
                  rows={2}
                  required
                  value={enrollForm.residential_address}
                  onChange={(e) =>
                    setEnrollForm({ ...enrollForm, residential_address: e.target.value })
                  }
                  className="mt-1 w-full border rounded px-3 py-2 text-gray-900"
                />
              </label>
            </div>

            {/* Section 2: Pre-existing Diseases / Medical History */}
            <h3 className="text-sm font-semibold text-gray-900 uppercase tracking-wide mb-1">
              Pre-existing Diseases / Medical History
            </h3>
            <p className="text-xs text-gray-600 mb-3">
              Declare medical conditions diagnosed before applying for insurance.
            </p>

            <div className="space-y-4 mb-6">
              <div>
                <p className="text-sm font-medium text-gray-700 mb-1">
                  1. Do you have any pre-existing disease or medical condition? *
                </p>
                <div className="flex gap-4 text-sm text-gray-800">
                  {(["yes", "no"] as const).map((val) => (
                    <label key={val} className="inline-flex items-center gap-1.5">
                      <input
                        type="radio"
                        name="has_preexisting_disease"
                        value={val}
                        checked={enrollForm.has_preexisting_disease === val}
                        onChange={(e) =>
                          setEnrollForm({
                            ...enrollForm,
                            has_preexisting_disease: e.target.value,
                          })
                        }
                      />
                      {val === "yes" ? "Yes" : "No"}
                    </label>
                  ))}
                </div>
              </div>

              {enrollForm.has_preexisting_disease === "yes" && (
                <>
                  <div>
                    <p className="text-sm font-medium text-gray-700 mb-2">
                      2. Select applicable conditions
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm text-gray-800">
                      {CONDITIONS.map((cond) => (
                        <label key={cond} className="inline-flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={enrollForm.preexisting_conditions.includes(cond)}
                            onChange={() => toggleCondition(cond)}
                          />
                          {cond}
                        </label>
                      ))}
                    </div>
                  </div>

                  <label className="block">
                    <span className="text-sm font-medium text-gray-700">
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
                      className="mt-1 w-full border rounded px-3 py-2 text-gray-900"
                    />
                  </label>
                </>
              )}

              <div>
                <p className="text-sm font-medium text-gray-700 mb-1">
                  3. Are you currently taking medication or receiving treatment?
                </p>
                <div className="flex gap-4 text-sm text-gray-800">
                  {(["yes", "no"] as const).map((val) => (
                    <label key={val} className="inline-flex items-center gap-1.5">
                      <input
                        type="radio"
                        name="currently_on_medication"
                        value={val}
                        checked={enrollForm.currently_on_medication === val}
                        onChange={(e) =>
                          setEnrollForm({
                            ...enrollForm,
                            currently_on_medication: e.target.value,
                          })
                        }
                      />
                      {val === "yes" ? "Yes" : "No"}
                    </label>
                  ))}
                </div>
              </div>

              {enrollForm.currently_on_medication === "yes" && (
                <label className="block">
                  <span className="text-sm font-medium text-gray-700">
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
                    className="mt-1 w-full border rounded px-3 py-2 text-gray-900"
                  />
                </label>
              )}
            </div>

            {/* Section 3: Premium Payment */}
            <h3 className="text-sm font-semibold text-gray-900 uppercase tracking-wide mb-1">
              Premium Payment
            </h3>
            <p className="text-xs text-gray-600 mb-3">
              Health insurance · One-time annual payment
            </p>

            <div className="space-y-2 mb-4">
              {[
                { id: "upi", title: "UPI", sub: "Pay using a supported UPI app" },
                {
                  id: "card",
                  title: "Debit / Credit Card",
                  sub: "Use your payment card through a secure gateway",
                },
                {
                  id: "netbanking",
                  title: "Net banking",
                  sub: "Pay through your bank",
                },
              ].map((m) => (
                <label
                  key={m.id}
                  className={`flex items-start gap-3 border rounded p-3 cursor-pointer ${
                    enrollForm.payment_method === m.id
                      ? "border-blue-600 bg-blue-50/40"
                      : "border-gray-200"
                  }`}
                >
                  <input
                    type="radio"
                    name="payment_method"
                    value={m.id}
                    checked={enrollForm.payment_method === m.id}
                    onChange={(e) =>
                      setEnrollForm({ ...enrollForm, payment_method: e.target.value })
                    }
                    className="mt-1"
                  />
                  <div>
                    <p className="text-sm font-medium text-gray-900">{m.title}</p>
                    <p className="text-xs text-gray-600">{m.sub}</p>
                  </div>
                </label>
              ))}
            </div>

            <div className="flex items-center justify-between rounded bg-gray-50 border p-3 mb-5">
              <span className="text-sm text-gray-700">Annual premium</span>
              <span className="text-lg font-semibold text-gray-900">
                {formatINR(enrollTarget.plan.annual_premium)}
              </span>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={enrollSaving}
                onClick={() => setEnrollTarget(null)}
                className="border rounded px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={enrollSaving}
                className="bg-blue-600 text-white rounded px-4 py-2 text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
              >
                {enrollSaving
                  ? "Processing..."
                  : Number(enrollTarget.plan.annual_premium) > 0
                    ? `Pay ${formatINR(enrollTarget.plan.annual_premium)} & Submit`
                    : "Submit Application"}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}