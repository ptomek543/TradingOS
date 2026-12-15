import type { NextRequest } from "next/server";
import { getFuturesQuote } from "@/lib/market/yahoo.server";

/** GET /api/market/futures/quotes?symbols=NQ1!,ES1! */
export async function GET(request: NextRequest) {
  const symbols = (request.nextUrl.searchParams.get("symbols") ?? "")
    .split(",")
    .filter((s) => /^[A-Z0-9]{1,6}1!$/.test(s))
    .slice(0, 50);
  const results = await Promise.allSettled(symbols.map(getFuturesQuote));
  return Response.json(results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : [])));
}
