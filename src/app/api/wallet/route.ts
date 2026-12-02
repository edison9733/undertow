import { checkWallet } from "@/engine/portfolio";
import { isAddress } from "@/engine/solana";
import { json, publicError, rateLimit, tooMany } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/wallet?address=<solana address>: holdings from Coingecko, long-tail ones checked.
export async function GET(req: Request) {
  const rl = rateLimit(req, "wallet", 6, 10 * 60_000);
  if (!rl.ok) return tooMany(rl.retryAfterSec);
  const address = (new URL(req.url).searchParams.get("address") ?? "").trim();
  if (!isAddress(address)) return json({ error: "That is not a Solana address." }, 400);
  try {
    return json(await checkWallet(address, { maxChecks: 6 }));
  } catch (e) {
    return json({ error: publicError(e) }, 502);
  }
}
