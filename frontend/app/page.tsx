"use client";

import Link from "next/link";
import PageBackdrop from "./components/PageBackdrop";

const ROLES = [
  {
    title: "Patients",
    desc: "Compare health plans side by side, apply with your medical history, see when your cover becomes active, and file or resubmit claims without paperwork.",
    tag: "Cover & Claims",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-6 w-6">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 21s-7-4.35-7-10a4 4 0 0 1 7-2.65A4 4 0 0 1 19 11c0 5.65-7 10-7 10Z" />
      </svg>
    ),
  },
  {
    title: "Hospitals",
    desc: "Keep ICU and general bed availability up to date, list fixed-rate treatment packages, and respond to cashless pre-authorization requests.",
    tag: "Care Teams",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-6 w-6">
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-4h6v4M12 9v4M10 11h4" />
      </svg>
    ),
  },
  {
    title: "Insurance Providers",
    desc: "Review new applications, assign waiting periods, automatically refund declined applications, and approve or settle hospital claims.",
    tag: "Insurers",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-6 w-6">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 3 4 7v5c0 5 3.5 8.5 8 10 4.5-1.5 8-5 8-10V7l-8-4Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="m9 12 2 2 4-4" />
      </svg>
    ),
  },
];

const HIGHLIGHTS = [
  "Clear waiting period dates",
  "Full refund if an application isn't approved",
  "Paperless claim tracking & resubmission",
  "Cashless treatment at network hospitals",
];

export default function HomePage() {
  return (
    <PageBackdrop variant="landing" className="text-white">
      <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-16 sm:pt-24 pb-16">
        <div className="max-w-3xl animate-fade-up">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 border border-white/15 backdrop-blur-md text-xs font-semibold tracking-wide text-teal-200 mb-6">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            Health Insurance &amp; Cashless Care
          </div>

          <h1 className="text-4xl sm:text-6xl font-extrabold tracking-tight leading-[1.08] text-white">
            Health insurance &amp; hospital care,{" "}
            <span className="bg-gradient-to-r from-teal-300 via-emerald-300 to-sky-300 bg-clip-text text-transparent">
              made simple.
            </span>
          </h1>

          <p className="mt-6 text-base sm:text-lg text-slate-200/90 leading-relaxed max-w-2xl">
            Compare health plans, apply in minutes, and manage cashless hospital
            visits and claims in one place — built for patients, hospitals, and
            insurers.
          </p>

          <div className="mt-9 flex flex-wrap items-center gap-3.5">
            <Link
              href="/register"
              className="px-6 py-3.5 rounded-xl bg-teal-400 hover:bg-teal-300 text-slate-950 font-bold text-sm shadow-lg shadow-teal-500/25 transition hover:-translate-y-0.5"
            >
              Get started →
            </Link>
            <Link
              href="/login"
              className="px-6 py-3.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 backdrop-blur-md text-white font-semibold text-sm transition"
            >
              Sign in
            </Link>
          </div>

          <div className="mt-10 flex flex-wrap gap-x-6 gap-y-2.5 text-sm text-slate-200/90">
            {HIGHLIGHTS.map((item) => (
              <span key={item} className="inline-flex items-center gap-2">
                <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4 text-teal-300 shrink-0">
                  <path
                    fillRule="evenodd"
                    d="M16.704 5.29a1 1 0 0 1 .006 1.414l-7.5 7.5a1 1 0 0 1-1.414 0l-3.5-3.5a1 1 0 1 1 1.414-1.414l2.793 2.793 6.793-6.793a1 1 0 0 1 1.408 0Z"
                    clipRule="evenodd"
                  />
                </svg>
                {item}
              </span>
            ))}
          </div>
        </div>

        {/* Role cards */}
        <div className="mt-16 grid gap-5 md:grid-cols-3">
          {ROLES.map((role, idx) => (
            <div
              key={role.title}
              style={{ animationDelay: `${idx * 80}ms` }}
              className="glass-dark rounded-2xl p-6 animate-fade-up transition duration-300 hover:-translate-y-1 hover:border-teal-300/40"
            >
              <div className="flex items-center justify-between mb-5">
                <span className="h-11 w-11 rounded-xl bg-teal-400/15 border border-teal-300/25 text-teal-300 flex items-center justify-center">
                  {role.icon}
                </span>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-teal-200/80">
                  {role.tag}
                </span>
              </div>
              <h2 className="text-lg font-bold text-white">{role.title}</h2>
              <p className="mt-2 text-sm text-slate-300 leading-relaxed">
                {role.desc}
              </p>
            </div>
          ))}
        </div>
      </section>
    </PageBackdrop>
  );
}