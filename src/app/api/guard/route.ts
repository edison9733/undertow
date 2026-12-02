import { guardSwap } from "@/engine/guard";
import { isAddress } from "@/engine/solana";
import { json, publicError, rateLimit, tooMany } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST /api/guard {inputMint, outputMint, amount, slippageBps?}
// Checks a swap before anyone signs it. Undertow never builds, signs or sends a transaction.
export async function POST(req: Request) {
  const rl = rateLimit(req, "guard", 20, 10 * 60_000);
  if (!rl.ok) return tooMany(rl.retryAfterSec);
  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Body must be JSON." }, 400);
  }
  const inputMint = String(body?.inputMint ?? "").trim();
  const outputMint = String(body?.outputMint ?? "").trim();
  const amount = Number(body?.amount);
  const slippageBps = body?.slippageBps === undefined ? 100 : Number(body.slippageBps);
  if (!isAddress(inputMint) || !isAddress(outputMint)) return json({ error: "inputMint and outputMint must be Solana addresses." }, 400);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e12) return json({ error: "amount must be a positive number." }, 400);
  if (!Number.isFinite(slippageBps) || slippageBps < 1 || slippageBps > 5000) return json({ error: "slippageBps must be 1 to 5000." }, 400);
  try {
    const res = await guardSwap({ inputMint, outputMint, amount, slippageBps });
    return json(res);
  } catch (e) {
    return json({ error: publicError(e) }, 502);
  }
}
