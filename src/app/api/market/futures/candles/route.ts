import type { NextRequest } from "next/server";
import { INTERVALS, type Interval } from "@/lib/market/types";
import { UnsupportedIntervalError, getFuturesCandles } from "@/lib/market/yahoo.server";

/** GET /api/market/futures/candles?symbol=NQ1!&interval=1m[&since=unixSeconds] */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const symbol = p.get("symbol") ?? "";
  const interval = p.get("interval") as Interval;
  const since = Number(p.get("since")) || undefined;

  if (!/^[A-Z0-9]{1,6}1!$/.test(symbol) || !INTERVALS.some((i) => i.value === interval)) {
    return Response.json({ error: "Bad symbol or interval" }, { status: 400 });
  }
  try {
    return Response.json(await getFuturesCandles(symbol, interval, since));
  } catch (e) {
    const unsupported = e instanceof UnsupportedIntervalError;
    return Response.json(
      { error: e instanceof Error ? e.message : String(e), unsupported },
      { status: unsupported ? 422 : 502 },
    );
  }
}
