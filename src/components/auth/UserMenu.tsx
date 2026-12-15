"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export function UserMenu() {
  const [user, setUser] = useState<User | null>(null);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => setUser(data.user));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  if (!isSupabaseConfigured) {
    return (
      <span
        className="rounded bg-[#1e222d] px-2 py-1 text-xs text-[#787b86]"
        title="Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"
      >
        Supabase not connected
      </span>
    );
  }

  if (!user) {
    return (
      <Link
        href="/login"
        className="rounded bg-[#2962ff] px-3 py-1 text-sm font-medium text-white hover:bg-[#1e53e5]"
      >
        Sign in
      </Link>
    );
  }

  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="text-[#b2b5be]">{user.email}</span>
      <button
        onClick={() => createClient().auth.signOut()}
        className="rounded px-2 py-1 text-[#787b86] hover:bg-[#1e222d] hover:text-white"
      >
        Sign out
      </button>
    </div>
  );
}
