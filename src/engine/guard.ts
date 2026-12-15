// The swap guard: an AI agent (or a person) asks "should I make this swap?" before signing.
// Undertow compares Jupiter's quote with Coingecko's on-chain prices, checks the long-tail side of
// the trade, and answers allow / warn / block with reasons. It never builds, signs or sends anything.

import { Coingecko } from "./cg";
import { loadConfig, MAJOR_MINTS, RULES, type EngineConfig } from "./config";
import { analyzeToken } from "./analyze";
import { pct, price, renderSlots, usd } from "./format";
import { Run } from "./run";
import { isAddress } from "./solana";
import type { CallRecord, Report, RunEvent, VerdictLevel } from "./types";

export interface GuardInput {
  inputMint: string;
  outputMint: string;
  amount: number; // in whole units of the input token, e.g. 0.5 (SOL)
  slippageBps?: number;
  config?: EngineConfig;
  onEvent?: (e: RunEvent) => void;
}

export interface GuardResult {
  decision: "allow" | "warn" | "block";
  reasons: Array<{ level: "block" | "warn" | "ok"; text: string }>;
  input: { mint: string; symbol: string; priceUsd: number | null; decimals: number | null };
  output: { mint: string; symbol: string; priceUsd: number | null; decimals: number | null };
  amount: number;
  quote: { outAmount: number; minOutAmount: number; priceImpact: number | null; route: string[]; slippageBps: number; callId: string } | null;
  fairOutAmount: number | null;
  deviation: number | null; // quote vs Coingecko fair value: -0.03 means 3% fewer tokens than fair
  checkedToken: { mint: string; symbol: string; verdict: VerdictLevel; verdictLabel: string; realShare: number; topFindings: string[] } | null;
  report: Report | null;
  calls: CallRecord[];
  dataMode: "live" | "replay";
  recordedAt: string | null;
  executes: false;
  note: string;
}

const JUP = "https://lite-api.jup.ag/swap/v1/quote";

export async function guardSwap(inp: GuardInput): Promise<GuardResult> {
  const cfg = inp.config ?? loadConfig();
  const run = new Run(inp.onEvent);
  const cg = new Coingecko(cfg, run);
  const slippageBps = Math.max(1, Math.min(inp.slippageBps ?? 100, 5000));
  if (!isAddress(inp.inputMint) || !isAddress(inp.outputMint)) throw new Error("Both mints must be Solana addresses.");
  if (inp.inputMint === inp.outputMint) throw new Error("Input and output are the same token.");

  run.step("prices", "Read Coingecko prices for both tokens", "start");
  const multi = await cg.get(`/onchain/networks/solana/tokens/multi/${inp.inputMint},${inp.outputMint}`);
  const byMint = new Map<string, any>((multi.data?.data ?? []).map((t: any) => [t.attributes?.address, t.attributes]));
  const side = (mint: string) => {
    const a = byMint.get(mint) ?? {};
    const p = parseFloat(a.price_usd);
    const d = parseInt(a.decimals, 10);
    return { mint, symbol: a.symbol ?? mint.slice(0, 4), priceUsd: Number.isFinite(p) ? p : null, decimals: Number.isFinite(d) ? d : null };
  };
  const input = side(inp.inputMint);
  const output = side(inp.outputMint);
  run.step("prices", "Read Coingecko prices for both tokens", "done", `${input.symbol} ${price(input.priceUsd)}, ${output.symbol} ${price(output.priceUsd)}`);

  const reasons: GuardResult["reasons"] = [];
  let quote: GuardResult["quote"] = null;
  if (input.decimals === null || output.decimals === null) {
    reasons.push({ level: "warn", text: "Coingecko has no decimals for one of the tokens, so the quote could not be checked." });
  } else {
    run.step("quote", "Ask Jupiter for a quote", "start");
    const raw = BigInt(Math.round(inp.amount * 10 ** Math.min(input.decimals, 15))) * 10n ** BigInt(Math.max(0, input.decimals - 15));
    const url = `${JUP}?inputMint=${inp.inputMint}&outputMint=${inp.outputMint}&amount=${raw.toString()}&slippageBps=${slippageBps}`;
    const t0 = Date.now();
    let status = 0;
    let body: any = null;
    if (cfg.mode !== "replay") {
      try {
        const res = await fetch(url, { headers: { accept: "application/json" }, cache: "no-store" });
        status = res.status;
        body = await res.json().catch(() => null);
      } catch {
        status = 0;
      }
    }
    const call = run.addCall({ service: "jupiter", path: url.replace("https://lite-api.jup.ag", ""), status, ms: Date.now() - t0, source: cfg.mode === "replay" ? "replay" : "live" });
    if (status === 200 && body?.outAmount) {
      quote = {
        outAmount: Number(body.outAmount) / 10 ** output.decimals,
        minOutAmount: Number(body.otherAmountThreshold) / 10 ** output.decimals,
        priceImpact: body.priceImpactPct !== undefined ? parseFloat(body.priceImpactPct) : null,
        route: ((body.routePlan ?? []) as any[]).map((r) => r?.swapInfo?.label).filter(Boolean),
        slippageBps,
        callId: call.id,
      };
      run.step("quote", "Ask Jupiter for a quote", "done", `${quote.outAmount.toPrecision(6)} ${output.symbol} via ${quote.route.join(" → ") || "unknown route"}`);
    } else {
      run.step("quote", "Ask Jupiter for a quote", "warn", cfg.mode === "replay" ? "not available in replay mode" : `no quote (HTTP ${status})`);
      reasons.push({ level: "warn", text: cfg.mode === "replay" ? "Jupiter is not called in replay mode." : "Jupiter returned no route for this swap." });
    }
  }

  let fairOutAmount: number | null = null;
  let deviation: number | null = null;
  if (input.priceUsd && output.priceUsd) {
    fairOutAmount = (inp.amount * input.priceUsd) / output.priceUsd;
    if (quote) deviation = quote.outAmount / fairOutAmount - 1;
  }
  if (deviation !== null) {
    const text = `Jupiter offers ${pct(Math.abs(deviation), 1)} ${deviation < 0 ? "fewer" : "more"} ${output.symbol} than Coingecko's on-chain price implies (${usd(inp.amount * (input.priceUsd ?? 0))} in).`;
    if (deviation <= RULES.guardDeviationBlock) reasons.push({ level: "block", text });
    else if (deviation <= RULES.guardDeviationWarn) reasons.push({ level: "warn", text });
    else reasons.push({ level: "ok", text });
  }
  if (quote?.priceImpact !== null && quote?.priceImpact !== undefined) {
    const text = `Jupiter reports a price impact of ${pct(quote.priceImpact, 2)}.`;
    if (quote.priceImpact >= RULES.guardImpactBlock) reasons.push({ level: "block", text });
    else if (quote.priceImpact >= RULES.guardImpactWarn) reasons.push({ level: "warn", text });
    else reasons.push({ level: "ok", text });
  }

  // Check the long-tail side of the trade with a quick Undertow run.
  const longTail = !MAJOR_MINTS.has(inp.outputMint) ? inp.outputMint : !MAJOR_MINTS.has(inp.inputMint) ? inp.inputMint : null;
  let report: Report | null = null;
  let checkedToken: GuardResult["checkedToken"] = null;
  if (longTail) {
    run.step("check", "Check who is trading the token", "start");
    try {
      report = await analyzeToken(longTail, { depth: "quick", config: cfg });
      const r = report;
      checkedToken = {
        mint: longTail,
        symbol: r.token.symbol,
        verdict: r.verdict.level,
        verdictLabel: r.verdict.label,
        realShare: r.tape.realShare,
        topFindings: r.findings.filter((x) => x.severity === "high" || x.severity === "medium").slice(0, 3).map((x) => renderSlots(x.title, r.facts)),
      };
      const msg = `Undertow's quick check of ${r.token.symbol} (${r.tape.trades} trades, without wallet histories): ${r.verdict.label}. Real volume ${pct(r.tape.realShare)}${checkedToken.topFindings.length ? `; ${checkedToken.topFindings.join("; ")}` : ""}.`;
      reasons.push({ level: r.verdict.level === "avoid" ? "block" : r.verdict.level === "caution" ? "warn" : "ok", text: msg });
      run.step("check", "Check who is trading the token", "done", `${r.verdict.label}`);
    } catch (e) {
      reasons.push({ level: "warn", text: `Could not check ${longTail.slice(0, 4)}…: ${(e as Error).message}` });
      run.step("check", "Check who is trading the token", "warn", (e as Error).message);
    }
  }

  const decision: GuardResult["decision"] = reasons.some((r) => r.level === "block") ? "block" : reasons.some((r) => r.level === "warn") ? "warn" : "allow";
  return {
    decision,
    reasons,
    input,
    output,
    amount: inp.amount,
    quote,
    fairOutAmount,
    deviation,
    checkedToken,
    report,
    calls: run.calls,
    dataMode: cfg.mode === "replay" ? "replay" : "live",
    recordedAt: run.recordedAt ?? report?.data.recordedAt ?? null,
    executes: false,
    note: "Undertow only checks. It never builds, signs or sends a transaction.",
  };
}
