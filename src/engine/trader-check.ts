// The trader check: mainnet facts about the wallet on the other side of a deal, from Coingecko and
// Solana. A buyer checks the seller (its history); a seller checks the buyer (can it pay). The facts
// are the same either way; `points` picks the few lines that matter to the side asking, and every one
// is built from a fact in the answer, never written freehand. It only reads.

import { CgError, Coingecko } from "./cg";
import { loadConfig, MAJOR_MINTS, SOL_MINT, USDC_MINT, type EngineConfig } from "./config";
import { analyzeToken, NotFound } from "./analyze";
import { ago, count, renderSlots, short, solscanAccount, solscanTx, usd } from "./format";
import { Run } from "./run";
import { isAddress, SolanaRpc, traceWallet } from "./solana";
import type { CallRecord, RunEvent, VerdictLevel, WalletTrace } from "./types";

/** Coingecko calls both native SOL and the wrapped SOL token "SOL"; a list holding both says which is which. */
function holdingName(b: any): string {
  const symbol = String(b?.symbol ?? "?");
  return String(b?.address ?? "") === SOL_MINT && b?.token_type !== "native" ? `${symbol} (wrapped)` : symbol;
}

/** The role of the wallet being checked: a seller (checked by a buyer) or a buyer (checked by a seller). */
export type TraderParty = "seller" | "buyer";

export const TRADER_ATTRIBUTION = "On-chain data powered by Coingecko API (https://www.coingecko.com/en/api/)" as const;
export const NO_MAINNET_HISTORY_NOTE =
  "No mainnet history in Coingecko's data. Tessera agents on devnet are judged by their Tessera record above.";

export interface TraderCheck {
  address: string;
  party: TraderParty;
  /** Any mainnet history at all: holdings or profit and loss in Coingecko, or transactions on Solana. */
  found: boolean;
  link: string; // the wallet on Solscan
  firstSeenAt: string | null; // only when the wallet has fewer than 1,000 transactions
  signaturesSeen: number | null; // null when Solana was not read
  moreThanLimit: boolean;
  funder: string | null;
  recentTx: Array<{ signature: string; at: string | null; url: string }>;
  holdingsUsd: number | null;
  /** Its largest holdings worth 1 USD or more, at most 10, largest first. */
  topHoldings: Array<{ mint: string; symbol: string; amount: number | null; valueUsd: number }>;
  realizedPnlUsd: number | null;
  unrealizedPnlUsd: number | null;
  tokensTraded: number | null;
  /** Undertow's quick check of up to 3 long-tail tokens it holds. */
  longTail: Array<{
    mint: string;
    symbol: string;
    valueUsd: number;
    verdict: VerdictLevel | null;
    verdictLabel: string | null;
    realShare: number | null;
    topFinding: string | null;
    reportUrl: string;
    error?: string;
  }>;
  /** Two to four plain lines for the side asking, each from a fact above. Empty when nothing was found. */
  points: string[];
  notes: string[];
  calls: CallRecord[];
  dataMode: "live" | "replay";
  recordedAt: string | null;
  checkedAt: string;
  attribution: typeof TRADER_ATTRIBUTION;
}

export interface TraderCheckOptions {
  party?: TraderParty;
  config?: EngineConfig;
  onEvent?: (e: RunEvent) => void;
  /** Abort to stop: no new request starts, and checkTrader rejects with the abort reason. */
  signal?: AbortSignal;
}

const HOLDINGS_PAGE = 10;
const LONG_TAIL_CHECKS = 3;
const LONG_TAIL_MAX_RESERVE = 20_000_000; // as in portfolio.ts: a pool this deep is not the long tail

const f = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
};
const signedUsd = (n: number) => (n > 0 ? `+${usd(n)}` : usd(n));
const amount = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n >= 100 ? 0 : 2 });

/** A failure that means "nothing there" (a 404 from Coingecko live, or recorded as a 404). */
function isEmpty(e: unknown, replay: boolean): boolean {
  if (!(e instanceof CgError) || (e.status !== 404 && e.status !== 400)) return false;
  return !(replay && /^Not in the recorded data/.test(e.message));
}

/** The lines that matter to the side asking, from the facts in `t` only. */
export function traderPoints(t: Omit<TraderCheck, "points">): string[] {
  if (!t.found) return [];
  const out: string[] = [];
  const seen =
    t.signaturesSeen === null
      ? null
      : t.moreThanLimit
        ? "More than 1,000 transactions on Solana mainnet."
        : t.signaturesSeen === 0
          ? "No transactions on Solana mainnet."
          : t.firstSeenAt
            ? `First seen on Solana mainnet ${ago(t.firstSeenAt)}, with ${count(t.signaturesSeen)} transactions.`
            : `${count(t.signaturesSeen)} transactions on Solana mainnet.`;
  const held = t.holdingsUsd !== null ? `Holds ${usd(t.holdingsUsd)} in tokens on Solana mainnet (Coingecko).` : null;
  const pnl =
    t.realizedPnlUsd !== null
      ? `Realized profit and loss on Solana: ${signedUsd(t.realizedPnlUsd)}${t.tokensTraded !== null ? ` across ${count(t.tokensTraded)} tokens` : ""} (Coingecko).`
      : null;
  if (t.party === "seller") {
    if (seen) out.push(seen);
    if (t.funder) out.push(`Its first SOL came from ${short(t.funder)}.`);
    if (pnl) out.push(pnl);
    if (held) out.push(held);
  } else {
    if (held) out.push(held);
    const usdc = t.topHoldings.find((h) => h.mint === USDC_MINT);
    if (usdc) out.push(`Holds ${usdc.amount !== null ? `${amount(usdc.amount)} USDC` : "USDC"} on Solana mainnet, worth ${usd(usdc.valueUsd)}.`);
    else if (t.holdingsUsd !== null && t.topHoldings.length < HOLDINGS_PAGE) out.push("Holds no USDC worth 1 USD or more on Solana mainnet.");
    else if (t.holdingsUsd !== null) out.push(`USDC is not among its ${HOLDINGS_PAGE} largest holdings on Solana mainnet.`);
    if (seen) out.push(seen);
    if (out.length < 3 && pnl) out.push(pnl);
  }
  return out.slice(0, 4);
}

/**
 * Mainnet facts about one wallet. Throws for an address that is not a Solana address or a party that
 * is not seller or buyer, and with the abort reason when `signal` aborts; every data gap becomes a note.
 */
export async function checkTrader(wallet: string, opts: TraderCheckOptions = {}): Promise<TraderCheck> {
  const party: TraderParty = opts.party ?? "seller";
  if (party !== "seller" && party !== "buyer") throw new Error('The party must be "seller" or "buyer".');
  const address = typeof wallet === "string" ? wallet.trim() : "";
  if (!isAddress(address)) throw new Error("That is not a Solana address.");
  const cfg = opts.config ?? loadConfig();
  const run = new Run(opts.onEvent, opts.signal);
  run.checkStopped();
  const cg = new Coingecko(cfg, run);
  const rpc = new SolanaRpc(cfg, run);
  const replay = cfg.mode === "replay";
  const notes: string[] = [];

  run.step("wallet", "Read the wallet from Coingecko and Solana", "start", short(address));
  const [tr, recent, bal, pnl] = await Promise.all([
    replay ? Promise.resolve(null) : traceWallet(rpc, address),
    replay ? Promise.resolve(null) : rpc.getSignatures(address, 5),
    cg.get(`/onchain/wallets/${address}/balances`, { networks: "solana", per_page: HOLDINGS_PAGE, value_usd_min: 1, sort: "value_usd_desc" }).catch((e) => e as Error),
    cg.get(`/onchain/wallets/${address}/pnl`, { networks: "solana", per_page: 1 }).catch((e) => e as Error),
  ]);
  run.checkStopped();
  if (replay) notes.push("Solana is not called in replay mode, so the wallet's age, funder and recent transactions were not checked.");

  let trace: WalletTrace | null = null;
  if (tr) {
    if (tr.error) notes.push(`Solana RPC: ${tr.error}.`);
    else trace = tr;
  }
  const recentTx = (recent?.result ?? []).slice(0, 5).map((x) => ({ signature: x.signature, at: typeof x.blockTime === "number" ? new Date(x.blockTime * 1000).toISOString() : null, url: solscanTx(x.signature) }));

  // Holdings
  let holdingsUsd: number | null = null;
  let topHoldings: TraderCheck["topHoldings"] = [];
  let rows: any[] = [];
  let balRead = false;
  if (bal instanceof Error) {
    if (isEmpty(bal, replay)) {
      balRead = true;
      holdingsUsd = 0;
    } else notes.push(`Holdings not available: ${bal.message}`);
  } else {
    balRead = true;
    const a = bal.data?.data?.attributes ?? {};
    rows = Array.isArray(a.balances) ? a.balances : [];
    holdingsUsd = f(a.total_value_usd) ?? (rows.length ? null : 0);
    topHoldings = rows.slice(0, HOLDINGS_PAGE).map((b) => ({ mint: String(b?.address ?? ""), symbol: holdingName(b), amount: f(b?.balance), valueUsd: f(b?.value_usd) ?? 0 }));
  }

  // Profit and loss
  let realizedPnlUsd: number | null = null;
  let unrealizedPnlUsd: number | null = null;
  let tokensTraded: number | null = null;
  let pnlRead = false;
  if (pnl instanceof Error) {
    if (isEmpty(pnl, replay)) pnlRead = true;
    else notes.push(`Profit and loss not available: ${pnl.message}`);
  } else {
    pnlRead = true;
    const a = pnl.data?.data?.attributes ?? {};
    realizedPnlUsd = f(a.total_realized_pnl_usd);
    unrealizedPnlUsd = f(a.total_unrealized_pnl_usd);
    tokensTraded = f(a.total_tokens);
  }

  const cgHistory = (holdingsUsd ?? 0) > 0 || topHoldings.length > 0 || (tokensTraded ?? 0) > 0 || (realizedPnlUsd ?? 0) !== 0 || (unrealizedPnlUsd ?? 0) !== 0;
  const chainHistory = (trace?.signaturesSeen ?? 0) > 0;
  const found = cgHistory || chainHistory;
  if (!found) {
    // Only an answer that came back empty says "no history"; a read that failed says nothing either way.
    if (balRead || pnlRead) notes.push(NO_MAINNET_HISTORY_NOTE);
    else notes.push("Coingecko's wallet data could not be read, so this wallet's mainnet history is unknown.");
  }
  run.step("wallet", "Read the wallet from Coingecko and Solana", found ? "done" : "warn", found ? (holdingsUsd !== null ? usd(holdingsUsd) : undefined) : "no mainnet history");

  // Long-tail holdings: is what it holds really traded?
  const longTail: TraderCheck["longTail"] = rows
    .filter((b) => {
      const mint = String(b?.address ?? "");
      const reserve = f(b?.total_reserve_in_usd);
      return isAddress(mint) && b?.token_type !== "native" && !MAJOR_MINTS.has(mint) && (reserve === null || reserve < LONG_TAIL_MAX_RESERVE);
    })
    .slice(0, LONG_TAIL_CHECKS)
    .map((b) => ({ mint: String(b.address), symbol: String(b?.symbol ?? "?"), valueUsd: f(b?.value_usd) ?? 0, verdict: null, verdictLabel: null, realShare: null, topFinding: null, reportUrl: `/t/${String(b.address)}` }));
  if (longTail.length) {
    run.step("long-tail", "Check who really trades what it holds", "start", longTail.map((h) => h.symbol).join(", "));
    await Promise.all(
      longTail.map(async (h) => {
        try {
          const r = await analyzeToken(h.mint, { depth: "quick", config: cfg, signal: run.signal });
          for (const c of r.calls) {
            const { id: _id, ...rest } = c;
            run.addCall(rest);
          }
          if (r.data.recordedAt) run.noteRecordedAt(r.data.recordedAt);
          h.verdict = r.verdict.level;
          h.verdictLabel = r.verdict.label;
          h.realShare = r.tape.trades ? r.tape.realShare : null;
          const top = r.findings.find((x) => x.severity === "high" || x.severity === "medium");
          h.topFinding = top ? renderSlots(top.title, r.facts) : null;
        } catch (e) {
          run.checkStopped();
          // Replayed data lacks most tokens: that says nothing about the token itself.
          const missing = replay && (e instanceof NotFound || (e instanceof CgError && e.status === 404));
          h.error = missing ? "Not in Undertow's recorded Coingecko data (replay mode), so it was not checked." : (e as Error).message;
        }
      }),
    );
    run.step("long-tail", "Check who really trades what it holds", "done");
  }

  const result: Omit<TraderCheck, "points"> = {
    address,
    party,
    found,
    link: solscanAccount(address),
    firstSeenAt: trace?.firstSeenAt ?? null,
    signaturesSeen: trace ? trace.signaturesSeen : null,
    moreThanLimit: trace?.moreThanLimit ?? false,
    funder: trace?.funder ?? null,
    recentTx,
    holdingsUsd,
    topHoldings,
    realizedPnlUsd,
    unrealizedPnlUsd,
    tokensTraded,
    longTail,
    notes,
    calls: run.calls,
    dataMode: replay ? "replay" : "live",
    recordedAt: run.recordedAt,
    checkedAt: new Date().toISOString(),
    attribution: TRADER_ATTRIBUTION,
  };
  return { ...result, points: traderPoints(result) };
}
