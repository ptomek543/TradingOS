import type { NextRequest } from "next/server";
import { isInterval } from "@/lib/market/types";
import { UnsupportedIntervalError, getFuturesRange } from "@/lib/market/yahoo.server";

/** GET /api/market/futures/candles?symbol=NQ1!&interval=5m&from=unixSeconds&to=unixSeconds */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const symbol = p.get("symbol") ?? "";
  const interval = p.get("interval") ?? "";
  const from = Number(p.get("from"));
  const to = Number(p.get("to"));

  if (!/^[A-Z0-9]{1,6}1!$/.test(symbol) || !isInterval(interval) || !(from > 0) || !(to > from)) {
    return Response.json({ error: "Bad symbol, interval or date range" }, { status: 400 });
  }
  try {
    return Response.json(await getFuturesRange(symbol, interval, from, to));
  } catch (e) {
    const unsupported = e instanceof UnsupportedIntervalError;
    return Response.json(
      { error: e instanceof Error ? e.message : String(e), unsupported },
      { status: unsupported ? 422 : 502 },
    );
  }
}
