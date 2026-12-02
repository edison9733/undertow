// Reads the trade tape: every swap of the token Coingecko reports, grouped by the wallet that sent it.
// Pure functions, no network: easy to test with recorded or made-up rows.

import { RULES } from "./config";
import type { Behaviour, TapeSample, TapeSummary, TradeRow, WalletTape } from "./types";

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : 0;
};
const numOrNull = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
};

/** Turn Coingecko trade objects (data[].attributes) into TradeRows for one token. */
export function parseTrades(raw: any[], mint: string): TradeRow[] {
  const out: TradeRow[] = [];
  for (const item of raw ?? []) {
    const a = item?.attributes ?? item;
    if (!a?.tx_hash || !a?.tx_from_address) continue;
    let side: "buy" | "sell";
    if (a.to_token_address === mint) side = "buy";
    else if (a.from_token_address === mint) side = "sell";
    else side = a.kind === "sell" ? "sell" : "buy";
    const tokenAmount = side === "buy" ? num(a.to_token_amount) : num(a.from_token_amount);
    const priceUsd = side === "buy" ? numOrNull(a.price_to_in_usd) : numOrNull(a.price_from_in_usd);
    const at = String(a.block_timestamp);
    out.push({
      tx: String(a.tx_hash),
      wallet: String(a.tx_from_address),
      side,
      usd: num(a.volume_in_usd),
      tokenAmount,
      at,
      ts: Math.floor(Date.parse(at) / 1000),
      block: Math.trunc(num(a.block_number)),
      pool: a.pool_address ?? null,
      dex: a.pool_dex ?? null,
      priceUsd,
    });
  }
  // newest first, drop exact duplicates (same tx, wallet, side, amount) that can appear across pages
  const seen = new Set<string>();
  return out
    .sort((x, y) => y.ts - x.ts || y.block - x.block)
    .filter((t) => {
      const k = `${t.tx}|${t.wallet}|${t.side}|${t.tokenAmount}|${t.usd}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}

function median(xs: number[]): number | null {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  const hi = s[m];
  if (hi === undefined) return null; // no values
  const lo = s[m - 1];
  return s.length % 2 || lo === undefined ? hi : (lo + hi) / 2;
}

export function classify(w: Omit<WalletTape, "behaviour" | "behaviourWhy">): { behaviour: Behaviour; why: string } {
  const fast = w.trades >= RULES.botMinTrades && w.medianGapSec !== null && w.medianGapSec <= RULES.botMaxMedianGapSec;
  if (fast) return { behaviour: "bot", why: `${w.trades} trades, a median of ${Math.round(w.medianGapSec ?? 0)} s apart` };
  if (w.dustTrades >= RULES.botMinDust) return { behaviour: "bot", why: `${w.dustTrades} trades under $${RULES.dustUsd}` };
  if (w.flipBlocks >= 1)
    return { behaviour: "churn", why: `bought and sold in the same block ${w.flipBlocks === 1 ? "once" : `${w.flipBlocks} times`}` };
  const balanced =
    w.buys >= 1 && w.sells >= 1 && w.trades >= RULES.churnMinTrades && Math.abs(w.netUsd) <= RULES.churnMaxNetRatio * w.grossUsd;
  if (balanced) return { behaviour: "churn", why: `bought and sold back: net ${Math.round((Math.abs(w.netUsd) / w.grossUsd) * 100)}% of what it traded` };
  return { behaviour: "directional", why: w.netUsd >= 0 ? "net buyer" : "net seller" };
}

/** Group trades by wallet and work out the volume split. `trades` must be one token's rows. */
export function summarizeTape(
  trades: TradeRow[],
  opts: { pagesRead: number; reachedEnd: boolean; samples?: TapeSample[] },
): { summary: TapeSummary; wallets: WalletTape[] } {
  const byWallet = new Map<string, TradeRow[]>();
  for (const t of trades) {
    const list = byWallet.get(t.wallet);
    if (list) list.push(t);
    else byWallet.set(t.wallet, [t]);
  }
  const txCount = new Map<string, number>();
  for (const t of trades) txCount.set(t.tx, (txCount.get(t.tx) ?? 0) + 1);

  const wallets: WalletTape[] = [];
  for (const [address, rows] of byWallet) {
    let buyUsd = 0,
      sellUsd = 0,
      buys = 0,
      sells = 0,
      tokenNet = 0,
      dust = 0;
    const blocks = new Map<number, { b: boolean; s: boolean }>();
    for (const r of rows) {
      if (r.side === "buy") {
        buys++;
        buyUsd += r.usd;
        tokenNet += r.tokenAmount;
      } else {
        sells++;
        sellUsd += r.usd;
        tokenNet -= r.tokenAmount;
      }
      if (r.usd < RULES.dustUsd) dust++;
      const bl = blocks.get(r.block) ?? { b: false, s: false };
      if (r.side === "buy") bl.b = true;
      else bl.s = true;
      blocks.set(r.block, bl);
    }
    const tsAsc = rows.map((r) => r.ts).sort((a, b) => a - b);
    const firstTs = tsAsc[0];
    const lastTs = tsAsc[tsAsc.length - 1];
    if (firstTs === undefined || lastTs === undefined) continue; // byWallet holds no empty lists
    const gaps = tsAsc.flatMap((t, i) => {
      const prev = tsAsc[i - 1];
      return prev === undefined ? [] : [t - prev];
    });
    const flipBlocks = [...blocks.values()].filter((b) => b.b && b.s).length;
    const base = {
      address,
      trades: rows.length,
      buys,
      sells,
      buyUsd,
      sellUsd,
      grossUsd: buyUsd + sellUsd,
      netUsd: buyUsd - sellUsd,
      tokenNet,
      firstAt: new Date(firstTs * 1000).toISOString(),
      lastAt: new Date(lastTs * 1000).toISOString(),
      medianGapSec: median(gaps),
      dustTrades: dust,
      flipBlocks,
      tradeRefs: rows.slice(0, 25),
    };
    const { behaviour, why } = classify(base);
    wallets.push({ ...base, behaviour, behaviourWhy: why });
  }
  wallets.sort((a, b) => b.grossUsd - a.grossUsd);

  const volumeUsd = wallets.reduce((s, w) => s + w.grossUsd, 0);
  const sum = (b: Behaviour) => wallets.filter((w) => w.behaviour === b).reduce((s, w) => s + w.grossUsd, 0);
  const realUsd = sum("directional");
  const botUsd = sum("bot");
  const churnUsd = sum("churn");
  const share = (x: number) => (volumeUsd > 0 ? x / volumeUsd : 0);
  const tsAll = trades.map((t) => t.ts);
  const minTs = tsAll.length ? Math.min(...tsAll) : 0;
  const maxTs = tsAll.length ? Math.max(...tsAll) : 0;

  const samples = opts.samples ?? [];
  const extra = samples.filter((s) => s.label !== "latest" && s.trades > 0);
  const coverage: TapeSummary["coverage"] = opts.reachedEnd ? "whole-day" : extra.length ? "sampled" : "latest";
  const spanMin = (s: TapeSample) => Math.max((Date.parse(s.to) - Date.parse(s.from)) / 60000, 1 / 60);
  const minutes =
    coverage === "sampled" ? samples.filter((s) => s.trades > 0).reduce((m, s) => m + spanMin(s), 0) : Math.max((maxTs - minTs) / 60, 1 / 60);

  const summary: TapeSummary = {
    // No trades, no window: empty, never 1970-01-01 (which a reader, or a liquidity age, would take at face value).
    from: tsAll.length ? new Date(minTs * 1000).toISOString() : "",
    to: tsAll.length ? new Date(maxTs * 1000).toISOString() : "",
    minutes,
    coverage,
    samples,
    trades: trades.length,
    wallets: wallets.length,
    volumeUsd,
    buyUsd: wallets.reduce((s, w) => s + w.buyUsd, 0),
    sellUsd: wallets.reduce((s, w) => s + w.sellUsd, 0),
    dustTrades: trades.filter((t) => t.usd < RULES.dustUsd).length,
    flipBlocks: wallets.reduce((s, w) => s + w.flipBlocks, 0),
    multiSwapTxs: [...txCount.values()].filter((n) => n > 1).length,
    realUsd,
    botUsd,
    churnUsd,
    realShare: share(realUsd),
    botShare: share(botUsd),
    churnShare: share(churnUsd),
    realNetUsd: wallets.filter((w) => w.behaviour === "directional").reduce((s, w) => s + w.netUsd, 0),
    top5Share: share(wallets.slice(0, 5).reduce((s, w) => s + w.grossUsd, 0)),
    botWallets: wallets.filter((w) => w.behaviour === "bot").length,
    churnWallets: wallets.filter((w) => w.behaviour === "churn").length,
    realWallets: wallets.filter((w) => w.behaviour === "directional").length,
    pagesRead: opts.pagesRead,
    reachedEnd: opts.reachedEnd,
  };
  return { summary, wallets };
}

/** Same-block buy and sell pairs by one wallet: the plainest sign of churn, with both receipts. */
export function flipPairs(trades: TradeRow[], limit = 6): Array<{ buy: TradeRow; sell: TradeRow }> {
  const key = (t: TradeRow) => `${t.wallet}|${t.block}`;
  const groups = new Map<string, TradeRow[]>();
  for (const t of trades) {
    const k = key(t);
    const g = groups.get(k);
    if (g) g.push(t);
    else groups.set(k, [t]);
  }
  const out: Array<{ buy: TradeRow; sell: TradeRow }> = [];
  for (const g of groups.values()) {
    const buy = g.find((t) => t.side === "buy");
    const sell = g.find((t) => t.side === "sell");
    if (buy && sell) out.push({ buy, sell });
  }
  out.sort((a, b) => b.buy.usd + b.sell.usd - (a.buy.usd + a.sell.usd));
  return out.slice(0, limit);
}
