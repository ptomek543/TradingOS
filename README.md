# TradingOS

A browser-based charting and market-analysis workspace. Next.js 16 (App Router) +
Supabase (auth + Postgres) + [Lightweight Charts](https://github.com/tradingview/lightweight-charts),
deployed on Vercel.

## What's here so far

- Candlestick + volume chart with live streaming (crypto via Binance public market data, no API key)
- Symbol input, timeframes (1m → 1W), watchlist with 24h change, drawing-toolbar placeholders
- Email/password sign-in via Supabase (the app runs fine without Supabase; accounts just stay off)
- Database schema: profiles, watchlists, saved chart layouts, price alerts — all behind Row Level Security

```
src/
  app/                  routes (workspace at /, /login, /auth/callback)
  components/chart/     PriceChart (lightweight-charts wrapper)
  components/workspace/ Workspace layout, Watchlist
  components/auth/      UserMenu
  lib/market/           MarketDataProvider interface + Binance provider
  lib/supabase/         browser/server clients, session proxy, DB types
  proxy.ts              refreshes the Supabase session on each request
supabase/migrations/    SQL schema
```

## Run locally

```powershell
npm install
npm run dev
```

Open http://localhost:3000.

## Connect Supabase

1. Create a project at https://supabase.com/dashboard.
2. Copy `.env.example` to `.env.local` and fill in `NEXT_PUBLIC_SUPABASE_URL` and
   `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (Project Settings → API Keys).
3. Create the tables: open **SQL Editor**, paste each file in `supabase/migrations/` in order and run it.
   Or with the CLI:
   ```powershell
   npx supabase login
   npx supabase link --project-ref YOUR-PROJECT-REF
   npx supabase db push
   ```
4. **Authentication → URL Configuration**: set *Site URL* to your production URL and add
   `http://localhost:3000/**` and `https://*.vercel.app/**` to *Redirect URLs*.
5. Restart `npm run dev`. The "Sign in" button appears in the top bar.

After schema changes, regenerate types:
`npx supabase gen types typescript --project-id rlzuvnrhhkffoilsuyae > src/lib/supabase/database.types.ts`

## Deploy to Vercel

1. Push this repo to GitHub.
2. https://vercel.com/new → import the repo. Framework is auto-detected as Next.js; no config needed.
3. Add the same two `NEXT_PUBLIC_SUPABASE_*` env vars (or install the Supabase integration from the
   Vercel Marketplace, which sets them automatically).
4. Deploy, then put the production URL into Supabase's Site URL (step 4 above).

## Next up

Indicators (MA/EMA/RSI/MACD…), drawing tools, saving layouts and watchlists to Supabase,
multi-chart layouts, price alerts (Supabase Edge Function / cron), more data providers
(stocks, forex), replay mode, screener.

## Licensing note

Lightweight Charts is Apache-2.0 and requires attribution — keep the default logo link on the
chart (or credit it elsewhere on the site).
