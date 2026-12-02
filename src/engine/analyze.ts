// The agent run: find the token, read its trade tape and safety data from Coingecko, sort the wallets,
// look up their histories, trace brand-new wallets and check receipts on Solana, then decide.
// Every step reports progress, so the web page and the terminal can show the agent working.

import { CgError, Coingecko } from "./cg";
import { loadConfig, RULES, type EngineConfig } from "./config";
import { resolveToken, NotFound } from "./resolve";
import { Run } from "./run";
import { SolanaRpc, traceWallet, verifyReceipts } from "./solana";
import { flipPairs, parseTrades, summarizeTape } from "./tape";
import { buildFindings } from "./findings";
import { writeBrief } from "./brief";
import type {
  HolderInsight,
  HolderRow,
  LiquidityInsight,
  Report,
  RunEvent,
  SafetySnapshot,
  TapeSample,
  TokenSnapshot,
  TradeRow,
  WalletHistory,
  WalletLabel,
  WalletProfile,
  WalletTape,
} from "./types";

export { NotFound };

/** Back to Coingecko's trade shape, so samples and pages go through one parser and one de-duplication. */
function toRaw(t: TradeRow, mint: string) {
  const other = "other";
  return {
    attributes: {
      tx_hash: t.tx,
      tx_from_address: t.wallet,
      kind: t.side,
      from_token_address: t.side === "sell" ? mint : other,
      to_token_address: t.side === "buy" ? mint : other,
      from_token_amount: t.side === "sell" ? String(t.tokenAmount) : "0",
      to_token_amount: t.side === "buy" ? String(t.tokenAmount) : "0",
      price_from_in_usd: t.side === "sell" ? t.priceUsd : null,
      price_to_in_usd: t.side === "buy" ? t.priceUsd : null,
      volume_in_usd: String(t.usd),
      block_timestamp: t.at,
      block_number: t.block,
      pool_address: t.pool,
      pool_dex: t.dex,
    },
  };
}

export interface AnalyzeOptions {
  depth?: "full" | "quick";
  sampleHours?: number[]; // full depth: earlier 30-minute samples (default 6, 12 and 18 h before the newest trade)
  pages?: number; // pages of 300 latest trades to read (default 1)
  /**
   * Read the tape as an earlier check read it: give the time of the newest trade it read (a fact
   * check's volume.to). The latest 300 trades up to then come from the trades/range endpoint, and the
   * samples are anchored to that time, so the same trades are read again (the goods check uses this
   * to test a delivered real-volume share against the very trades it was measured on).
   */
  asOf?: string;
  verify?: boolean; // check receipts on Solana (full: yes)
  trace?: boolean; // trace brand-new wallets on Solana (full: yes)
  brief?: boolean; // write the brief (full: yes)
  onEvent?: (e: RunEvent) => void;
  config?: EngineConfig;
  /** Abort to stop the run: no new requests start, requests in flight are cancelled, and analyzeToken rejects with the abort reason. */
  signal?: AbortSignal;
}

const f = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
};

function tokenSnapshot(mint: string, resp: any): TokenSnapshot {
  const a = resp?.data?.attributes ?? {};
  const pools: any[] = resp?.included ?? [];
  const topRel: any[] = resp?.data?.relationships?.top_pools?.data ?? [];
  const firstId: string | undefined = topRel[0]?.id;
  const top = pools.find((p) => p.id === firstId) ?? pools[0];
  return {
    mint,
    name: a.name ?? "Unknown token",
    symbol: a.symbol ?? "?",
    decimals: f(a.decimals),
    imageUrl: a.image_url && a.image_url !== "missing.png" ? a.image_url : null,
    priceUsd: f(a.price_usd),
    fdvUsd: f(a.fdv_usd),
    marketCapUsd: f(a.market_cap_usd),
    reserveUsd: f(a.total_reserve_in_usd),
    volume24hUsd: f(a.volume_usd?.h24),
    coingeckoCoinId: a.coingecko_coin_id ?? null,
    topPool: top
      ? { address: top.attributes?.address ?? String(top.id).replace(/^solana_/, ""), dex: top.relationships?.dex?.data?.id ?? null, name: top.attributes?.name ?? null }
      : null,
    pools: topRel.map((p) => String(p.id).replace(/^solana_/, "")),
    launchpad: a.launchpad_details?.graduation_percentage !== undefined ? "launchpad" : null,
    categories: [],
    tokenizedAsset: false,
  };
}

const TOKENIZED = /tokeni[sz]ed|real[- ]world|\brwa\b|xstock/i;

function safetySnapshot(info: any): SafetySnapshot {
  const a = info?.data?.attributes ?? {};
  const s = (v: unknown) => (v === null || v === undefined ? null : String(v));
  return {
    gtScore: f(a.gt_score),
    mintAuthority: s(a.mint_authority),
    freezeAuthority: s(a.freeze_authority),
    honeypot: s(a.is_honeypot),
    verified: typeof a.gt_verified === "boolean" ? a.gt_verified : null,
  };
}

function holderRows(resp: any): HolderRow[] {
  const list: any[] = resp?.data?.attributes?.holders ?? [];
  return list.map((h) => ({
    rank: Number(h.rank),
    address: String(h.address),
    label: h.label ?? null,
    pct: f(h.percentage) ?? 0,
    valueUsd: f(h.value),
    buyCount: h.total_buy_count === undefined || h.total_buy_count === null ? null : Number(h.total_buy_count),
    sellCount: h.total_sell_count === undefined || h.total_sell_count === null ? null : Number(h.total_sell_count),
    avgBuyPriceUsd: f(h.average_buy_price_usd),
    realizedPnlUsd: f(h.realized_pnl_usd),
    unrealizedPnlUsd: f(h.unrealized_pnl_usd),
  }));
}

function chooseWallets(wallets: WalletTape[], n: number): WalletTape[] {
  if (n <= 0) return [];
  const picked = new Map<string, WalletTape>();
  for (const w of wallets.slice(0, Math.min(7, n))) picked.set(w.address, w);
  const buyers = [...wallets].filter((w) => w.netUsd > 0).sort((a, b) => b.netUsd - a.netUsd).slice(0, 3);
  const sellers = [...wallets].filter((w) => w.netUsd < 0).sort((a, b) => a.netUsd - b.netUsd).slice(0, 3);
  for (const w of [...buyers, ...sellers]) if (picked.size < n) picked.set(w.address, w);
  return [...picked.values()];
}

/** A selective, profitable trader acting like a person here: not a bot, not round-tripping, not market-maker sized. */
export function isProven(history: WalletHistory | null, tape: WalletTape): boolean {
  if (!history || history.tokensTraded === null || history.realizedPnlUsd === null) return false;
  const r = history.realizedPnlUsd;
  const n = history.tokensTraded;
  return (
    tape.behaviour === "directional" &&
    r >= RULES.provenMinRealizedUsd &&
    r < RULES.marketMakerMinRealizedUsd &&
    n >= RULES.provenMinTokens &&
    n < RULES.everythingMinTokens
  );
}

function labelsFor(tape: WalletTape, history: WalletHistory | null, holder: HolderRow | null): WalletLabel[] {
  const out: WalletLabel[] = [];
  if (tape.behaviour === "bot") out.push("bot");
  if (tape.behaviour === "churn") out.push("round-trip");
  if (history?.tokensTraded !== null && history?.tokensTraded !== undefined) {
    const r = history.realizedPnlUsd ?? 0;
    if (isProven(history, tape)) out.push("proven-trader");
    if (r <= RULES.losingMaxRealizedUsd) out.push("losing-trader");
    if (history.tokensTraded <= RULES.newWalletMaxTokens) out.push("new-wallet");
    if (history.tokensTraded >= RULES.everythingMinTokens || r >= RULES.marketMakerMinRealizedUsd) out.push("trades-everything");
  }
  if (holder) out.push("top-holder");
  if (holder && holder.buyCount === 0 && holder.pct >= RULES.gotWithoutBuyingMinPct) out.push("got-without-buying");
  if (tape.behaviour === "directional" && tape.netUsd >= RULES.netFlowUsd) out.push("net-buyer");
  if (tape.behaviour === "directional" && tape.netUsd <= -RULES.netFlowUsd) out.push("net-seller");
  return out;
}

export async function analyzeToken(query: string, opts: AnalyzeOptions = {}): Promise<Report> {
  const cfg = opts.config ?? loadConfig();
  const depth = opts.depth ?? "full";
  const full = depth === "full";
  const pages = Math.max(1, Math.min(opts.pages ?? 1, 6));
  const doVerify = opts.verify ?? full;
  const doTrace = opts.trace ?? full;
  const doBrief = opts.brief ?? full;
  const run = new Run(opts.onEvent, opts.signal);
  run.checkStopped();
  const cg = new Coingecko(cfg, run);
  const rpc = new SolanaRpc(cfg, run);
  if (cfg.mode === "replay") run.note("No Coingecko key is set, so this run replays recorded Coingecko responses. Times shown are when they were recorded.");

  // 1. Find the token
  run.step("resolve", "Find the token", "start", query);
  const resolved = await resolveToken(cg, query);
  const mint = resolved.mint;
  const token = tokenSnapshot(mint, resolved.tokenResp);
  run.step("resolve", "Find the token", "done", `${token.name} (${token.symbol})`);
  run.checkStopped();

  // 2. Market, safety and the trade tape, in parallel
  run.step("tape", "Read the trade tape", "start", full ? "latest trades plus samples from across the day" : "latest 300 trades");
  const infoP = cg.get(`/onchain/networks/solana/tokens/${mint}/info`).catch((e) => e as Error);
  const holdersP = cg
    .get(`/onchain/networks/solana/tokens/${mint}/top_holders`, { holders: 40, include_pnl_details: true })
    .catch((e) => e as Error);
  const chartP = full
    ? cg.get(`/onchain/networks/solana/tokens/${mint}/holders_chart`, { days: 7 }).catch((e) => e as Error)
    : Promise.resolve(null);

  const rawTrades: any[] = [];
  let cursor: string | undefined;
  let pagesRead = 0;
  let reachedEnd = false;
  const tradeCallIds: string[] = [];
  const asOfMs = opts.asOf ? Date.parse(opts.asOf) : NaN;
  const asOf = Number.isFinite(asOfMs) ? Math.floor(asOfMs / 1000) : null;
  if (asOf !== null) {
    // The range endpoint answers newest first, 300 a page: the latest 300 trades up to `asOf`.
    try {
      const r = await cg.get(`/onchain/networks/solana/tokens/${mint}/trades/range`, { from: asOf - 86_400, to: asOf, per_page: 300 });
      tradeCallIds.push(r.callId);
      pagesRead = 1;
      const rows = r.data?.data ?? [];
      rawTrades.push(...rows);
      reachedEnd = rows.length < 300;
    } catch (e) {
      run.note(`The trades up to ${opts.asOf} could not be read: ${(e as Error).message}`);
    }
  }
  for (let i = 0; asOf === null && i < pages; i++) {
    try {
      const r = await cg.get(`/onchain/networks/solana/tokens/${mint}/trades`, {
        per_page: 300,
        trading_period: "1d",
        cursor,
      });
      tradeCallIds.push(r.callId);
      pagesRead++;
      rawTrades.push(...(r.data?.data ?? []));
      cursor = r.data?.meta?.next_cursor ?? undefined;
      if (!cursor || (r.data?.data ?? []).length < 300) {
        reachedEnd = true;
        break;
      }
    } catch (e) {
      if (i === 0) {
        // token-level trades need a paid plan; fall back to the top pool's trades (Demo works)
        if (token.topPool) {
          try {
            const r = await cg.get(`/onchain/networks/solana/pools/${token.topPool.address}/trades`);
            tradeCallIds.push(r.callId);
            pagesRead = 1;
            rawTrades.push(...(r.data?.data ?? []));
            run.note("Token-level trades were not available, so the tape comes from the top pool only.");
            reachedEnd = (r.data?.data ?? []).length < 300;
          } catch {
            run.note("The trade tape could not be read.");
          }
        }
      } else run.note(`Stopped reading trades after page ${i}: ${(e as Error).message}`);
      break;
    }
  }
  const latest = parseTrades(rawTrades, mint);
  const newest = latest[0];
  const oldest = latest[latest.length - 1];
  const samples: TapeSample[] =
    newest && oldest
      ? [{ label: "latest", from: oldest.at, to: newest.at, trades: latest.length, callId: tradeCallIds[0] ?? null }]
      : [];

  // For a busy token the latest trades cover only minutes. Sample three more 30-minute windows
  // across the day (Analyst trades/range endpoint), anchored to the newest trade so replays match.
  // Quick checks sample too, so the scan, the guard and the full report read the tape the same way.
  const anchor = newest ? Math.floor((asOf ?? newest.ts) / 60) * 60 : null;
  const sampleHours = !reachedEnd && anchor !== null ? (opts.sampleHours ?? [6, 12, 18]) : [];
  const sampled = await Promise.all(
    // anchor is null only when there are no trades, and then sampleHours is empty too.
    (anchor === null ? [] : sampleHours.map(async (h) => {
      const to = anchor - h * 3600;
      const from = to - 1800;
      try {
        const r = await cg.get(`/onchain/networks/solana/tokens/${mint}/trades/range`, { from, to, per_page: 300 });
        tradeCallIds.push(r.callId);
        const rows = parseTrades(r.data?.data ?? [], mint);
        return { rows, sample: { label: `${h} h earlier`, from: rows[rows.length - 1]?.at ?? new Date(from * 1000).toISOString(), to: rows[0]?.at ?? new Date(to * 1000).toISOString(), trades: rows.length, callId: r.callId } };
      } catch (e) {
        run.note(`The ${h} h earlier sample could not be read: ${(e as Error).message}`);
        return { rows: [] as TradeRow[], sample: { label: `${h} h earlier`, from: new Date(from * 1000).toISOString(), to: new Date(to * 1000).toISOString(), trades: 0, callId: null } };
      }
    })),
  );
  run.checkStopped();
  for (const s of sampled) samples.push(s.sample);
  const trades = parseTrades(
    [...rawTrades, ...sampled.flatMap((s) => s.rows.map((t) => toRaw(t, mint)))],
    mint,
  );
  const { summary: tape, wallets: tapeWallets } = summarizeTape(trades, { pagesRead, reachedEnd, samples });
  run.step(
    "tape",
    "Read the trade tape",
    trades.length ? "done" : "warn",
    trades.length ? `${tape.trades} trades by ${tape.wallets} wallets` : "no trades in the last 24 hours",
  );

  const info = await infoP;
  const safety: SafetySnapshot =
    info instanceof Error
      ? { gtScore: null, mintAuthority: null, freezeAuthority: null, honeypot: null, verified: null }
      : safetySnapshot(info.data);
  const infoCallId = info instanceof Error ? null : info.callId;
  if (info instanceof Error) run.note(`Token safety data unavailable: ${info.message}`);
  const infoAttrs = info instanceof Error ? {} : (info.data?.data?.attributes ?? {});
  const cats: string[] = [...((infoAttrs as any).categories ?? []), ...((infoAttrs as any).gt_category_ids ?? [])].map(String);
  token.categories = [...new Set(cats)];
  token.tokenizedAsset = cats.some((c) => TOKENIZED.test(c)) || TOKENIZED.test(String(token.coingeckoCoinId ?? ""));

  // 3. Sort the wallets
  run.step("sort", "Sort wallets: bots, round-trips, real traders", "start");
  run.step(
    "sort",
    "Sort wallets: bots, round-trips, real traders",
    "done",
    `${tape.botWallets} bots, ${tape.churnWallets} round-trip, ${tape.realWallets} real`,
  );

  // 4. Holders
  const holdersRes = await holdersP;
  const chartRes = await chartP;
  const rows = holdersRes instanceof Error ? [] : holderRows(holdersRes.data);
  const poolSet = new Set(token.pools);
  const people = rows.filter((h) => !poolSet.has(h.address) && !h.label);
  const gotWithoutBuying = people.filter((h) => h.buyCount === 0 && h.pct >= RULES.gotWithoutBuyingMinPct);
  const bigUnrealized = people.filter((h) => (h.unrealizedPnlUsd ?? 0) >= RULES.bigUnrealizedUsd);
  const dist = (infoAttrs as any)?.holders?.distribution_percentage ?? {};
  let change7d: number | null = null;
  if (chartRes && !(chartRes instanceof Error)) {
    const list: any[] = chartRes.data?.data?.attributes?.token_holders_list ?? [];
    if (list.length >= 2) {
      const first = f(list[0]?.[1]);
      const last = f(list[list.length - 1]?.[1]);
      if (first && last !== null) change7d = (last - first) / first;
    }
  }
  const holders: HolderInsight = {
    available: !(holdersRes instanceof Error),
    callId: holdersRes instanceof Error ? null : holdersRes.callId,
    top10Pct: f(dist.top_10),
    devHoldingPct: f((infoAttrs as any)?.developer_holding_percentage),
    holdersCount: f((infoAttrs as any)?.holders?.count),
    holdersChange7dPct: change7d,
    rows,
    gotWithoutBuying,
    gotWithoutBuyingPct: gotWithoutBuying.reduce((s, h) => s + h.pct, 0),
    bigUnrealized,
    error: holdersRes instanceof Error ? holdersRes.message : undefined,
  };
  if (holdersRes instanceof Error) run.note(`Top holders unavailable: ${holdersRes.message}`);
  const holderByAddr = new Map(rows.map((h) => [h.address, h]));

  // 5. Wallet histories (Coingecko wallet PnL, Solana)
  run.checkStopped();
  const chosen = chooseWallets(tapeWallets, full ? RULES.profileWallets : 0);
  const histories = new Map<string, WalletHistory>();
  if (chosen.length) {
    run.step("history", "Look up wallet histories", "start", `${chosen.length} wallets`);
    await Promise.all(
      chosen.map(async (w) => {
        try {
          const r = await cg.get(`/onchain/wallets/${w.address}/pnl`, { networks: "solana", per_page: 1 });
          const a = r.data?.data?.attributes ?? {};
          histories.set(w.address, {
            realizedPnlUsd: f(a.total_realized_pnl_usd),
            unrealizedPnlUsd: f(a.total_unrealized_pnl_usd),
            tokensTraded: f(a.total_tokens),
            callId: r.callId,
          });
        } catch (e) {
          histories.set(w.address, { realizedPnlUsd: null, unrealizedPnlUsd: null, tokensTraded: null, callId: null, error: (e as Error).message });
        }
      }),
    );
    const tokensOf = (w: WalletTape) => histories.get(w.address)?.tokensTraded ?? null;
    const proven = chosen.filter((w) => isProven(histories.get(w.address) ?? null, w)).length;
    const fresh = chosen.filter((w) => (tokensOf(w) ?? 99) <= RULES.newWalletMaxTokens).length;
    const pros = chosen.filter((w) => (tokensOf(w) ?? 0) >= RULES.everythingMinTokens || (histories.get(w.address)?.realizedPnlUsd ?? 0) >= RULES.marketMakerMinRealizedUsd).length;
    const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
    run.step(
      "history",
      "Look up wallet histories",
      "done",
      `${n(proven, "proven trader", "proven traders")}, ${n(pros, "market maker", "market makers")}, ${n(fresh, "new wallet", "new wallets")}`,
    );
  }

  let profiles: WalletProfile[] = chosen.map((w) => {
    const history = histories.get(w.address) ?? null;
    const holder = holderByAddr.get(w.address) ?? null;
    return { address: w.address, tape: w, history, trace: null, holder, labels: labelsFor(w, history, holder), summary: "" };
  });

  // 6. Liquidity events (Coingecko covers PumpSwap and Meteora DAMM v2 on Solana)
  const liq: LiquidityInsight = { supported: false, pool: token.topPool?.address ?? null, dex: token.topPool?.dex ?? null, events: [], removes24hUsd: 0, adds24hUsd: 0, callId: null };
  if (full && token.topPool && (token.topPool.dex === "pumpswap" || token.topPool.dex === "meteora-damm-v2")) {
    liq.supported = true;
    try {
      const r = await cg.get(`/onchain/networks/solana/pools/${token.topPool.address}/liquidity_events`, { per_page: 50 });
      liq.callId = r.callId;
      const nowTs = tape.to ? Date.parse(tape.to) / 1000 : Date.now() / 1000;
      for (const e of (r.data?.data ?? []) as any[]) {
        const a = e.attributes ?? {};
        const ev = { tx: a.tx_hash, wallet: a.tx_from_address, kind: a.kind === "remove" ? "remove" : "add", usd: f(a.volume_in_usd) ?? 0, at: a.block_timestamp } as const;
        liq.events.push(ev);
        const age = nowTs - Date.parse(ev.at) / 1000;
        if (age <= 86400) {
          if (ev.kind === "remove") liq.removes24hUsd += ev.usd;
          else liq.adds24hUsd += ev.usd;
        }
      }
    } catch (e) {
      liq.error = (e as Error).message;
    }
  }

  // 7. Trace brand-new wallets on Solana: when did they appear, and who funded them?
  run.checkStopped();
  if (doTrace && cfg.mode !== "replay") {
    const fresh = profiles
      .filter((p) => p.labels.includes("new-wallet") || (p.history?.tokensTraded === null && p.tape.netUsd > 0))
      .slice(0, RULES.traceWallets);
    if (fresh.length) {
      run.step("trace", "Trace new wallets on Solana", "start", `${fresh.length} wallets`);
      const traces = await Promise.all(fresh.map((p) => traceWallet(rpc, p.address).then((t) => [p.address, t] as const)));
      const map = new Map(traces);
      profiles = profiles.map((p) => (map.has(p.address) ? { ...p, trace: map.get(p.address)! } : p));
      const funded = traces.filter(([, t]) => t.funder).length;
      run.step("trace", "Trace new wallets on Solana", "done", `${funded} of ${fresh.length} funders found`);
    }
  } else if (doTrace) run.note("New wallets were not traced on Solana in replay mode.");

  // 8. Check receipts on Solana
  let receipts: Report["receipts"] = [];
  if (doVerify && trades.length) {
    const pick: TradeRow[] = [];
    const pairs = flipPairs(trades, 1);
    if (pairs[0]) pick.push(pairs[0].buy);
    const bot = tapeWallets.find((w) => w.behaviour === "bot");
    if (bot?.tradeRefs[0]) pick.push(bot.tradeRefs[0]);
    const biggestBuy = [...trades].filter((t) => t.side === "buy").sort((a, b) => b.usd - a.usd)[0];
    const biggestSell = [...trades].filter((t) => t.side === "sell").sort((a, b) => b.usd - a.usd)[0];
    if (biggestBuy) pick.push(biggestBuy);
    if (biggestSell) pick.push(biggestSell);
    if (trades[0]) pick.push(trades[0]);
    if (cfg.mode === "replay") {
      run.note("Receipts were not checked on Solana in replay mode.");
    } else {
      run.step("receipts", "Check receipts on Solana", "start", `${Math.min(pick.length, RULES.receipts)} trades`);
      receipts = await verifyReceipts(rpc, mint, pick.slice(0, RULES.receipts), trades);
      const ok = receipts.filter((r) => r.status === "match").length;
      run.step("receipts", "Check receipts on Solana", ok === receipts.length ? "done" : "warn", `${ok} of ${receipts.length} match`);
    }
  }

  // 9. Decide
  run.checkStopped();
  const { findings, verdict, walletSummaries } = buildFindings(run, {
    token,
    safety,
    tape,
    trades,
    tapeWallets,
    profiles,
    holders,
    liquidity: liq,
    receipts,
    callIds: { token: resolved.tokenCallId, info: infoCallId, trades: [...tradeCallIds].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))) },
  });
  profiles = profiles.map((p) => ({ ...p, summary: walletSummaries[p.address] ?? "" }));

  const report: Report = {
    version: 1,
    generatedAt: new Date().toISOString(),
    query,
    depth,
    // Other tokens with the very same ticker (often clones), so a reader can switch if we picked the wrong one.
    match: {
      via: resolved.via,
      others: resolved.candidates.filter((c) => c.mint !== mint && c.symbol.toLowerCase() === token.symbol.toLowerCase()).slice(0, 5),
    },
    data: { mode: cfg.mode === "replay" ? "replay" : "live", recordedAt: run.recordedAt },
    token,
    safety,
    tape,
    wallets: profiles,
    holders,
    liquidity: liq,
    receipts,
    findings,
    verdict,
    facts: run.facts,
    brief: { sentences: [], writer: "template" },
    calls: run.calls,
    notes: run.notes,
  };

  if (doBrief) {
    run.step("brief", "Write the brief", "start", cfg.anthropicKey ? cfg.model : "template");
    report.brief = await writeBrief(report, cfg);
    run.step("brief", "Write the brief", "done", report.brief.writer === "template" ? "fixed template" : report.brief.writer);
  } else {
    report.brief = await writeBrief(report, { ...cfg, anthropicKey: null });
  }
  report.calls = run.calls;
  report.notes = run.notes;
  return report;
}

export function isPlanError(e: unknown): boolean {
  return e instanceof CgError && (e.status === 401 || e.status === 403 || e.code === 10005);
}
