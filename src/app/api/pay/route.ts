import { CgError, Coingecko } from "@/engine/cg";
import { DEVNET_TOKENS, KNOWN_TOKENS, loadConfig } from "@/engine/config";
import { checkPayment, knownToken, networkOf, parseAmount, parseX402, type PaymentCheckInput, type PayRole } from "@/engine/pay-check";
import { TOKEN_PARAMS } from "@/engine/resolve";
import { Run } from "@/engine/run";
import { isAddress } from "@/engine/solana";
import { json, publicError, rateLimit, tooMany } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Stop the check a little before the platform's own limit, so the caller gets a clear answer.
const CHECK_TIMEOUT_MS = 55_000;
const MAX_BODY_BYTES = 256_000;
const KNOWN_LIST = KNOWN_TOKENS.map((k) => k.symbol).join(", ");

type Fail = { error: string; status: number };
const fail = (error: string, status = 400): Fail => ({ error, status });
const isFail = (v: unknown): v is Fail => typeof v === "object" && v !== null && "error" in v && "status" in v;

// POST /api/pay
//   {x402: <402 body, one requirement, or a JSON string of either>, maxUsd?, role?, index?}
//   {asset: <mint or USDC/USDT/PYUSD/SOL>, amount: <atomic digits> | amountWhole, payTo?, maxUsd?, role?, network?}
// Checks one payment before the money moves. Undertow never holds keys, signs or pays.
export async function POST(req: Request) {
  const rl = rateLimit(req, "pay", 20, 10 * 60_000);
  if (!rl.ok) return tooMany(rl.retryAfterSec);
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return json({ error: "The body is too large." }, 413);
  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Body must be JSON." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Body must be a JSON object." }, 400);

  const role = roleOf(body.role);
  if (isFail(role)) return json({ error: role.error }, role.status);
  const maxUsd = maxUsdOf(body.maxUsd);
  if (isFail(maxUsd)) return json({ error: maxUsd.error }, maxUsd.status);

  // A pasted 402: check the Solana option at `index`, and say how many there were.
  if (body.x402 !== undefined && body.x402 !== null) {
    const parsed = parseX402(body.x402);
    const notes = parsed.notes ?? [];
    if (parsed.error || !parsed.inputs.length) return json({ error: parsed.error ?? "This 402 offers no Solana payment.", notes }, 400);
    const options = parsed.inputs.length;
    const index = body.index === undefined || body.index === null ? 0 : Number(body.index);
    if (!Number.isInteger(index) || index < 0 || index >= options)
      return json({ error: options === 1 ? "index must be 0: this 402 has one Solana payment option." : `index must be 0 to ${options - 1}: this 402 has ${options} Solana payment options.` }, 400);
    const picked = parsed.inputs[index] as PaymentCheckInput;
    return check({ ...picked, maxUsd, role }, { options, index, x402Notes: notes });
  }

  // Filled in by hand
  const network = body.network === undefined || body.network === null || body.network === "" ? null : String(body.network).trim().slice(0, 100);
  const asset = assetOf(body.asset, network);
  if (isFail(asset)) return json({ error: asset.error }, asset.status);

  const payToRaw = body.payTo === undefined || body.payTo === null ? "" : String(body.payTo).trim();
  if (payToRaw && !isAddress(payToRaw)) return json({ error: "payTo must be a Solana address." }, 400);

  const hasAtomic = body.amount !== undefined && body.amount !== null && body.amount !== "";
  const hasWhole = body.amountWhole !== undefined && body.amountWhole !== null && body.amountWhole !== "";
  if (hasAtomic && hasWhole) return json({ error: "Send amount (atomic units) or amountWhole, not both." }, 400);
  if (!hasAtomic && !hasWhole) return json({ error: "Send amount (atomic units, digits only) or amountWhole (whole units)." }, 400);

  let amount: string;
  if (hasAtomic) {
    const a = atomicOf(body.amount);
    if (isFail(a)) return json({ error: a.error }, a.status);
    amount = a;
  } else {
    const whole = body.amountWhole;
    if (typeof whole !== "string" && typeof whole !== "number") return json({ error: "amountWhole must be a number." }, 400);
    const decimals = await decimalsOf(asset);
    if (isFail(decimals)) return json({ error: decimals.error }, decimals.status);
    try {
      amount = parseAmount(whole, decimals);
    } catch (e) {
      return json({ error: publicError(e) }, 400);
    }
    if (/^0+$/.test(amount)) return json({ error: "The amount must be more than 0." }, 400);
  }

  return check({ asset, amount, payTo: payToRaw || null, maxUsd, role, network });
}

async function check(inp: PaymentCheckInput, extra: Record<string, unknown> = {}) {
  try {
    const res = await checkPayment({ ...inp, signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
    return json({ ...res, ...extra });
  } catch (e) {
    if ((e as { name?: string } | null)?.name === "TimeoutError")
      return json({ error: `The check took longer than ${CHECK_TIMEOUT_MS / 1000} s and was stopped. Try again in a minute.` }, 504);
    return json({ error: publicError(e) }, 502);
  }
}

function roleOf(v: unknown): PayRole | Fail {
  if (v === undefined || v === null || v === "") return "payer";
  if (v === "payer" || v === "payee") return v;
  return fail('role must be "payer" or "payee".');
}

function maxUsdOf(v: unknown): number | null | Fail {
  if (v === undefined || v === null || v === "") return null;
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.trim()) : NaN;
  if (!Number.isFinite(n) || n < 0 || n > 1e12) return fail("maxUsd must be a number of USD, 0 or more.");
  return n;
}

function atomicOf(v: unknown): string | Fail {
  const s = typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? String(v) : typeof v === "string" ? v.trim() : "";
  if (!/^\d+$/.test(s)) return fail("amount must be a whole number of atomic units (digits only). For whole units, send amountWhole.");
  if (s.length > 30) return fail("amount has more than 30 digits.");
  if (/^0+$/.test(s)) return fail("The amount must be more than 0.");
  return s;
}

/** A mint, or a known symbol. On devnet a symbol means the devnet mint that stands for it (Circle's devnet USDC). */
function assetOf(v: unknown, network: string | null): string | Fail {
  const q = typeof v === "string" ? v.trim().slice(0, 64) : "";
  if (!q) return fail(`asset is required: a Solana mint address, or one of ${KNOWN_LIST}.`);
  if (isAddress(q)) return q;
  const k = knownToken(q);
  if (!k) return fail(`asset must be a Solana mint address, or one of ${KNOWN_LIST}.`);
  if (networkOf(network) === "devnet") {
    const dev = Object.entries(DEVNET_TOKENS).find(([, d]) => d.mainnetMint === k.mint);
    if (dev) return dev[0];
    return fail(`${k.symbol} has no devnet mint Undertow knows. Send the devnet mint address.`);
  }
  return k.mint;
}

/**
 * Decimals for reading a whole-unit amount. Known tokens carry theirs; anything else asks Coingecko
 * for the same token path checkPayment reads first, so a live run serves that call from the cache.
 */
async function decimalsOf(mint: string): Promise<number | Fail> {
  const dev = DEVNET_TOKENS[mint];
  const known = KNOWN_TOKENS.find((k) => k.mint === (dev?.mainnetMint ?? mint));
  if (known) return known.decimals;
  if (dev) return fail("This devnet token's decimals are unknown. Send amount in atomic units.");
  const cfg = loadConfig();
  try {
    const t = await new Coingecko(cfg, new Run()).get(`/onchain/networks/solana/tokens/${mint}`, TOKEN_PARAMS);
    const d = Number(t.data?.data?.attributes?.decimals);
    if (Number.isInteger(d) && d >= 0 && d <= 30) return d;
    return fail("Coingecko has no decimals for this token, so a whole-unit amount can't be read. Send amount in atomic units.");
  } catch (e) {
    if (e instanceof CgError && (e.status === 404 || e.status === 400)) {
      return cfg.mode === "replay"
        ? fail("This token is not in the recorded data, and this server has no Coingecko key, so its decimals are unknown. Send amount in atomic units, or try one of the examples.")
        : fail("Coingecko does not know this token on Solana, so its decimals, and the amount in whole units, are unknown. Send amount in atomic units, or paste the 402.");
    }
    return fail(publicError(e), 502);
  }
}
