"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import PatientDashboard from "./PatientDashboard";
import ProviderDashboard from "./ProviderDashboard";
import HospitalDashboard from "./HospitalDashboard";
import PageBackdrop from "../components/PageBackdrop";

export default function DashboardPage() {
  const router = useRouter();
  const [role, setRole] = useState<string | null>(null);

  useEffect(() => {
    const token = sessionStorage.getItem("access_token");
    const savedRole = sessionStorage.getItem("role");
    if (!token || !savedRole) {
      sessionStorage.clear();
      router.replace("/login");
      return;
    }
    setRole(savedRole);
  }, [router]);

  if (!role) {
    return (
      <PageBackdrop variant="patient">
        <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center">
          <div className="glass-light rounded-2xl px-6 py-4 flex items-center gap-3">
            <span className="h-4 w-4 rounded-full border-2 border-teal-600 border-t-transparent animate-spin" />
            <span className="text-sm font-medium text-slate-700">
              Loading your workspace...
            </span>
          </div>
        </div>
      </PageBackdrop>
    );
  }

  if (role === "insurance_provider") {
    return (
      <PageBackdrop variant="provider">
        <ProviderDashboard />
      </PageBackdrop>
    );
  }

  if (role === "hospital") {
    return (
      <PageBackdrop variant="hospital">
        <HospitalDashboard />
      </PageBackdrop>
    );
  }

  return (
    <PageBackdrop variant="patient">
      <PatientDashboard />
    </PageBackdrop>
  );
}