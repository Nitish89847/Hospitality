"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { loginRequest } from "@/lib/api";
import PageBackdrop from "../components/PageBackdrop";

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const token = sessionStorage.getItem("access_token");
    const role = sessionStorage.getItem("role");
    if (token && role) router.replace("/dashboard");
  }, [router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const data = await loginRequest(username.trim(), password);
      sessionStorage.setItem("access_token", data.access);
      sessionStorage.setItem("refresh_token", data.refresh);
      sessionStorage.setItem("role", data.role);
      router.push("/dashboard");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Invalid username or password."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <PageBackdrop variant="login">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-20 grid lg:grid-cols-2 gap-10 items-center min-h-[calc(100vh-4rem)]">
        {/* Left brand panel */}
        <div className="hidden lg:block text-white pr-6 animate-fade-up">
          <span className="inline-block px-3 py-1 rounded-full bg-white/10 border border-white/15 text-xs font-semibold text-teal-200 mb-5">
            Hospitality Portal
          </span>
          <h1 className="text-4xl font-extrabold tracking-tight leading-tight">
            Manage policies, hospital visits, and claims in one place.
          </h1>
          <p className="mt-4 text-slate-200/85 leading-relaxed">
            Sign in with your Patient, Hospital, or Insurance Provider account
            to continue right where you left off.
          </p>

          <div className="mt-8 space-y-3 text-sm text-slate-200">
            {[
              "Clear coverage dates and waiting period updates",
              "Automatic refunds if an application isn't approved",
              "Step-by-step cashless request and claim tracking",
            ].map((point) => (
              <div key={point} className="flex items-center gap-3">
                <span className="h-6 w-6 rounded-full bg-teal-400/20 text-teal-300 flex items-center justify-center shrink-0">
                  ✓
                </span>
                <span>{point}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Right glass form card */}
        <div className="w-full max-w-md mx-auto lg:ml-auto glass-light rounded-3xl p-7 sm:p-9 animate-fade-up">
          <div className="mb-7">
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">
              Welcome back
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Enter your credentials to access your dashboard.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label
                htmlFor="username"
                className="block text-sm font-semibold text-slate-700 mb-1.5"
              >
                Username
              </label>
              <input
                id="username"
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter your username"
                className="w-full rounded-xl border border-slate-300/90 bg-white px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none focus:ring-4 focus:ring-teal-500/15 transition"
              />
            </div>

            <div>
              <label
                htmlFor="password"
                className="block text-sm font-semibold text-slate-700 mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPwd ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-xl border border-slate-300/90 bg-white pl-4 pr-16 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none focus:ring-4 focus:ring-teal-500/15 transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-500 hover:text-teal-700"
                >
                  {showPwd ? "Hide" : "Show"}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white font-semibold py-3 text-sm shadow-md shadow-teal-600/25 transition hover:-translate-y-0.5 disabled:opacity-60 disabled:translate-y-0"
            >
              {loading ? "Signing in..." : "Sign in"}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-slate-600">
            New to Hospitality?{" "}
            <Link
              href="/register"
              className="font-semibold text-teal-700 hover:text-teal-800 hover:underline"
            >
              Create an account
            </Link>
          </p>
        </div>
      </div>
    </PageBackdrop>
  );
}