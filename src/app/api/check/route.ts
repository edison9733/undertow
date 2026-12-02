import { analyzeToken, NotFound } from "@/engine/analyze";
import { ndjson, publicError, rateLimit, tooMany } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/check?q=<mint | pool | ticker>&depth=full|quick
// Streams progress as NDJSON: {"type":"step",...} lines, then {"type":"report","report":{...}}.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 64);
  const depth = url.searchParams.get("depth") === "quick" ? "quick" : "full";
  if (!q) return new Response(JSON.stringify({ error: "Missing q" }), { status: 400, headers: { "content-type": "application/json" } });
  const rl = rateLimit(req, "check", 12, 10 * 60_000);
  if (!rl.ok) return tooMany(rl.retryAfterSec);

  return ndjson(async (send) => {
    try {
      const report = await analyzeToken(q, { depth, onEvent: (e) => send(e) });
      send({ type: "report", report });
    } catch (e) {
      if (e instanceof NotFound) send({ type: "error", message: e.message, candidates: e.candidates });
      else send({ type: "error", message: publicError(e) });
    }
  });
}
