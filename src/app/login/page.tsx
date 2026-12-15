"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "error" | "info"; text: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    const supabase = createClient();

    if (mode === "signin") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      setBusy(false);
      if (error) return setMessage({ kind: "error", text: error.message });
      router.push("/");
      router.refresh();
    } else {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      setBusy(false);
      if (error) return setMessage({ kind: "error", text: error.message });
      if (data.session) {
        router.push("/");
        router.refresh();
      } else {
        setMessage({ kind: "info", text: "Check your email to confirm your account." });
      }
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0b0e14] px-4 text-[#d1d4dc]">
      <div className="w-full max-w-sm rounded-lg border border-[#2a2e39] bg-[#0f131a] p-6">
        <Link href="/" className="mb-6 block text-xl font-bold text-white">
          Trading<span className="text-[#2962ff]">OS</span>
        </Link>

        {!isSupabaseConfigured ? (
          <p className="text-sm text-[#b2b5be]">
            Accounts are disabled until Supabase is connected. Add{" "}
            <code className="text-white">NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
            <code className="text-white">NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> to{" "}
            <code className="text-white">.env.local</code> and restart the dev server.
          </p>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-3">
            <h1 className="text-lg font-semibold text-white">
              {mode === "signin" ? "Sign in" : "Create account"}
            </h1>
            <input
              type="email"
              required
              autoComplete="email"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="rounded bg-[#1e222d] px-3 py-2 text-sm outline-none ring-[#2962ff] focus:ring-1"
            />
            <input
              type="password"
              required
              minLength={6}
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="rounded bg-[#1e222d] px-3 py-2 text-sm outline-none ring-[#2962ff] focus:ring-1"
            />
            {message && (
              <p className={`text-sm ${message.kind === "error" ? "text-[#ef5350]" : "text-[#26a69a]"}`}>
                {message.text}
              </p>
            )}
            <button
              disabled={busy}
              className="rounded bg-[#2962ff] py-2 text-sm font-medium text-white hover:bg-[#1e53e5] disabled:opacity-50"
            >
              {busy ? "…" : mode === "signin" ? "Sign in" : "Sign up"}
            </button>
            <button
              type="button"
              onClick={() => setMode(mode === "signin" ? "signup" : "signin")}
              className="text-sm text-[#787b86] hover:text-white"
            >
              {mode === "signin" ? "No account? Sign up" : "Have an account? Sign in"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
