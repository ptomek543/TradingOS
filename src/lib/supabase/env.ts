// NEXT_PUBLIC_* vars must be referenced literally so Next.js can inline them.
// The Vercel <-> Supabase integration sets NEXT_PUBLIC_SUPABASE_ANON_KEY; newer
// Supabase projects issue a "publishable" key instead. Either works.
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
  "";

/** False until the env vars are set: the app still runs, just without accounts. */
export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY);
