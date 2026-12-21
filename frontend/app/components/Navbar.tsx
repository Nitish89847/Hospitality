"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

const ROLE_META: Record<string, { label: string; badge: string }> = {
  patient: {
    label: "Patient",
    badge: "bg-teal-500/15 text-teal-700 border-teal-200",
  },
  hospital: {
    label: "Hospital",
    badge: "bg-sky-500/15 text-sky-700 border-sky-200",
  },
  insurance_provider: {
    label: "Insurer",
    badge: "bg-indigo-500/15 text-indigo-700 border-indigo-200",
  },
};

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [auth, setAuth] = useState({ ready: false, loggedIn: false, role: "" });

  useEffect(() => {
    const token = sessionStorage.getItem("access_token");
    const role = sessionStorage.getItem("role") || "";
    setAuth({ ready: true, loggedIn: Boolean(token), role });
  }, [pathname]);

  function handleLogout() {
    sessionStorage.clear();
    setAuth({ ready: true, loggedIn: false, role: "" });
    router.push("/login");
  }

  // All 3 dashboards use their own full-height sidebar navigation
  if (pathname.startsWith("/dashboard")) {
    return null;
  }

  const isDarkHero =
    pathname === "/" || pathname === "/login" || pathname === "/register";
  const roleInfo = ROLE_META[auth.role];

  return (
    <header
      className={`sticky top-0 z-40 h-16 border-b backdrop-blur-xl transition-colors ${
        isDarkHero
          ? "bg-slate-950/60 border-white/10 text-white"
          : "bg-white/80 border-slate-200/80 text-slate-900"
      }`}
    >
      <div className="max-w-7xl h-full mx-auto px-4 sm:px-6 flex items-center justify-between gap-4">
        <Link
          href={auth.loggedIn ? "/dashboard" : "/"}
          className="flex items-center gap-2.5 group"
        >
          <span className="h-9 w-9 rounded-xl bg-gradient-to-br from-teal-500 to-emerald-600 text-white flex items-center justify-center shadow-sm shadow-teal-600/30 transition-transform group-hover:scale-105">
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
            <span className="font-bold tracking-tight text-base">
              Hospitality
            </span>
            <span
              className={`hidden sm:block text-[10px] font-medium tracking-wider uppercase ${
                isDarkHero ? "text-teal-300/90" : "text-slate-500"
              }`}
            >
              Health &amp; Insurance
            </span>
          </div>
        </Link>

        <nav className="flex items-center gap-2 sm:gap-3">
          {auth.ready && auth.loggedIn ? (
            <>
              <Link
                href="/dashboard"
                className={`px-3 py-1.5 rounded-lg text-sm font-medium transition ${
                  pathname.startsWith("/dashboard")
                    ? isDarkHero
                      ? "bg-white/15 text-white"
                      : "bg-teal-50 text-teal-700"
                    : isDarkHero
                    ? "text-slate-200 hover:bg-white/10"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                Dashboard
              </Link>

              {roleInfo && (
                <span
                  className={`hidden md:inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold border ${
                    isDarkHero
                      ? "bg-white/10 text-teal-200 border-white/20"
                      : roleInfo.badge
                  }`}
                >
                  {roleInfo.label}
                </span>
              )}

              <button
                onClick={handleLogout}
                className={`ml-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium border transition ${
                  isDarkHero
                    ? "border-white/20 text-rose-200 hover:bg-rose-500/20"
                    : "border-slate-200 text-rose-600 hover:bg-rose-50 hover:border-rose-200"
                }`}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-4 w-4 shrink-0"
                  aria-hidden="true"
                >
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                  <path d="M16 17l5-5-5-5" />
                  <path d="M21 12H9" />
                </svg>
                <span>Log out</span>
              </button>
            </>
          ) : auth.ready ? (
            <>
              <Link
                href="/login"
                className={`px-3.5 py-2 rounded-lg text-sm font-medium transition ${
                  isDarkHero
                    ? "text-slate-100 hover:bg-white/10"
                    : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                Sign in
              </Link>
              <Link
                href="/register"
                className="px-4 py-2 rounded-lg text-sm font-semibold bg-teal-500 hover:bg-teal-400 text-slate-950 shadow-sm shadow-teal-500/30 transition"
              >
                Get started
              </Link>
            </>
          ) : null}
        </nav>
      </div>
    </header>
  );
}