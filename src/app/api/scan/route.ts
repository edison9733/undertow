import { scanPools, type ScanResult } from "@/engine/scan";
import { json, publicError, rateLimit, tooMany } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// One shared scan per server instance, refreshed at most every 5 minutes, so page views do not
// multiply Coingecko calls.
let last: { at: number; result: ScanResult } | null = null;
let running: Promise<ScanResult> | null = null;
const FRESH_MS = 5 * 60_000;

export async function GET(req: Request) {
  const rl = rateLimit(req, "scan", 30, 10 * 60_000);
  if (!rl.ok) return tooMany(rl.retryAfterSec);
  try {
    if (!last || Date.now() - last.at > FRESH_MS) {
      running ??= scanPools({ limit: 8 }).finally(() => {
        running = null;
      });
      const result = await running;
      last = { at: Date.now(), result };
    }
    return json({ ...last.result, cachedForSec: Math.round((FRESH_MS - (Date.now() - last.at)) / 1000) });
  } catch (e) {
    return json({ error: publicError(e) }, 502);
  }
}
