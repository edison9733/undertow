// Pure helpers for the web UI. No Node imports, so client components can use them.
// Engine modules other than types and format.ts must never be imported into client code.

import { usd } from "@/engine/format";
import type { CallRecord, Fact, Severity, VerdictLevel, WalletLabel } from "@/engine/types";

export const GITHUB_URL = "https://github.com/edison9733/undertow";

export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
export const KNOWN_MINTS: Record<string, string> = { [SOL_MINT]: "SOL", [USDC_MINT]: "USDC", [USDT_MINT]: "USDT" };

/**
 * Shown under the search box until the live scan has results. Both are in fixtures/recorded, so they
 * also work with no Coingecko key (replay mode). Links go to the mint, not a ticker search.
 */
export const FALLBACK_EXAMPLES: Array<{ symbol: string; mint: string }> = [
  { symbol: "TRUMP", mint: "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN" },
  { symbol: "CLAUDIA", mint: "2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM" },
];

export type Tone = "real" | "bots" | "churn" | "accent" | "muted" | "good" | "bad" | "warn" | "info";

export const LABELS: Record<WalletLabel, { name: string; hint: string; tone: Tone }> = {
  bot: { name: "Bot", hint: "Trades at machine speed or in dust-sized trades", tone: "bots" },
  "round-trip": { name: "Round trips", hint: "Bought and sold back about the same amount", tone: "churn" },
  "proven-trader": { name: "Proven trader", hint: "A long, profitable record on Solana (Coingecko wallet PnL)", tone: "good" },
  "losing-trader": { name: "Losing trader", hint: "A large all-time realised loss (Coingecko wallet PnL)", tone: "bad" },
  "new-wallet": { name: "New wallet", hint: "Has traded only a few tokens, ever (Coingecko wallet PnL)", tone: "warn" },
  "trades-everything": {
    name: "Trades everything",
    hint: "Market-maker or arbitrage bot profile: hundreds of tokens traded (Coingecko wallet PnL)",
    tone: "info",
  },
  "top-holder": { name: "Top holder", hint: "In the token's top holders (Coingecko)", tone: "accent" },
  "got-without-buying": { name: "Never bought", hint: "Holds supply but never bought it on a DEX", tone: "bad" },
  "net-buyer": { name: "Net buyer", hint: "Bought more than it sold in the window", tone: "real" },
  "net-seller": { name: "Net seller", hint: "Sold more than it bought in the window", tone: "muted" },
};

export const SEVERITY_NAME: Record<Severity, string> = { high: "High", medium: "Medium", low: "Low", info: "Info", good: "Good" };

export const VERDICT_LINE: Record<VerdictLevel, string> = {
  clear: "Undertow's rules found no serious warning signs.",
  caution: "Some warning signs. Read the findings before you trade.",
  avoid: "Serious warning signs in who trades it or in the token itself.",
};

export const ORIGIN_NAME: Record<Fact["origin"], string> = {
  coingecko: "Coingecko API",
  computed: "Computed by Undertow",
  "solana-rpc": "Solana RPC",
  jupiter: "Jupiter quote",
};

export const ORIGIN_SHORT: Record<Fact["origin"], string> = {
  coingecko: "Coingecko",
  computed: "Computed",
  "solana-rpc": "Solana RPC",
  jupiter: "Jupiter",
};

export const SERVICE_NAME: Record<CallRecord["service"], string> = { coingecko: "Coingecko", "solana-rpc": "Solana RPC", jupiter: "Jupiter" };

/** Call ids (c1, r2, j1) named in a fact's basis, in order, without repeats. */
export function callIdsIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\b([crj]\d+)\b/g)) {
    const id = m[1];
    if (id !== undefined && !out.includes(id)) out.push(id);
  }
  return out;
}

const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isAddressLike = (s: string) => B58.test(s);

/** What the search box sends: a pasted Solscan, GeckoTerminal or DEX link becomes its address. */
export function extractQuery(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  if (s.includes("/")) {
    const parts = s.split(/[/?#&=]/).filter((p) => B58.test(p));
    const last = parts[parts.length - 1];
    if (last !== undefined) return last;
  }
  return s.replace(/^\$/, "").slice(0, 64);
}

export function signedUsd(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "n/a";
  return n > 0 ? `+${usd(n)}` : usd(n);
}

export function signedPct(share: number | null | undefined, digits = 1): string {
  if (share === null || share === undefined || !Number.isFinite(share)) return "n/a";
  const v = share * 100;
  return `${v > 0 ? "+" : v < 0 ? "-" : ""}${Math.abs(v).toFixed(digits)}%`;
}

/** A token amount: compact for big numbers, a few significant digits for small ones. */
export function amount(n: number | null | undefined, opts: { signed?: boolean } = {}): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "n/a";
  const a = Math.abs(n);
  let s: string;
  if (a === 0) s = "0";
  else if (a >= 1e9) s = `${(a / 1e9).toLocaleString("en-US", { maximumFractionDigits: 2 })}B`;
  else if (a >= 1e6) s = `${(a / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 })}M`;
  else if (a >= 1000) s = a.toLocaleString("en-US", { maximumFractionDigits: 0 });
  else if (a >= 1) s = a.toLocaleString("en-US", { maximumFractionDigits: 4 });
  else s = a.toLocaleString("en-US", { maximumSignificantDigits: 4 });
  const sign = n < 0 ? "-" : opts.signed && n > 0 ? "+" : "";
  return `${sign}${s}`;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** HH:MM:SS UTC from unix seconds. */
export function utcClock(unixSec: number | null | undefined): string {
  if (unixSec === null || unixSec === undefined || !Number.isFinite(unixSec)) return "n/a";
  const d = new Date(unixSec * 1000);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} UTC`;
}

/** HH:MM without the zone, for "13:04 to 13:24 UTC" ranges. */
export function hhmm(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "n/a";
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2 Dec 2026, 13:24 UTC" */
export function utcDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}
