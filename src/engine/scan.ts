// The agent on its own: find trending and new Solana pools on Coingecko, check each token, and in
// watch mode keep state between runs so it only speaks when something changed.

import { promises as fs } from "node:fs";
import path from "node:path";
import { Coingecko } from "./cg";
import { loadConfig, MAJOR_MINTS, type EngineConfig } from "./config";
import { analyzeToken } from "./analyze";
import { pct, renderSlots, usd } from "./format";
import { Run } from "./run";
import type { RunEvent, VerdictLevel } from "./types";

export interface ScanRow {
  mint: string;
  name: string;
  symbol: string;
  pool: string;
  dex: string | null;
  source: "trending" | "new";
  reserveUsd: number;
  volume24hUsd: number;
  poolCreatedAt: string | null;
  verdict: VerdictLevel | "error";
  verdictLabel: string;
  realShare: number | null;
  botShare: number | null;
  churnShare: number | null;
  trades: number;
  topFinding: string | null;
  checkedAt: string;
  error?: string;
}

export interface ScanResult {
  scannedAt: string;
  rows: ScanRow[];
  skipped: number;
  dataMode: "live" | "replay";
  recordedAt: string | null;
}

export async function scanPools(opts: { limit?: number; config?: EngineConfig; onEvent?: (e: RunEvent) => void } = {}): Promise<ScanResult> {
  const cfg = opts.config ?? loadConfig();
  const limit = Math.max(1, Math.min(opts.limit ?? 8, 20));
  const run = new Run(opts.onEvent);
  const cg = new Coingecko(cfg, run);
  run.step("find", "Find trending and new Solana pools", "start");
  const [trending, fresh] = await Promise.all([
    cg.get(`/onchain/networks/solana/trending_pools`, { include: "base_token", page: 1 }).catch(() => null),
    cg.get(`/onchain/networks/solana/new_pools`, { include: "base_token", page: 1 }).catch(() => null),
  ]);
  const seen = new Map<string, Omit<ScanRow, "verdict" | "verdictLabel" | "realShare" | "botShare" | "churnShare" | "trades" | "topFinding" | "checkedAt">>();
  const take = (resp: any, source: "trending" | "new") => {
    for (const p of (resp?.data?.data ?? []) as any[]) {
      const a = p.attributes ?? {};
      const baseId: string = p.relationships?.base_token?.data?.id ?? "";
      const mint = baseId.replace(/^solana_/, "");
      if (!mint || MAJOR_MINTS.has(mint) || seen.has(mint)) continue;
      const reserveUsd = parseFloat(a.reserve_in_usd ?? "0") || 0;
      const volume24hUsd = parseFloat(a.volume_usd?.h24 ?? "0") || 0;
      if (reserveUsd < 10_000 || volume24hUsd < 20_000) continue;
      const inc = ((resp?.data?.included ?? []) as any[]).find((t) => t.id === baseId)?.attributes ?? {};
      seen.set(mint, {
        mint,
        name: inc.name ?? String(a.name ?? "").split(" / ")[0],
        symbol: inc.symbol ?? String(a.name ?? "").split(" / ")[0],
        pool: a.address,
        dex: p.relationships?.dex?.data?.id ?? null,
        source,
        reserveUsd,
        volume24hUsd,
        poolCreatedAt: a.pool_created_at ?? null,
      });
    }
  };
  take(trending, "trending");
  take(fresh, "new");
  const all = [...seen.values()];
  const picked = all.sort((x, y) => y.volume24hUsd - x.volume24hUsd).slice(0, limit);
  run.step("find", "Find trending and new Solana pools", "done", `${all.length} candidates, checking ${picked.length}`);

  const rows: ScanRow[] = [];
  let i = 0;
  const worker = async () => {
    while (i < picked.length) {
      const c = picked[i++]!; // i < picked.length was checked just above, with no await in between
      run.step(`check-${c.mint}`, `Check ${c.symbol}`, "start");
      try {
        const r = await analyzeToken(c.mint, { depth: "quick", config: cfg });
        const top = r.findings.find((x) => x.severity === "high" || x.severity === "medium");
        rows.push({
          ...c,
          name: r.token.name,
          symbol: r.token.symbol,
          verdict: r.verdict.level,
          verdictLabel: r.verdict.label,
          realShare: r.tape.trades ? r.tape.realShare : null,
          botShare: r.tape.trades ? r.tape.botShare : null,
          churnShare: r.tape.trades ? r.tape.churnShare : null,
          trades: r.tape.trades,
          topFinding: top ? renderSlots(top.title, r.facts) : null,
          checkedAt: new Date().toISOString(),
        });
        run.step(`check-${c.mint}`, `Check ${c.symbol}`, "done", `${r.verdict.label}, real volume ${pct(r.tape.realShare)}`);
      } catch (e) {
        rows.push({ ...c, verdict: "error", verdictLabel: "Error", realShare: null, botShare: null, churnShare: null, trades: 0, topFinding: null, checkedAt: new Date().toISOString(), error: (e as Error).message });
        run.step(`check-${c.mint}`, `Check ${c.symbol}`, "warn", (e as Error).message);
      }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  const order = { avoid: 0, caution: 1, clear: 2, error: 3 } as const;
  // Worst first: by verdict, then the smaller share of real volume, then the bigger volume.
  rows.sort((a, b) => order[a.verdict] - order[b.verdict] || (a.realShare ?? 1) - (b.realShare ?? 1) || b.volume24hUsd - a.volume24hUsd);
  return { scannedAt: new Date().toISOString(), rows, skipped: all.length - picked.length, dataMode: cfg.mode === "replay" ? "replay" : "live", recordedAt: run.recordedAt };
}

interface WatchState {
  updatedAt: string;
  tokens: Record<string, { verdict: string; realShare: number | null; seenAt: string; symbol: string }>;
}

export async function watchLoop(opts: { everyMinutes: number; limit: number; config?: EngineConfig; log: (s: string) => void; once?: boolean }) {
  const cfg = opts.config ?? loadConfig();
  const dir = path.join(process.cwd(), ".undertow");
  const file = path.join(dir, "watch-state.json");
  await fs.mkdir(dir, { recursive: true });
  let state: WatchState = { updatedAt: "", tokens: {} };
  try {
    state = JSON.parse(await fs.readFile(file, "utf8"));
  } catch {
    /* first run */
  }
  const every = Math.max(1, opts.everyMinutes);
  for (;;) {
    const res = await scanPools({ limit: opts.limit, config: cfg });
    const changes: string[] = [];
    for (const r of res.rows) {
      if (r.verdict === "error") continue;
      const prev = state.tokens[r.mint];
      const line = `${r.verdictLabel.toUpperCase().padEnd(7)} ${r.symbol.padEnd(12)} real volume ${pct(r.realShare)}  ${usd(r.volume24hUsd)} 24 h  ${r.topFinding ?? ""}`.trimEnd();
      if (!prev) changes.push(`NEW     ${line}`);
      else if (prev.verdict !== r.verdict) changes.push(`CHANGED ${line} (was ${prev.verdict})`);
      state.tokens[r.mint] = { verdict: r.verdict, realShare: r.realShare, seenAt: r.checkedAt, symbol: r.symbol };
    }
    state.updatedAt = res.scannedAt;
    await fs.writeFile(file, JSON.stringify(state, null, 2));
    const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
    if (changes.length) {
      opts.log(`[${stamp} UTC] ${changes.length} change${changes.length > 1 ? "s" : ""}:`);
      for (const c of changes) opts.log(`  ${c}`);
      if (cfg.webhookUrl) await postWebhook(cfg.webhookUrl, `Undertow watch, ${stamp} UTC\n${changes.join("\n")}\nOn-chain data: Coingecko API. Verdicts are Undertow's own.`);
    } else opts.log(`[${stamp} UTC] no changes in ${res.rows.length} tokens`);
    if (opts.once) return;
    await new Promise((r) => setTimeout(r, every * 60_000));
  }
}

async function postWebhook(url: string, text: string) {
  try {
    const isDiscord = url.includes("discord.com/api/webhooks");
    await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(isDiscord ? { content: text.slice(0, 1900) } : { text }),
    });
  } catch {
    /* alerts are best effort */
  }
}
