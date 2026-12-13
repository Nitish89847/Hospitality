"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import PatientDashboard from "./PatientDashboard";
import ProviderDashboard from "./ProviderDashboard";
import HospitalDashboard from "./HospitalDashboard";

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
      <main className="min-h-screen flex items-center justify-center bg-gray-50">
        <p className="text-gray-600">Loading...</p>
      </main>
    );
  }

  if (role === "insurance_provider") return <ProviderDashboard />;
  if (role === "hospital") return <HospitalDashboard />;
  return <PatientDashboard />; // patients; other roles see "Patients only"
}