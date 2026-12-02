// "Check my bags": read a Solana wallet's holdings from Coingecko and check each long-tail token.

import { Coingecko } from "./cg";
import { loadConfig, MAJOR_MINTS, type EngineConfig } from "./config";
import { analyzeToken } from "./analyze";
import { renderSlots } from "./format";
import { Run } from "./run";
import { isAddress } from "./solana";
import type { RunEvent, VerdictLevel } from "./types";

export interface HoldingRow {
  mint: string;
  symbol: string;
  name: string;
  balance: number;
  valueUsd: number;
  priceUsd: number | null;
  reserveUsd: number | null;
  longTail: boolean;
  verdict: VerdictLevel | null;
  verdictLabel: string | null;
  realShare: number | null;
  topFinding: string | null;
  error?: string;
}

export interface WalletCheck {
  address: string;
  totalValueUsd: number | null;
  holdings: HoldingRow[];
  checked: number;
  callId: string | null;
  dataMode: "live" | "replay";
  recordedAt: string | null;
}

const LONG_TAIL_MAX_RESERVE = 20_000_000;

export async function checkWallet(address: string, opts: { config?: EngineConfig; onEvent?: (e: RunEvent) => void; maxChecks?: number } = {}): Promise<WalletCheck> {
  if (!isAddress(address)) throw new Error("That is not a Solana address.");
  const cfg = opts.config ?? loadConfig();
  const run = new Run(opts.onEvent);
  const cg = new Coingecko(cfg, run);
  run.step("balances", "Read the wallet's holdings", "start");
  const r = await cg.get(`/onchain/wallets/${address}/balances`, { networks: "solana", per_page: 50, value_usd_min: 1, sort: "value_usd_desc" });
  const a = r.data?.data?.attributes ?? {};
  const list: any[] = a.balances ?? [];
  const holdings: HoldingRow[] = list.map((b) => {
    const reserve = parseFloat(b.total_reserve_in_usd);
    const mint = String(b.address);
    const isNative = b.token_type === "native";
    return {
      mint,
      symbol: b.symbol ?? "?",
      name: b.name ?? "",
      balance: parseFloat(b.balance) || 0,
      valueUsd: parseFloat(b.value_usd) || 0,
      priceUsd: Number.isFinite(parseFloat(b.price_usd)) ? parseFloat(b.price_usd) : null,
      reserveUsd: Number.isFinite(reserve) ? reserve : null,
      longTail: !isNative && !MAJOR_MINTS.has(mint) && (!Number.isFinite(reserve) || reserve < LONG_TAIL_MAX_RESERVE),
      verdict: null,
      verdictLabel: null,
      realShare: null,
      topFinding: null,
    };
  });
  run.step("balances", "Read the wallet's holdings", "done", `${holdings.length} tokens`);
  const toCheck = holdings.filter((h) => h.longTail).slice(0, opts.maxChecks ?? 8);
  let i = 0;
  const worker = async () => {
    while (i < toCheck.length) {
      const h = toCheck[i++]!; // i < toCheck.length was checked just above, with no await in between
      run.step(`check-${h.mint}`, `Check ${h.symbol}`, "start");
      try {
        const rep = await analyzeToken(h.mint, { depth: "quick", config: cfg });
        h.verdict = rep.verdict.level;
        h.verdictLabel = rep.verdict.label;
        h.realShare = rep.tape.trades ? rep.tape.realShare : null;
        const top = rep.findings.find((x) => x.severity === "high" || x.severity === "medium");
        h.topFinding = top ? renderSlots(top.title, rep.facts) : null;
        run.step(`check-${h.mint}`, `Check ${h.symbol}`, "done", rep.verdict.label);
      } catch (e) {
        h.error = (e as Error).message;
        run.step(`check-${h.mint}`, `Check ${h.symbol}`, "warn", h.error);
      }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return {
    address,
    totalValueUsd: Number.isFinite(parseFloat(a.total_value_usd)) ? parseFloat(a.total_value_usd) : null,
    holdings,
    checked: toCheck.length,
    callId: r.callId,
    dataMode: cfg.mode === "replay" ? "replay" : "live",
    recordedAt: run.recordedAt,
  };
}
