-- Per-user app settings (theme, indicators, watchlist, drawings, layout) as
-- key/value JSON, so a signed-in user's setup follows them across devices.
create table public.user_settings (
  user_id    uuid not null references auth.users (id) on delete cascade,
  key        text not null check (key ~ '^[a-z0-9._-]{1,64}$'),
  value      jsonb not null check (pg_column_size(value) <= 1048576),
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

create trigger user_settings_updated_at before update on public.user_settings
  for each row execute function public.set_updated_at();

alter table public.user_settings enable row level security;

-- Only signed-in users, only their own rows.
revoke all on public.user_settings from anon;
revoke all on public.user_settings from authenticated;
grant select, insert, update, delete on public.user_settings to authenticated;

create policy "Owner reads settings" on public.user_settings
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Owner inserts settings" on public.user_settings
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Owner updates settings" on public.user_settings
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Owner deletes settings" on public.user_settings
  for delete to authenticated using ((select auth.uid()) = user_id);
