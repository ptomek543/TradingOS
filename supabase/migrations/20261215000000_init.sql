-- TradingOS initial schema: profiles, watchlists, saved chart layouts, price alerts.
-- Every table is private to its owner via Row Level Security.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  username     text unique check (char_length(username) between 3 and 32),
  display_name text,
  avatar_url   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;

create policy "Profiles are viewable by their owner" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy "Users can update their own profile" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- ---------------------------------------------------------------------------
-- Watchlists
-- ---------------------------------------------------------------------------
create table public.watchlists (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  name       text not null default 'Watchlist',
  position   int  not null default 0,
  created_at timestamptz not null default now()
);
create index watchlists_user_id_idx on public.watchlists (user_id);

create table public.watchlist_items (
  id           uuid primary key default gen_random_uuid(),
  watchlist_id uuid not null references public.watchlists (id) on delete cascade,
  symbol       text not null,
  position     int  not null default 0,
  created_at   timestamptz not null default now(),
  unique (watchlist_id, symbol)
);
create index watchlist_items_watchlist_id_idx on public.watchlist_items (watchlist_id);

alter table public.watchlists enable row level security;
alter table public.watchlist_items enable row level security;

create policy "Owner manages watchlists" on public.watchlists
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Owner manages watchlist items" on public.watchlist_items
  for all to authenticated
  using (exists (
    select 1 from public.watchlists w
    where w.id = watchlist_id and w.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.watchlists w
    where w.id = watchlist_id and w.user_id = (select auth.uid())
  ));

-- ---------------------------------------------------------------------------
-- Saved chart layouts (symbol, timeframe, indicators, drawings as JSON)
-- ---------------------------------------------------------------------------
create table public.chart_layouts (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  name       text not null default 'Untitled',
  symbol     text not null,
  interval   text not null,
  state      jsonb not null default '{}'::jsonb,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index chart_layouts_user_id_idx on public.chart_layouts (user_id);

create trigger chart_layouts_updated_at before update on public.chart_layouts
  for each row execute function public.set_updated_at();

alter table public.chart_layouts enable row level security;

create policy "Owner manages chart layouts" on public.chart_layouts
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- Price alerts
-- ---------------------------------------------------------------------------
create table public.alerts (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  symbol       text not null,
  condition    text not null check (condition in
                 ('crossing', 'crossing_up', 'crossing_down', 'greater_than', 'less_than')),
  price        numeric not null,
  message      text,
  active       boolean not null default true,
  triggered_at timestamptz,
  created_at   timestamptz not null default now()
);
create index alerts_user_id_idx on public.alerts (user_id);
create index alerts_active_symbol_idx on public.alerts (symbol) where active;

alter table public.alerts enable row level security;

create policy "Owner manages alerts" on public.alerts
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- On sign-up: create the profile and a starter watchlist
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  wl_id uuid;
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data ->> 'avatar_url'
  );

  insert into public.watchlists (user_id, name)
  values (new.id, 'Crypto')
  returning id into wl_id;

  insert into public.watchlist_items (watchlist_id, symbol, position)
  select wl_id, s.symbol, s.pos
  from unnest(array['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT'])
       with ordinality as s(symbol, pos);

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
