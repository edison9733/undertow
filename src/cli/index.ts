#!/usr/bin/env node
// Undertow in the terminal.
//   npm run cli -- check <mint | pool | ticker> [--json] [--quick] [--pages N]
//   npm run cli -- scan [--limit N] [--json]
//   npm run cli -- watch [--every MINUTES] [--limit N] [--once]
//   npm run cli -- guard --in <mint> --out <mint> --amount <number> [--slippage-bps N] [--json]
//   npm run cli -- wallet <address> [--json]

import { loadDotEnv } from "../lib/dotenv";
import { analyzeToken, NotFound } from "../engine/analyze";
import { loadConfig } from "../engine/config";
import { guardSwap } from "../engine/guard";
import { scanPools, watchLoop } from "../engine/scan";
import { checkWallet } from "../engine/portfolio";
import type { RunEvent } from "../engine/types";
import { renderReport, bold, dim, green, red, yellow, cyan } from "./render";
import { renderGuard, renderScan, renderWallet } from "./render-more";

loadDotEnv();

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}
const has = (args: string[], name: string) => args.includes(`--${name}`);

function progress(json: boolean) {
  return (e: RunEvent) => {
    if (json || e.type !== "step") return;
    const mark = e.status === "done" ? green("✓") : e.status === "warn" ? yellow("!") : e.status === "skip" ? dim("-") : cyan("…");
    process.stderr.write(`${mark} ${e.label}${e.detail ? dim(`  ${e.detail}`) : ""}\n`);
  };
}

const HELP = `${bold("undertow")}: volume lies, wallets don't.

  check <mint | pool | ticker>   who is really trading a Solana token, with receipts
        --quick                  fewer calls: no wallet histories, tracing or receipt checks
        --pages N                pages of 300 trades to read (default 2)
        --json                   print the full report as JSON
  scan  [--limit N]              check trending and new Solana pools once
  watch [--every M] [--limit N] [--once]
                                 scan every M minutes and print only what changed
  guard --in MINT --out MINT --amount X [--slippage-bps N]
                                 check a swap before an agent signs it (never executes)
  wallet <address>               check the long-tail tokens a wallet holds

Data: Coingecko API (on-chain), Solana RPC, Jupiter quotes. Set COINGECKO_API_KEY in .env.`;

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  const json = has(args, "json");
  const cfg = loadConfig();
  if (!cmd || cmd === "help" || cmd === "--help") {
    console.log(HELP);
    return;
  }
  if (cfg.mode === "replay" && !json) process.stderr.write(yellow("No COINGECKO_API_KEY: replaying recorded data.\n"));

  if (cmd === "check") {
    const q = args.filter((a, i) => !a.startsWith("--") && !(args[i - 1] === "--pages")).join(" ");
    const report = await analyzeToken(q, {
      depth: has(args, "quick") ? "quick" : "full",
      pages: flag(args, "pages") ? Number(flag(args, "pages")) : undefined,
      onEvent: progress(json),
      config: cfg,
    });
    console.log(json ? JSON.stringify(report, null, 2) : renderReport(report));
    return;
  }
  if (cmd === "scan") {
    const rows = await scanPools({ limit: Number(flag(args, "limit") ?? 8), config: cfg, onEvent: progress(json) });
    console.log(json ? JSON.stringify(rows, null, 2) : renderScan(rows));
    return;
  }
  if (cmd === "watch") {
    await watchLoop({
      everyMinutes: Number(flag(args, "every") ?? 15),
      limit: Number(flag(args, "limit") ?? 8),
      once: has(args, "once"),
      config: cfg,
      log: (s) => console.log(s),
    });
    return;
  }
  if (cmd === "guard") {
    const input = flag(args, "in");
    const output = flag(args, "out");
    const amount = Number(flag(args, "amount"));
    if (!input || !output || !Number.isFinite(amount) || amount <= 0) {
      console.error("guard needs --in MINT --out MINT --amount X");
      process.exitCode = 2;
      return;
    }
    const res = await guardSwap({ inputMint: input, outputMint: output, amount, slippageBps: Number(flag(args, "slippage-bps") ?? 100), config: cfg, onEvent: progress(json) });
    console.log(json ? JSON.stringify(res, null, 2) : renderGuard(res));
    if (res.decision === "block") process.exitCode = 3;
    return;
  }
  if (cmd === "wallet") {
    const addr = args.find((a) => !a.startsWith("--"));
    if (!addr) {
      console.error("wallet needs an address");
      process.exitCode = 2;
      return;
    }
    const res = await checkWallet(addr, { config: cfg, onEvent: progress(json) });
    console.log(json ? JSON.stringify(res, null, 2) : renderWallet(res));
    return;
  }
  console.error(`Unknown command "${cmd}".\n\n${HELP}`);
  process.exitCode = 2;
}

main().catch((e) => {
  if (e instanceof NotFound) {
    console.error(red(e.message));
    for (const c of e.candidates) console.error(`  ${c.symbol}  ${c.mint}`);
  } else console.error(red(`Error: ${(e as Error).message}`));
  process.exitCode = 1;
});
