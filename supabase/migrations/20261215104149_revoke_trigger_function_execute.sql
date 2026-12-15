-- Trigger functions must not be callable through the Data API (/rest/v1/rpc/...).
-- Triggers fire regardless of EXECUTE grants, so revoking them changes nothing
-- for the triggers themselves. Fixes Supabase security advisor lints 0028/0029.

-- Sign-up trigger (creates the profile + starter watchlist).
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Supabase's "auto-enable RLS" event trigger function, created by the platform.
-- Guarded so this migration also runs where that feature isn't installed.
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end;
$$;
