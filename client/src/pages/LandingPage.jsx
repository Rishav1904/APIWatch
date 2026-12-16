import React from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  Bot,
  GitBranch,
  ShieldCheck,
  Sparkles,
  Waves,
  Zap,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";

export function LandingPage() {
  const { user } = useAuth();

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100">
      <header className="border-b border-slate-800/80 bg-[#090d16]/80 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-indigo-600 flex items-center justify-center">
              <Activity className="h-4 w-4 text-white" />
            </div>
            <span className="font-semibold text-base tracking-tight">APIWatch</span>
          </div>
          <div className="flex items-center gap-3">
            {user ? (
              <Link
                to="/app/dashboard"
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-sm font-medium text-white flex items-center gap-1.5"
              >
                Open Console <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="px-3.5 py-2 text-sm text-slate-300 hover:text-white font-medium"
                >
                  Sign In
                </Link>
                <Link
                  to="/register"
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-sm font-medium text-white"
                >
                  Get Started
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-16 lg:py-24">
        <div className="max-w-3xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-indigo-500/30 bg-indigo-500/10 text-indigo-300 text-xs font-medium mb-6">
            <Sparkles className="h-3.5 w-3.5" />
            Context-Aware SRE Observability & RAG Failure Diagnosis
          </div>
          <h1 className="text-4xl lg:text-5xl font-bold tracking-tight text-white leading-tight">
            Monitor APIs continuously. Diagnose failures with grounded evidence.
          </h1>
          <p className="mt-5 text-base lg:text-lg text-slate-400 leading-relaxed">
            APIWatch combines deterministic MySQL monitoring, Z-score & EWMA latency anomaly detection,
            dependency blast-radius correlation, and a citation-verified Gemini + ChromaDB RAG pipeline
            so engineering teams isolate root causes in seconds.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              to={user ? "/app/dashboard" : "/login"}
              className="px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-sm font-medium text-white inline-flex items-center gap-2"
            >
              Launch Demo Workspace <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/register"
              className="px-5 py-2.5 rounded-lg border border-slate-700 hover:border-slate-600 text-sm font-medium text-slate-200"
            >
              Create Account
            </Link>
          </div>
        </div>

        <div className="mt-16 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[
            {
              icon: Zap,
              title: "Atomic Incident Deduplication",
              desc: "SHA-256 failure fingerprinting and MySQL generated unique keys collapse storms of identical errors into one tracked incident with flapping detection.",
            },
            {
              icon: Waves,
              title: "Z-Score & EWMA Anomalies",
              desc: "Detects gradual HTTP 200 performance drift and sudden latency spikes against clean, contamination-protected endpoint baselines.",
            },
            {
              icon: GitBranch,
              title: "Dependency Correlation & Map",
              desc: "Cycle-safe BFS traversal correlates downstream outages to shared upstream bottlenecks and computes live blast radius.",
            },
            {
              icon: Bot,
              title: "Citation-Verified AI Diagnosis",
              desc: "Every Gemini hypothesis cites verifiable evidence IDs ([M1], [D1], [I1], [A1], [S1]) backed by a server-side registry.",
            },
            {
              icon: Sparkles,
              title: "Self-Updating Knowledge Base",
              desc: "Transactional outbox automatically indexes verified incident resolutions and PDF/Markdown runbooks into ChromaDB.",
            },
            {
              icon: ShieldCheck,
              title: "Enterprise SSRF & RBAC Security",
              desc: "Private IP/DNS rebinding protection, AES-256-GCM encrypted endpoint secrets, refresh token rotation, and strict workspace isolation.",
            },
          ].map((f) => {
            const Icon = f.icon;
            return (
              <div
                key={f.title}
                className="rounded-xl border border-slate-800 bg-[#0d121f] p-5 hover:border-slate-700 transition-colors"
              >
                <div className="h-9 w-9 rounded-lg bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 flex items-center justify-center mb-3.5">
                  <Icon className="h-4 w-4" />
                </div>
                <h3 className="font-semibold text-sm text-white">{f.title}</h3>
                <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">{f.desc}</p>
              </div>
            );
          })}
        </div>
      </main>
    </div>
  );
}
