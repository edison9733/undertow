// The payment check: before an AI agent pays over x402 (or accepts a token as payment), Undertow
// answers three questions from the Coingecko API, checked against Solana and Jupiter: is this asset
// what it says, what is the payment really worth, and who is on the other side. It answers
// pay / escrow / block, with the written rule and the call ids behind every reason.
// It never holds keys, signs or pays.

import { promises as fs } from "node:fs";
import path from "node:path";
import { CgError, Coingecko, fixtureName } from "./cg";
import { DEVNET_TOKENS, KNOWN_TOKENS, loadConfig, RULES, USDC_MINT, type EngineConfig, type KnownToken } from "./config";
import { analyzeToken } from "./analyze";
import { TOKEN_PARAMS } from "./resolve";
import { ago, count, pct, price, renderSlots, short, solscanTx, usd } from "./format";
import { Run } from "./run";
import { isAddress, SolanaRpc, traceWallet } from "./solana";
import type { CallRecord, Report, RunEvent, VerdictLevel, WalletTrace } from "./types";

export type PayRole = "payer" | "payee"; // payer: "should I pay this?" (default); payee: "should I accept this as payment?"

export interface PaymentCheckInput {
  asset: string; // SPL mint the payment is in
  amount: string; // ATOMIC units as a decimal digit string (what x402 sends). Use parseAmount() for whole units.
  payTo?: string | null; // recipient wallet (payer role: who you pay; payee role: your own wallet, usually omitted)
  maxUsd?: number | null; // the agent's own limit for this one payment, in USD
  role?: PayRole;
  network?: string | null; // as in the 402: "solana", "solana-devnet", or CAIP-2 "solana:<genesis>"
  resource?: string | null; // the 402's resource URL or description, shown only
  config?: EngineConfig;
  onEvent?: (e: RunEvent) => void;
  signal?: AbortSignal;
}

export type PayLevel = "block" | "warn" | "ok";
export interface PayReason {
  rule: string; // "PAY-1" ... "PAY-12"
  level: PayLevel;
  text: string;
  callIds: string[];
}

export interface PaymentCheck {
  decision: "pay" | "escrow" | "block";
  advice: string;
  role: PayRole;
  network: "mainnet" | "devnet" | "unknown";
  reasons: PayReason[];
  asset: {
    mint: string;
    symbol: string | null;
    name: string | null;
    decimals: number | null;
    known: { symbol: string; stable: boolean } | null;
    lookalikeOf: string | null; // the known symbol it copies, e.g. "USDC"
    priceUsd: number | null;
    dexPriceUsd: number | null;
    marketPriceUsd: number | null;
    priceGap: number | null;
    pegDeviation: number | null;
    liquidityUsd: number | null;
    volume24hUsd: number | null;
    mintAuthority: string | null;
    freezeAuthority: string | null;
    honeypot: boolean | null;
    gtScore: number | null;
  };
  amount: { atomic: string; whole: number | null; paperUsd: number | null; exitUsd: number | null; haircut: number | null; maxUsd: number | null };
  volume: { verdict: VerdictLevel; verdictLabel: string; realShare: number | null; trades: number; topFindings: string[]; reportUrl: string } | null;
  recipient: {
    address: string;
    checked: boolean;
    note: string | null;
    firstSeenAt: string | null;
    signaturesSeen: number | null;
    moreThanLimit: boolean;
    funder: string | null;
    recentTx: Array<{ signature: string; at: string | null; url: string }>;
    holdingsUsd: number | null;
    topHoldings: Array<{ symbol: string; valueUsd: number }>;
    realizedPnlUsd: number | null;
    unrealizedPnlUsd: number | null;
    inTape: string[]; // labels if it trades this token
  } | null;
  resource: string | null;
  calls: CallRecord[];
  dataMode: "live" | "replay";
  recordedAt: string | null;
  checkedAt: string;
  moves: false;
  note: string;
  attribution: string;
}

export const PAY_NOTE = "Undertow only checks. It never holds keys, signs or pays.";
export const PAY_ATTRIBUTION = "On-chain data powered by Coingecko API (https://www.coingecko.com/en/api/)";
export const DEVNET_RECIPIENT_NOTE =
  "Coingecko indexes mainnet only; on devnet the escrow (Tessera) and the merchant's on-chain record are the counterparty check.";

export const ADVICE = {
  payer: {
    pay: "Pay.",
    escrow: "Pay only through escrow, so the money waits until the work is delivered (Tessera does this on Solana).",
    block: "Do not pay.",
  },
  payee: {
    pay: "Accept it.",
    escrow: "Accept only with a margin, or ask for USDC.",
    block: "Do not accept it.",
  },
} as const;

// ---------- the examples the page, the CLI help and the recorder share ----------

/**
 * Who gets paid in example 1: a public wallet with a long trading record (Undertow's recorded check
 * of TRUMP labels it a proven trader), so "the other side" has a history to show.
 */
export const EXAMPLE_RECIPIENT: string | null = "5g1mPDQMYUc7ic4DwaSGHkvgdykbFZsjiswR8eKfdn8E";
/** A token on Solana that calls itself "USDC | USD Coin" but is not Circle's mint (found with Coingecko's pool search, 2 Dec 2026). */
export const LOOKALIKE_USDC_MINT = "5vJmAfBjsS6wEHcgQGNm69P3fbyPmUU1dVfE5j1rraVZ";
/** OFFICIAL TRUMP: a long-tail token already in the recorded data. */
export const LONG_TAIL_MINT = "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN";

export interface PayExample {
  id: "usdc" | "over-limit" | "lookalike" | "long-tail";
  label: string;
  role: PayRole;
  symbol: string; // as the form shows it
  amountWhole: string; // the same amount in whole units, for forms that ask for it
  input: Omit<PaymentCheckInput, "role" | "config" | "onEvent" | "signal">;
}

export const PAY_EXAMPLES: readonly PayExample[] = [
  {
    id: "usdc",
    label: "Pay 0.40 USDC to a wallet, limit 1 USD",
    role: "payer",
    symbol: "USDC",
    amountWhole: "0.4",
    input: { asset: USDC_MINT, amount: "400000", payTo: EXAMPLE_RECIPIENT, maxUsd: 1, network: "solana" },
  },
  {
    // The same request as "usdc" with a limit below it, so it replays from the same recorded responses.
    id: "over-limit",
    label: "Pay 0.40 USDC to a wallet, limit 0.25 USD",
    role: "payer",
    symbol: "USDC",
    amountWhole: "0.4",
    input: { asset: USDC_MINT, amount: "400000", payTo: EXAMPLE_RECIPIENT, maxUsd: 0.25, network: "solana" },
  },
  {
    id: "lookalike",
    label: "Get paid 100 in a token that calls itself USDC",
    role: "payee",
    symbol: "USDC",
    amountWhole: "100",
    input: { asset: LOOKALIKE_USDC_MINT, amount: "100000000", network: "solana" },
  },
  {
    id: "long-tail",
    label: "Get paid 25 TRUMP: is it worth taking?",
    role: "payee",
    symbol: "TRUMP",
    amountWhole: "25",
    input: { asset: LONG_TAIL_MINT, amount: "25000000", network: "solana" },
  },
];

// ---------- pure helpers ----------

const DIGITS = /^\d+$/;
const MAX_DIGITS = 30;
const MAINNET_CAIP2 = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
const DEVNET_CAIP2 = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";

export function networkOf(n?: string | null): "mainnet" | "devnet" | "unknown" {
  if (typeof n !== "string") return "unknown";
  const t = n.trim();
  // CAIP-2 references are case-sensitive genesis hashes, so compare them as given.
  if (t === MAINNET_CAIP2) return "mainnet";
  if (t === DEVNET_CAIP2) return "devnet";
  const l = t.toLowerCase();
  if (l === "solana" || l === "solana-mainnet" || l === "solana-mainnet-beta" || l === "mainnet" || l === "mainnet-beta") return "mainnet";
  if (l === "solana-devnet" || l === "devnet") return "devnet";
  return "unknown";
}

function isSolanaNetwork(n: string): boolean {
  return networkOf(n) !== "unknown" || n.trim().toLowerCase().startsWith("solana:");
}

/** Why an atomic amount is not usable, or undefined when it is. */
function amountProblem(a: string): string | undefined {
  if (!DIGITS.test(a)) return "The amount must be a whole number of atomic units (digits only).";
  if (a.length > MAX_DIGITS) return `The amount has more than ${MAX_DIGITS} digits.`;
  if (/^0+$/.test(a)) return "The amount must be more than 0.";
  return undefined;
}

function checkDecimals(decimals: number) {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > MAX_DIGITS) throw new Error(`Token decimals must be a whole number from 0 to ${MAX_DIGITS}.`);
}

/** "1.5e-7" -> "0.00000015", so a JS number never reaches the digit math in exponent form. */
function expandExponent(s: string): string {
  const m = /^(-?)(\d+)(?:\.(\d+))?e([+-]?\d+)$/i.exec(s);
  if (!m) return s;
  const sign = m[1] ?? "";
  const intPart = m[2] ?? "";
  const digits = intPart + (m[3] ?? "");
  const point = intPart.length + Number(m[4] ?? "0");
  if (point <= 0) return `${sign}0.${"0".repeat(-point)}${digits}`;
  if (point >= digits.length) return sign + digits + "0".repeat(point - digits.length);
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}

/** Whole units to atomic units with exact decimal string math: ("0.4", 6) -> "400000". */
export function parseAmount(whole: string | number, decimals: number): string {
  checkDecimals(decimals);
  let s: string;
  if (typeof whole === "number") {
    if (!Number.isFinite(whole)) throw new Error("The amount must be a number.");
    s = expandExponent(String(whole));
  } else if (typeof whole === "string") s = whole.trim();
  else throw new Error("The amount must be a number.");
  if (s.startsWith("-")) throw new Error("The amount cannot be negative.");
  const m = /^(\d*)(?:\.(\d*))?$/.exec(s);
  const intPart = m?.[1] ?? "";
  // Trailing zeros carry no precision, so "0.4000000" is fine for a 6-decimal token.
  const frac = (m?.[2] ?? "").replace(/0+$/, "");
  if (!m || (!intPart && !(m[2] ?? ""))) throw new Error(`"${s.slice(0, 40)}" is not an amount.`);
  if (frac.length > decimals) throw new Error(`This token has ${decimals} decimals, and the amount has more.`);
  const atomic = BigInt((intPart || "0") + frac.padEnd(decimals, "0")).toString();
  if (atomic.length > MAX_DIGITS) throw new Error("The amount is too large.");
  return atomic;
}

/** Atomic units to whole units, split with BigInt so only the display number is a float. */
export function toWhole(atomic: string, decimals: number): number {
  checkDecimals(decimals);
  if (!DIGITS.test(atomic) || atomic.length > MAX_DIGITS) throw new Error("The amount must be a whole number of atomic units.");
  const a = BigInt(atomic);
  if (decimals === 0) return Number(a);
  const base = 10n ** BigInt(decimals);
  return Number(`${a / base}.${(a % base).toString().padStart(decimals, "0")}`);
}

/** A symbol reduced to what a reader compares: "USDt", "USDC.e", "$USDC", "USD₮" -> USDC/USDT; "WSOL" -> SOL. */
export function symbolKey(sym: string): string {
  const t = sym.replace(/₮/g, "T").trim();
  const head = t.split(/[.\s\-_/(]/)[0] ?? "";
  let k = (head || t).replace(/[^A-Za-z]/g, "").toUpperCase();
  if (k === "WSOL") k = "SOL";
  return k;
}

/** A known payment token by mint, or by symbol (any case). */
export function knownToken(q: string): KnownToken | null {
  const t = q.trim();
  return KNOWN_TOKENS.find((k) => k.mint === t) ?? KNOWN_TOKENS.find((k) => k.symbol === symbolKey(t) && t.length <= 8) ?? null;
}

function resourceOf(r: Record<string, unknown>, top: Record<string, unknown> | null): string | null {
  // v1 puts resource and description on each requirement; v2 puts a resource object on the 402 body.
  const res = r.resource ?? top?.resource;
  let url: string | null = null;
  let desc: string | null = typeof r.description === "string" ? r.description : null;
  if (typeof res === "string") url = res;
  else if (res && typeof res === "object") {
    const o = res as Record<string, unknown>;
    if (typeof o.url === "string") url = o.url;
    if (!desc && typeof o.description === "string") desc = o.description;
  }
  const text = desc && url && desc !== url ? `${desc} (${url})` : (desc || url || null);
  return text ? text.trim().slice(0, 300) || null : null;
}

export interface ParsedX402 {
  inputs: PaymentCheckInput[];
  error?: string;
  notes?: string[]; // schemes worth knowing about, and options that were skipped
}

/**
 * Reads a 402 body ({ x402Version, accepts: [...] }), one PaymentRequirements object, or a JSON string of
 * either, and returns one check input per Solana payment option. v1 and v2 field names are both read.
 */
export function parseX402(body: unknown): ParsedX402 {
  let v: unknown = body;
  if (typeof v === "string") {
    const t = v.trim();
    if (t.length > 200_000) return { inputs: [], error: "That 402 is too large to read." };
    try {
      v = JSON.parse(t);
    } catch {
      return { inputs: [], error: "That is not valid JSON." };
    }
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return { inputs: [], error: "Paste the 402 response body, or one of its payment requirements." };
  const o = v as Record<string, unknown>;
  let entries: unknown[];
  let top: Record<string, unknown> | null = null;
  if (Array.isArray(o.accepts)) {
    entries = o.accepts;
    top = o;
  } else if ("asset" in o || "payTo" in o || "maxAmountRequired" in o || "amount" in o) entries = [o];
  else return { inputs: [], error: "This is not an x402 402 body: it has no accepts list and no payment requirement." };
  if (!entries.length) return { inputs: [], error: "This 402 offers no payment options." };

  const inputs: PaymentCheckInput[] = [];
  const notes: string[] = [];
  const problems: string[] = [];
  const otherNetworks: string[] = [];
  entries.slice(0, 50).forEach((e, i) => {
    const n = i + 1;
    if (!e || typeof e !== "object" || Array.isArray(e)) {
      problems.push(`option ${n} is not a payment requirement`);
      return;
    }
    const r = e as Record<string, unknown>;
    const network = typeof r.network === "string" ? r.network.trim() : "";
    if (!isSolanaNetwork(network)) {
      otherNetworks.push(network || "none");
      return;
    }
    const raw = r.maxAmountRequired ?? r.amount;
    const amount = typeof raw === "number" && Number.isSafeInteger(raw) && raw >= 0 ? String(raw) : typeof raw === "string" ? raw.trim() : "";
    const bad = amountProblem(amount);
    if (bad) {
      problems.push(`option ${n}: ${bad.charAt(0).toLowerCase()}${bad.slice(1, -1)}`);
      return;
    }
    const asset = typeof r.asset === "string" ? r.asset.trim() : "";
    if (!isAddress(asset)) {
      problems.push(`option ${n}: the asset is not a Solana mint address`);
      return;
    }
    let payTo: string | null = null;
    if (r.payTo !== undefined && r.payTo !== null && r.payTo !== "") {
      const p = typeof r.payTo === "string" ? r.payTo.trim() : "";
      if (!isAddress(p)) {
        problems.push(`option ${n}: payTo is not a Solana address`);
        return;
      }
      payTo = p;
    }
    const scheme = typeof r.scheme === "string" ? r.scheme.trim() : "";
    // Counted among the usable Solana options (1-based), the same list `index` picks from (0-based).
    const k = inputs.length + 1;
    if (scheme === "tessera-paylater") notes.push(`Solana option ${k} is a Tessera pay-later offer: the money waits in escrow until the work is delivered.`);
    else if (scheme && scheme !== "exact") notes.push(`Solana option ${k} uses the scheme "${scheme.slice(0, 40)}". Only the payment itself is checked.`);
    inputs.push({ asset, amount, payTo, network, resource: resourceOf(r, top) });
  });

  if (!inputs.length) {
    if (problems.length) return { inputs, error: `This 402 has no usable Solana payment: ${problems[0]}.`, notes };
    return { inputs, error: `This 402 offers no Solana payment (networks: ${[...new Set(otherNetworks)].join(", ")}).`, notes };
  }
  for (const p of problems) notes.push(`Skipped ${p}.`);
  return { inputs, notes };
}

// ---------- the check ----------

const JUP = "https://lite-api.jup.ag/swap/v1/quote";

const f = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
};
const s = (v: unknown) => (v === null || v === undefined ? null : String(v));
const authorityActive = (v: string | null) => v !== null && v !== "" && v.toLowerCase() !== "no" && v.toLowerCase() !== "false";
const ruleNo = (r: string) => Number(r.replace(/^PAY-/, "")) || 99;

/**
 * Exit quotes are recorded next to the Coingecko responses (record mode) and replayed from there, so a
 * run without a key still shows what a payment would have fetched when it was recorded. Only the
 * fields the check reads are kept.
 */
const quoteFixture = (cfg: EngineConfig, quotePath: string) => path.join(cfg.fixturesDir, fixtureName(`jupiter:${quotePath}`));
async function readQuote(cfg: EngineConfig, quotePath: string): Promise<{ recordedAt: string; status: number; body: unknown } | null> {
  try {
    const fx = JSON.parse(await fs.readFile(quoteFixture(cfg, quotePath), "utf8"));
    return typeof fx?.status === "number" && typeof fx?.recordedAt === "string" ? fx : null;
  } catch {
    return null;
  }
}
async function writeQuote(cfg: EngineConfig, quotePath: string, status: number, body: any) {
  const kept = body && typeof body === "object" ? { outAmount: body.outAmount, otherAmountThreshold: body.otherAmountThreshold, priceImpactPct: body.priceImpactPct, errorCode: body.errorCode, error: body.error } : null;
  await fs.mkdir(cfg.fixturesDir, { recursive: true });
  await fs.writeFile(quoteFixture(cfg, quotePath), JSON.stringify({ path: `jupiter:${quotePath}`, recordedAt: new Date().toISOString(), status, body: kept }));
}

/** Same request and call record as the swap guard. Replay mode reads a recorded quote, or none. */
async function jupiterQuote(cfg: EngineConfig, run: Run, inputMint: string, atomic: string) {
  const url = `${JUP}?inputMint=${inputMint}&outputMint=${USDC_MINT}&amount=${atomic}&slippageBps=100`;
  const quotePath = url.replace("https://lite-api.jup.ag", "");
  const id = run.nextId("jupiter");
  const t0 = Date.now();
  let status = 0;
  let body: any = null;
  if (cfg.mode === "replay") {
    const fx = await readQuote(cfg, quotePath);
    if (fx) {
      run.noteRecordedAt(fx.recordedAt);
      const call = run.addCall({ id, service: "jupiter", path: quotePath, status: fx.status, ms: 0, source: "replay", at: fx.recordedAt });
      return { status: fx.status, body: fx.body as any, callId: call.id };
    }
  } else if (!run.signal?.aborted) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15_000);
    const cancel = () => ctl.abort();
    run.signal?.addEventListener("abort", cancel, { once: true });
    try {
      const res = await fetch(url, { headers: { accept: "application/json" }, cache: "no-store", signal: ctl.signal });
      status = res.status;
      body = await res.json().catch(() => null);
    } catch {
      status = 0;
    } finally {
      clearTimeout(timer);
      run.signal?.removeEventListener("abort", cancel);
    }
  }
  // A replayed run takes no time, so two replays of the same data give the same answer.
  const call = run.addCall({ id, service: "jupiter", path: quotePath, status, ms: cfg.mode === "replay" ? 0 : Date.now() - t0, source: cfg.mode === "replay" ? "replay" : "live" });
  if (cfg.mode === "record" && (status === 200 || status === 400)) await writeQuote(cfg, quotePath, status, body);
  return { status, body, callId: call.id };
}

/** The quick token check runs on its own call log; copy its calls into this one, so reasons can cite them. */
function adoptCalls(run: Run, report: Report): Map<string, string> {
  const ids = new Map<string, string>();
  for (const c of report.calls) {
    const { id: oldId, ...rest } = c;
    ids.set(oldId, run.addCall(rest).id);
  }
  if (report.data.recordedAt) run.noteRecordedAt(report.data.recordedAt);
  return ids;
}

// A quick check does not profile wallets, so the recipient is matched against the wallets its
// findings name (bots, round-trippers, top traders) and the top holders.
const LABEL_BY_FINDING: Record<string, string> = {
  bots: "bot",
  "round-trips": "round-trip",
  "new-wallets": "new-wallet",
  "market-makers": "trades-everything",
  "proven-traders": "proven-trader",
  "shared-funder": "shared-funder",
  concentration: "top trader",
  "real-volume": "real trader",
  "got-without-buying": "got-without-buying",
  top10: "top-holder",
};
function labelsInReport(r: Report, addr: string): string[] {
  const out = new Set<string>();
  for (const w of r.wallets) if (w.address === addr) for (const l of w.labels) out.add(l);
  for (const fd of r.findings)
    for (const ev of fd.evidence) {
      const who = ev.kind === "wallet" ? ev.address : ev.kind === "trade" ? ev.trade.wallet : ev.kind === "holder" ? ev.holder.address : ev.kind === "liquidity" ? ev.event.wallet : null;
      if (who === addr) out.add(LABEL_BY_FINDING[fd.id] ?? fd.id);
    }
  for (const h of r.holders.rows) if (h.address === addr) out.add("top-holder");
  return [...out];
}

/**
 * Check one payment before the money moves. Throws only for bad input (not an address, a bad amount);
 * every data gap becomes a reason. An aborted `signal` stops the check with the abort reason.
 */
export async function checkPayment(inp: PaymentCheckInput): Promise<PaymentCheck> {
  const role: PayRole = inp.role ?? "payer";
  if (role !== "payer" && role !== "payee") throw new Error('The role must be "payer" or "payee".');
  const mint = typeof inp.asset === "string" ? inp.asset.trim() : "";
  if (!isAddress(mint)) throw new Error("The asset must be a Solana mint address.");
  const atomic = typeof inp.amount === "string" ? inp.amount.trim() : "";
  const badAmount = amountProblem(atomic);
  if (badAmount) throw new Error(badAmount);
  const payTo = typeof inp.payTo === "string" && inp.payTo.trim() ? inp.payTo.trim() : null;
  if (inp.payTo !== undefined && inp.payTo !== null && inp.payTo !== "" && (payTo === null || !isAddress(payTo))) throw new Error("The recipient must be a Solana address.");
  const maxUsd = inp.maxUsd ?? null;
  if (maxUsd !== null && (typeof maxUsd !== "number" || !Number.isFinite(maxUsd) || maxUsd < 0)) throw new Error("The limit must be a number of USD, 0 or more.");

  const cfg = inp.config ?? loadConfig();
  const run = new Run(inp.onEvent, inp.signal);
  run.checkStopped();
  const cg = new Coingecko(cfg, run);
  const replay = cfg.mode === "replay";
  const payer = role === "payer";
  const reasons: PayReason[] = [];
  const add = (rule: string, level: PayLevel, text: string, callIds: Array<string | null | undefined> = []) =>
    reasons.push({ rule, level, text, callIds: [...new Set(callIds.filter((x): x is string => typeof x === "string" && x.length > 0))] });
  // A failed Coingecko call is still in the log; find its id so the reason can cite it.
  const failedId = (e: unknown) => (e instanceof CgError ? ([...run.calls].reverse().find((c) => c.service === "coingecko" && c.path === e.path)?.id ?? null) : null);

  // Devnet tokens have no market: Circle's devnet USDC is valued as mainnet USDC, anything else is not valued.
  let network = networkOf(inp.network);
  const devnetMap = DEVNET_TOKENS[mint];
  if (network === "unknown" && devnetMap) network = "devnet"; // that mint exists only on devnet
  const lookupMint: string | null = network === "devnet" ? (devnetMap?.mainnetMint ?? null) : mint;
  const known = lookupMint ? (KNOWN_TOKENS.find((k) => k.mint === lookupMint) ?? null) : null;

  // 1 + 2. The asset, its safety data and Coingecko's aggregated price, in parallel
  run.step("asset", "Read the asset and its price from Coingecko", "start", short(mint));
  let tok: any = {};
  let tokenFound = false;
  let tokenCall: string | null = null;
  let tokenError: string | null = null;
  let infoA: any = null;
  let infoCall: string | null = null;
  let market: number | null = null;
  let marketCall: string | null = null;
  if (lookupMint) {
    const [t, i, p] = await Promise.all([
      cg.get(`/onchain/networks/solana/tokens/${lookupMint}`, TOKEN_PARAMS).catch((e) => e as Error),
      cg.get(`/onchain/networks/solana/tokens/${lookupMint}/info`).catch((e) => e as Error),
      cg.get(`/simple/token_price/solana`, { contract_addresses: lookupMint, vs_currencies: "usd", include_last_updated_at: true }).catch((e) => e as Error),
    ]);
    run.checkStopped();
    if (t instanceof Error) {
      tokenCall = failedId(t);
      tokenError = t instanceof CgError && (t.status === 404 || t.status === 400) ? null : t.message;
    } else {
      tok = t.data?.data?.attributes ?? {};
      tokenFound = true;
      tokenCall = t.callId;
    }
    if (!(i instanceof Error)) {
      infoA = i.data?.data?.attributes ?? {};
      infoCall = i.callId;
    }
    if (p instanceof Error) marketCall = failedId(p);
    else {
      // Keys are the mints as given; match without case in case that ever changes.
      const body = (p.data ?? {}) as Record<string, any>;
      const key = Object.keys(body).find((k) => k.toLowerCase() === lookupMint.toLowerCase());
      market = key ? f(body[key]?.usd) : null;
      marketCall = p.callId;
    }
  }
  const dexPrice = f(tok.price_usd);
  const cgDecimals = f(tok.decimals);
  const decimals = known?.decimals ?? (cgDecimals !== null && Number.isInteger(cgDecimals) && cgDecimals >= 0 && cgDecimals <= MAX_DIGITS ? cgDecimals : null);
  const symbol: string | null = tok.symbol ?? devnetMap?.symbol ?? known?.symbol ?? null;
  const name: string | null = tok.name ?? known?.name ?? null;
  const symbolLooksKnown = symbol ? (KNOWN_TOKENS.find((k) => k.symbol === symbolKey(symbol)) ?? null) : null;
  const lookalike = !known && symbolLooksKnown ? symbolLooksKnown : null;
  const honeypotRaw = s(infoA?.is_honeypot)?.toLowerCase() ?? null;
  const asset: PaymentCheck["asset"] = {
    mint,
    symbol,
    name,
    decimals,
    known: known ? { symbol: known.symbol, stable: known.stable } : null,
    lookalikeOf: lookalike?.symbol ?? null,
    priceUsd: market ?? dexPrice,
    dexPriceUsd: dexPrice,
    marketPriceUsd: market,
    priceGap: market !== null && dexPrice !== null && market > 0 ? Math.abs(dexPrice / market - 1) : null,
    pegDeviation: null,
    liquidityUsd: f(tok.total_reserve_in_usd),
    volume24hUsd: f(tok.volume_usd?.h24),
    mintAuthority: s(infoA?.mint_authority),
    freezeAuthority: s(infoA?.freeze_authority),
    honeypot: honeypotRaw === "true" || honeypotRaw === "yes" ? true : honeypotRaw === "false" || honeypotRaw === "no" ? false : null,
    gtScore: f(infoA?.gt_score),
  };
  if (known?.stable && asset.priceUsd !== null) asset.pegDeviation = Math.abs(asset.priceUsd - 1);
  const priceCall = market !== null ? marketCall : tokenCall;
  run.step("asset", "Read the asset and its price from Coingecko", tokenFound ? "done" : "warn", tokenFound ? `${symbol ?? "?"} at ${price(asset.priceUsd)}` : lookupMint ? "not found on Coingecko" : "a devnet token: Coingecko indexes mainnet only");

  // 3. Value
  const whole = decimals !== null ? toWhole(atomic, decimals) : null;
  const paperUsd = whole !== null && asset.priceUsd !== null ? whole * asset.priceUsd : null;

  // 4. Exit value: what Jupiter would pay in USDC for exactly this amount
  let exitUsd: number | null = null;
  let haircut: number | null = null;
  let exit: { kind: "quote" | "no-route" | "unavailable"; callId: string; status: number } | null = null;
  if (lookupMint && lookupMint !== USDC_MINT && decimals !== null) {
    run.step("exit", "Ask Jupiter what it sells for in USDC", "start");
    const q = await jupiterQuote(cfg, run, lookupMint, atomic);
    run.checkStopped();
    const code = String(q.body?.errorCode ?? q.body?.error ?? "");
    if (q.status === 200 && q.body?.outAmount !== undefined && f(q.body.outAmount) !== null) {
      exitUsd = (f(q.body.outAmount) ?? 0) / 1e6;
      exit = { kind: "quote", callId: q.callId, status: q.status };
    } else if (q.status === 400 && /route|not_tradable|not tradable/i.test(code)) {
      exitUsd = 0;
      exit = { kind: "no-route", callId: q.callId, status: q.status };
    } else exit = { kind: "unavailable", callId: q.callId, status: q.status };
    if (exitUsd !== null && paperUsd !== null && paperUsd > 0) haircut = 1 - exitUsd / paperUsd;
    run.step("exit", "Ask Jupiter what it sells for in USDC", exit.kind === "quote" ? "done" : "warn", exit.kind === "quote" ? usd(exitUsd) : replay ? "no recorded quote" : exit.kind === "no-route" ? "no route" : `no quote (HTTP ${q.status})`);
  }

  // 5. Real volume, for tokens that are not a known payment token
  let volume: PaymentCheck["volume"] = null;
  let inTape: string[] = [];
  if (lookupMint && !known && tokenFound) {
    run.step("volume", "Check who really trades it", "start");
    try {
      const r = await analyzeToken(lookupMint, { depth: "quick", config: cfg, signal: run.signal });
      const ids = adoptCalls(run, r);
      const topFindings = r.findings.filter((x) => x.severity === "high" || x.severity === "medium").slice(0, 3).map((x) => renderSlots(x.title, r.facts));
      volume = { verdict: r.verdict.level, verdictLabel: r.verdict.label, realShare: r.tape.trades ? r.tape.realShare : null, trades: r.tape.trades, topFindings, reportUrl: `/t/${lookupMint}` };
      const tapeIds = r.tape.samples.map((x) => (x.callId ? ids.get(x.callId) : undefined)).filter((x): x is string => Boolean(x));
      const what = r.tape.trades
        ? `Real volume ${pct(r.tape.realShare)} of ${count(r.tape.trades)} trades${topFindings.length ? `; ${topFindings.join("; ")}` : ""}.`
        : "No trades in the last 24 hours.";
      // "quick": read from its trades without the wallet histories a full check (and a token fact check)
      // reads, so its real share runs lower than a full check's; say so, as the two can sit on one page.
      const text = `Undertow's quick check of ${r.token.symbol} (its trades, without wallet histories): ${r.verdict.label}. ${what}`;
      const level: PayLevel = r.verdict.level === "avoid" ? (payer ? "warn" : "block") : r.verdict.level === "caution" ? (payer ? "ok" : "warn") : "ok";
      add("PAY-9", level, text, tapeIds.length ? tapeIds : [tokenCall]);
      if (payTo) inTape = labelsInReport(r, payTo);
      run.step("volume", "Check who really trades it", "done", r.verdict.label);
    } catch (e) {
      run.checkStopped();
      add("PAY-9", "warn", `Could not check who trades it: ${(e as Error).message}`);
      run.step("volume", "Check who really trades it", "warn", (e as Error).message);
    }
  }

  // 6. The other side
  let recipient: PaymentCheck["recipient"] = null;
  let trace: WalletTrace | null = null;
  if (payTo) {
    const rec: NonNullable<PaymentCheck["recipient"]> = {
      address: payTo,
      checked: false,
      note: null,
      firstSeenAt: null,
      signaturesSeen: null,
      moreThanLimit: false,
      funder: null,
      recentTx: [],
      holdingsUsd: null,
      topHoldings: [],
      realizedPnlUsd: null,
      unrealizedPnlUsd: null,
      inTape,
    };
    recipient = rec;
    if (network === "devnet") rec.note = DEVNET_RECIPIENT_NOTE;
    else {
      run.step("recipient", "Look at who is on the other side", "start", short(payTo));
      rec.checked = true;
      const notes: string[] = [];
      const rpc = new SolanaRpc(cfg, run);
      const [tr, recent, bal, pnl] = await Promise.all([
        replay ? Promise.resolve(null) : traceWallet(rpc, payTo),
        replay ? Promise.resolve(null) : rpc.getSignatures(payTo, 5),
        cg.get(`/onchain/wallets/${payTo}/balances`, { networks: "solana", per_page: 10, value_usd_min: 1, sort: "value_usd_desc" }).catch((e) => e as Error),
        cg.get(`/onchain/wallets/${payTo}/pnl`, { networks: "solana", per_page: 1 }).catch((e) => e as Error),
      ]);
      run.checkStopped();
      if (replay) notes.push("Solana is not called in replay mode, so the recipient's age and recent transactions were not checked.");
      if (tr) {
        trace = tr;
        if (tr.error) notes.push(`Solana RPC: ${tr.error}.`);
        else {
          rec.firstSeenAt = tr.firstSeenAt;
          rec.signaturesSeen = tr.signaturesSeen;
          rec.moreThanLimit = tr.moreThanLimit;
          rec.funder = tr.funder;
        }
      }
      if (recent?.result)
        rec.recentTx = recent.result.slice(0, 5).map((x) => ({ signature: x.signature, at: typeof x.blockTime === "number" ? new Date(x.blockTime * 1000).toISOString() : null, url: solscanTx(x.signature) }));
      if (bal instanceof Error) notes.push(`Holdings not available: ${bal.message}`);
      else {
        const a = bal.data?.data?.attributes ?? {};
        rec.holdingsUsd = f(a.total_value_usd);
        rec.topHoldings = ((a.balances ?? []) as any[]).slice(0, 5).map((b) => ({ symbol: String(b?.symbol ?? "?"), valueUsd: f(b?.value_usd) ?? 0 }));
      }
      if (pnl instanceof Error) notes.push(`Profit and loss not available: ${pnl.message}`);
      else {
        const a = pnl.data?.data?.attributes ?? {};
        rec.realizedPnlUsd = f(a.total_realized_pnl_usd);
        rec.unrealizedPnlUsd = f(a.total_unrealized_pnl_usd);
      }
      rec.note = notes.length ? notes.join(" ") : null;
      run.step("recipient", "Look at who is on the other side", notes.length ? "warn" : "done", rec.firstSeenAt ? `first seen ${ago(rec.firstSeenAt)}` : undefined);
    }
  }

  // ---- the rules, in order ----
  const sym = symbol ?? short(mint);

  // PAY-1 look-alike
  if (lookalike) add("PAY-1", "block", `This token (${short(mint)}) calls itself ${lookalike.symbol} but is not ${lookalike.issuerMint} ${short(lookalike.mint)}. It is a different asset (a bridged version or a copy).`, [tokenCall]);
  else if (network === "devnet" && devnetMap) add("PAY-1", "ok", `This is the devnet ${devnetMap.symbol} mint ${short(mint)}.`);
  else if (known) add("PAY-1", "ok", `${known.symbol} is ${known.issuerMint} ${short(known.mint)}.`, [tokenCall]);

  // PAY-2 a price, and the payment's value
  if (paperUsd === null) {
    let why: string;
    if (!lookupMint) why = "Coingecko indexes mainnet only, and this devnet token stands for no mainnet token Undertow knows, so it has no price.";
    else if (tokenError && asset.priceUsd === null) why = `Coingecko could not be read for this token (${tokenError}), so it has no price.`;
    else if (!tokenFound && asset.priceUsd === null && replay) why = "This token is not in Undertow's recorded Coingecko data (replay mode, run without an API key), so it has no price here.";
    else if (!tokenFound && asset.priceUsd === null) why = "Coingecko does not know this token on Solana, so it has no price.";
    else if (asset.priceUsd === null) why = "Coingecko has no price for this token, neither aggregated nor on-chain.";
    else why = "Coingecko has no decimals for this token, so the amount can't be read in whole units.";
    if (!payer) add("PAY-2", "block", `${why} You can't tell what you would be paid.`, [priceCall, tokenCall]);
    else if (maxUsd !== null) add("PAY-2", "block", `${why} Undertow can't value it, so it can't hold it to your limit of ${usd(maxUsd)}.`, [priceCall, tokenCall]);
    else add("PAY-2", "warn", `${why} The payment can't be valued.`, [priceCall, tokenCall]);
  } else {
    const source = market !== null ? "Coingecko's aggregated price" : "the on-chain DEX price; Coingecko has no aggregated price for it";
    add("PAY-2", "ok", `This payment is worth ${usd(paperUsd)} at ${price(asset.priceUsd)} per ${sym} (${source}).`, [priceCall]);
  }

  // PAY-3 the peg of a known stablecoin
  if (known?.stable && asset.pegDeviation !== null) {
    const dev = asset.pegDeviation;
    const at = `${known.symbol} trades at ${price(asset.priceUsd)}`;
    if (dev > RULES.payPegBlock) add("PAY-3", "block", `${at}, ${pct(dev, 1)} off 1 USD: it is not holding its peg.`, [priceCall]);
    else if (dev > RULES.payPegWarn) add("PAY-3", "warn", `${at}, ${pct(dev, 1)} off 1 USD.`, [priceCall]);
    else add("PAY-3", "ok", `${at}, within ${pct(RULES.payPegWarn, 1)} of 1 USD.`, [priceCall]);
  }

  // PAY-4 the agent's own limit
  if (payer && maxUsd !== null && paperUsd !== null) {
    if (paperUsd > maxUsd) add("PAY-4", "block", `This payment is worth ${usd(paperUsd)}, over your ${usd(maxUsd)} limit.`, [priceCall]);
    else add("PAY-4", "ok", `Under your ${usd(maxUsd)} limit: this payment is ${usd(paperUsd)}.`, [priceCall]);
  }

  // PAY-5 aggregated price against the on-chain DEX price
  if (asset.priceGap !== null) {
    const gap = asset.priceGap;
    const text = `Coingecko's aggregated price (${price(market)}) and the on-chain DEX price (${price(dexPrice)}) differ by ${pct(gap, 1)}`;
    if (gap > RULES.payPriceGapBlock) add("PAY-5", payer ? "warn" : "block", `${text}: one of them is not a real price.`, [marketCall, tokenCall]);
    else if (gap > RULES.payPriceGapWarn) add("PAY-5", "warn", `${text}.`, [marketCall, tokenCall]);
    else add("PAY-5", "ok", `Coingecko's aggregated price (${price(market)}) and the on-chain DEX price (${price(dexPrice)}) agree within ${pct(RULES.payPriceGapWarn)}.`, [marketCall, tokenCall]);
  }

  // PAY-6 exit value
  if (exit) {
    if (exit.kind === "unavailable") {
      add("PAY-6", "ok", replay ? "Exit value not checked: no Jupiter quote was recorded for this amount." : `Exit value not checked: Jupiter did not answer (HTTP ${exit.status}).`, [exit.callId]);
    } else if (haircut !== null) {
      const text =
        exit.kind === "no-route"
          ? `Jupiter found no route to sell it for USDC, so its paper value of ${usd(paperUsd)} has no exit.`
          : haircut > 0.01
            ? `Selling it for USDC through Jupiter returns ${usd(exitUsd)}, ${pct(haircut, 1)} less than its paper value of ${usd(paperUsd)}.`
            : `Selling it for USDC through Jupiter returns ${usd(exitUsd)}, in line with its paper value of ${usd(paperUsd)}.`;
      const level: PayLevel = haircut > RULES.payExitBlock ? (payer ? "warn" : "block") : haircut > RULES.payExitWarn ? (payer ? "ok" : "warn") : "ok";
      add("PAY-6", level, text, [exit.callId, priceCall]);
    } else if (exitUsd !== null) {
      add("PAY-6", "ok", exit.kind === "no-route" ? "Jupiter found no route to sell it for USDC." : `Selling it for USDC through Jupiter returns ${usd(exitUsd)}.`, [exit.callId]);
    }
  }

  // PAY-7 authorities (known tokens keep theirs by design: USDC's issuer can freeze, and that is expected)
  if (!known && infoA) {
    const mintOn = authorityActive(asset.mintAuthority);
    const freezeOn = authorityActive(asset.freezeAuthority);
    if (freezeOn) add("PAY-7", "warn", "Freeze authority is still active: whoever holds it can freeze any holder's tokens.", [infoCall]);
    if (mintOn) add("PAY-7", payer ? "ok" : "warn", "Mint authority is still active: whoever holds it can create more of this token.", [infoCall]);
    if (!mintOn && !freezeOn && asset.mintAuthority !== null && asset.freezeAuthority !== null) add("PAY-7", "ok", "Mint and freeze authority are both renounced.", [infoCall]);
  }

  // PAY-8 honeypot
  if (asset.honeypot === true) add("PAY-8", "block", "Coingecko flags this token as a honeypot: buying may work while selling does not.", [infoCall]);
  else if (asset.honeypot === false) add("PAY-8", "ok", "Coingecko does not flag it as a honeypot.", [infoCall]);

  // PAY-10 the recipient's age (payer only: it is who you pay)
  if (payer && recipient?.checked && trace && !trace.error) {
    const who = `The recipient ${short(recipient.address)}`;
    const hours = trace.firstSeenAt ? (Date.now() - Date.parse(trace.firstSeenAt)) / 3_600_000 : null;
    if (trace.signaturesSeen === 0) add("PAY-10", "warn", `${who} has no transactions on Solana: nobody has used this wallet yet.`, trace.callIds);
    else if (hours !== null && hours < RULES.payNewWalletHours) add("PAY-10", "warn", `${who} was first seen on Solana ${ago(trace.firstSeenAt)}: a brand-new wallet.`, trace.callIds);
    else if (trace.moreThanLimit) add("PAY-10", "ok", `${who} has more than 1,000 transactions on Solana.`, trace.callIds);
    else add("PAY-10", "ok", `${who} was first seen on Solana ${ago(trace.firstSeenAt)}, with ${count(trace.signaturesSeen)} transactions.`, trace.callIds);
  }

  // PAY-11 the recipient in this token's own tape
  if (payTo && volume) {
    const ids = reasons.find((r) => r.rule === "PAY-9")?.callIds ?? [];
    const bad = inTape.filter((l) => l === "bot" || l === "round-trip");
    if (bad.length) add("PAY-11", "warn", `The recipient is a ${bad.join(" and ")} wallet in this token's own trading.`, ids);
    else if (inTape.length) add("PAY-11", "ok", `The recipient trades this token: ${inTape.join(", ")}.`, ids);
    else add("PAY-11", "ok", "The recipient is not among the wallets Undertow names in this token's findings.", ids);
  }

  // PAY-12 devnet
  if (network === "devnet" && devnetMap) add("PAY-12", "ok", devnetMap.note, [priceCall]);

  reasons.sort((a, b) => ruleNo(a.rule) - ruleNo(b.rule));
  const decision: PaymentCheck["decision"] = reasons.some((r) => r.level === "block") ? "block" : reasons.some((r) => r.level === "warn") ? "escrow" : "pay";
  run.step("decide", "Decide", decision === "pay" ? "done" : "warn", decision);

  return {
    decision,
    advice: ADVICE[role][decision],
    role,
    network,
    reasons,
    asset,
    amount: { atomic: BigInt(atomic).toString(), whole, paperUsd, exitUsd, haircut, maxUsd },
    volume,
    recipient,
    resource: typeof inp.resource === "string" && inp.resource.trim() ? inp.resource.trim().slice(0, 300) : null,
    calls: run.calls,
    dataMode: replay ? "replay" : "live",
    recordedAt: run.recordedAt,
    checkedAt: new Date().toISOString(),
    moves: false,
    note: PAY_NOTE,
    attribution: PAY_ATTRIBUTION,
  };
}
