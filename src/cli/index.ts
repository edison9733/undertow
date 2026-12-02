#!/usr/bin/env node
// Undertow in the terminal.
//   npm run cli -- check <mint | pool | ticker> [--json] [--quick] [--pages N]
//   npm run cli -- scan [--limit N] [--json]
//   npm run cli -- watch [--every MINUTES] [--limit N] [--once]
//   npm run cli -- guard --in <mint> --out <mint> --amount <number> [--slippage-bps N] [--json]
//   npm run cli -- wallet <address> [--json]
//   npm run cli -- pay <mint | USDC | USDT | PYUSD | SOL> <amount> [--to ADDRESS] [--max-usd N] [--role payee] [--atomic] [--json]
//   npm run cli -- pay --402 <file.json> [--index N] [--max-usd N] [--role payee] [--json]

import fs from "node:fs";
import { loadDotEnv } from "../lib/dotenv";
import { analyzeToken, NotFound } from "../engine/analyze";
import { KNOWN_TOKENS, loadConfig, type EngineConfig } from "../engine/config";
import { guardSwap } from "../engine/guard";
import { scanPools, watchLoop } from "../engine/scan";
import { checkWallet } from "../engine/portfolio";
import { checkPayment, knownToken, parseX402, PAY_EXAMPLES, type PaymentCheckInput } from "../engine/pay-check";
import type { RunEvent } from "../engine/types";
import { renderReport, bold, dim, green, red, yellow, cyan } from "./render";
import { renderGuard, renderScan, renderWallet } from "./render-more";
import { payAmount, renderPay } from "./render-pay";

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
  pay <asset> <amount> [--to ADDRESS] [--max-usd N] [--role payee] [--network NAME]
                                 check a payment before an agent pays it, or accepts it with
                                 --role payee: answers pay, escrow or block (never pays).
                                 <asset> is a mint, or ${KNOWN_TOKENS.map((k) => k.symbol).join(", ")} for the issuer's own mint.
                                 <amount> is in whole units; for other mints give atomic
                                 units and add --atomic
  pay --402 FILE.json [--index N] [--max-usd N] [--role payee]
                                 check the Solana payment in an x402 402 response body
${PAY_EXAMPLES.map(payExample).join("\n")}

Data: Coingecko API (on-chain), Solana RPC, Jupiter quotes. Set COINGECKO_API_KEY in .env.`;

/** A help line for one of the shared payment examples; mints Undertow has no decimals for are given in atomic units. */
function payExample(ex: (typeof PAY_EXAMPLES)[number]): string {
  const k = knownToken(ex.input.asset);
  const parts = ["pay", k ? `${k.symbol} ${ex.amountWhole}` : `${ex.input.asset} ${ex.input.amount} --atomic`];
  if (ex.input.payTo) parts.push(`--to ${ex.input.payTo}`);
  if (typeof ex.input.maxUsd === "number") parts.push(`--max-usd ${ex.input.maxUsd}`);
  if (ex.role === "payee") parts.push("--role payee");
  return `        ${dim(`e.g. ${ex.label}:`)}\n          ${parts.join(" ")}`;
}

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
  if (cmd === "pay") {
    await pay(args, cfg, json);
    return;
  }
  console.error(`Unknown command "${cmd}".\n\n${HELP}`);
  process.exitCode = 2;
}

const PAY_VALUE_FLAGS = ["to", "max-usd", "role", "402", "network", "index"];
const optionRange = (n: number) => (n === 1 ? "must be 0: this 402 has one Solana payment option." : `is from 0 to ${n - 1}: this 402 has ${n} Solana payment options.`);

function usage(msg: string) {
  console.error(msg);
  process.exitCode = 2;
}

async function pay(args: string[], cfg: EngineConfig, json: boolean) {
  // A flag given without its value is a typo, not "no limit": say so instead of checking something else.
  for (const n of PAY_VALUE_FLAGS) {
    const i = args.indexOf(`--${n}`);
    const v = i >= 0 ? args[i + 1] : "";
    if (i >= 0 && (v === undefined || v.startsWith("--") || !v.trim())) return usage(`--${n} needs a value.`);
  }
  const pos = args.filter((a, i) => !a.startsWith("--") && !PAY_VALUE_FLAGS.some((n) => args[i - 1] === `--${n}`));
  const role = flag(args, "role") ?? "payer";
  if (role !== "payer" && role !== "payee") return usage("--role is payer (the default) or payee.");
  const maxArg = flag(args, "max-usd");
  const maxUsd = maxArg === undefined ? null : Number(maxArg);
  if (maxUsd !== null && (!Number.isFinite(maxUsd) || maxUsd < 0)) return usage("--max-usd needs a number of USD, 0 or more.");

  let input: PaymentCheckInput;
  let x402: { options: number; index: number; notes: string[] } | null = null;
  const file = flag(args, "402");
  if (file !== undefined) {
    if (pos.length || has(args, "to") || has(args, "network") || has(args, "atomic")) {
      return usage("With --402 the asset, amount, recipient and network come from the file: leave them out.");
    }
    let body: string;
    try {
      body = fs.readFileSync(file, "utf8");
    } catch (e) {
      return usage(`Could not read ${file}: ${(e as Error).message}`);
    }
    const parsed = parseX402(body);
    if (parsed.error) return usage(parsed.error);
    const index = Number(flag(args, "index") ?? 0);
    const option = Number.isInteger(index) && index >= 0 ? parsed.inputs[index] : undefined;
    if (!option) return usage(`--index ${optionRange(parsed.inputs.length)}`);
    input = option;
    x402 = { options: parsed.inputs.length, index, notes: parsed.notes ?? [] };
  } else {
    if (has(args, "index")) return usage("--index picks an option of a 402: use it with --402.");
    const [assetArg, amountArg, extra] = pos;
    if (!assetArg || !amountArg) return usage(`pay needs <asset> <amount>, or --402 FILE.json. Run "npm run cli -- help" for examples.`);
    if (extra !== undefined) return usage(`pay takes one asset and one amount; "${extra}" is one too many.`);
    let resolved: { asset: string; amount: string };
    try {
      resolved = payAmount(assetArg, has(args, "atomic") ? { atomic: amountArg } : { whole: amountArg });
    } catch (e) {
      const msg = (e as Error).message;
      return usage(/atomic units/.test(msg) && !has(args, "atomic") ? `${msg} Add --atomic.` : msg);
    }
    input = { ...resolved, payTo: flag(args, "to") ?? null, network: flag(args, "network") ?? null };
  }

  const res = await checkPayment({ ...input, maxUsd, role, config: cfg, onEvent: progress(json) });
  if (json) console.log(JSON.stringify(x402 ? { ...res, x402 } : res, null, 2));
  else console.log(renderPay(res, x402 ? { notes: x402.notes, option: { index: x402.index, of: x402.options } } : {}));
  if (res.decision === "block") process.exitCode = 3;
}

main().catch((e) => {
  if (e instanceof NotFound) {
    console.error(red(e.message));
    for (const c of e.candidates) console.error(`  ${c.symbol}  ${c.mint}`);
  } else console.error(red(`Error: ${(e as Error).message}`));
  process.exitCode = 1;
});
