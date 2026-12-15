import { after } from "next/server";
import * as cg from "@/engine/cg";
import * as config from "@/engine/config";
import * as goods from "@/engine/goods-check";
import * as pay from "@/engine/pay-check";
import * as resolve from "@/engine/resolve";
import * as run from "@/engine/run";
import * as solana from "@/engine/solana";
import * as trader from "@/engine/trader-check";
import { ExpressRoutes } from "@/lib/express-routes";
import { json, publicError, rateLimit } from "@/lib/server";
import { mountFactcheckRoutes } from "../../../../../tessera/apps/agents/src/factcheck-routes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BODY_BYTES = 64_000;

// The fact check on Tessera's website: the same endpoints its agents server mounts, answered here by the
// same engine, on this deploy's Coingecko key (or the recorded data when there is none).
const routes = new ExpressRoutes();
mountFactcheckRoutes(routes as any, {
  engine: { ...cg, ...config, ...goods, ...pay, ...resolve, ...run, ...solana, ...trader },
  settings: () => config.loadConfig(),
  limit: (_req, _res, next) => next(),
});

async function answer(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const examples = url.pathname === "/api/factcheck/examples";
  const fixed = url.searchParams.get("part") === "payments"; // the payment examples alone: never made from live data
  // Reading the examples spends nothing of the visitor's allowance.
  const rl = examples ? rateLimit(req, "factcheck-examples", 60, 10 * 60_000) : rateLimit(req, "factcheck", 20, 10 * 60_000);
  if (!rl.ok) return json({ error: `too many checks from this address; try again in ${rl.retryAfterSec} s` }, 429, { "retry-after": String(rl.retryAfterSec) });
  let body: unknown;
  if (req.method === "POST") {
    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) return json({ error: "the body is too large (64 kB at most)" }, 413);
    try {
      body = JSON.parse(text);
    } catch {
      return json({ error: "the body must be JSON" }, 400);
    }
  }
  try {
    const res = await routes.handle(req, body);
    if (!res) return json({ error: "not found" }, 404);
    // A refresh of the examples goes on after the answer is sent; without this, Vercel would stop it half-made.
    if (examples) after(goods.goodsExamplesSettled);
    // One live example serves every visitor, so let the CDN keep it; each visitor need not wait for a fresh one.
    // At most 20 minutes old here and 35 more there: within the hour in which goods count as fresh
    // (RULES.goodsFreshHours), except while live data is failing.
    // The recording standing in for live data is not kept: the next visitor should get live data.
    if (examples && res.status === 200 && (fixed || !goods.goodsExamplesStandIn())) res.headers.set("cache-control", "public, max-age=0, s-maxage=300, stale-while-revalidate=1800");
    return res;
  } catch (e) {
    return json({ error: publicError(e) }, 500);
  }
}

export const GET = answer;
export const POST = answer;
