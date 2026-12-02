// Terminal rendering of a report. Colour is off when NO_COLOR is set or output is not a terminal.

import { renderSlots, short, solscanTx, usd, utcTime, pct } from "../engine/format";
import type { Finding, Report, Severity } from "../engine/types";

const useColor = Boolean(process.env.FORCE_COLOR) || (!process.env.NO_COLOR && process.stdout.isTTY);
const c = (code: string) => (s: string) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
export const dim = c("2");
export const bold = c("1");
export const red = c("31");
export const green = c("32");
export const yellow = c("33");
export const cyan = c("36");
export const magenta = c("35");

const sevMark: Record<Severity, string> = {
  high: red("▲ HIGH  "),
  medium: yellow("▲ MED   "),
  low: yellow("· LOW   "),
  info: cyan("· INFO  "),
  good: green("✓ GOOD  "),
};

function bar(share: number, width = 28): string {
  const n = Math.round(Math.max(0, Math.min(1, share)) * width);
  return green("█".repeat(n)) + dim("░".repeat(width - n));
}

export function renderReport(r: Report, opts: { evidence?: boolean } = {}): string {
  const F = (t: string) => renderSlots(t, r.facts);
  const L: string[] = [];
  const t = r.token;
  L.push("");
  L.push(`${bold(magenta("UNDERTOW"))}  ${bold(`${t.name} (${t.symbol})`)}  ${dim(t.mint)}`);
  L.push(
    `${F("Price {price} · Liquidity {reserve} · 24 h volume {vol24} · GT Score {gt_score}")}   ${dim("Powered by Coingecko API (on-chain data)")}`,
  );
  if (r.data.mode === "replay") L.push(yellow(`Recorded data from ${r.data.recordedAt ?? "an earlier run"}: replay mode, no live calls.`));
  L.push("");
  const vcol = r.verdict.level === "avoid" ? red : r.verdict.level === "caution" ? yellow : green;
  L.push(`${bold("VERDICT")}  ${bold(vcol(r.verdict.label.toUpperCase()))}  ${dim("(Undertow's own rules, not a Coingecko field)")}`);
  L.push("");
  if (r.tape.trades) {
    L.push(`${bold("REAL VOLUME")}  ${bold(pct(r.tape.realShare))}  ${bar(r.tape.realShare)}  ${dim(`bots ${pct(r.tape.botShare)} · round trips ${pct(r.tape.churnShare)}`)}`);
    L.push(dim(F(`{trades} trades across {window} ({covered} in all) · {wallets} wallets · {volume}`)));
    if (r.tape.coverage === "sampled") L.push(dim(`  samples: ${r.tape.samples.map((s) => `${s.label} ${utcTime(s.from)}-${utcTime(s.to)} (${s.trades})`).join(" · ")}`));
    L.push("");
  }
  L.push(`${bold("BRIEF")} ${dim(`(${r.brief.writer === "template" ? "fixed template" : `written by ${r.brief.writer}, numbers filled in by code`})`)}`);
  for (const s of r.brief.sentences) L.push(`  ${F(s)}`);
  if (r.brief.note) L.push(dim(`  ${r.brief.note}`));
  L.push("");
  L.push(bold("FINDINGS"));
  for (const f of r.findings) L.push(...renderFinding(f, r, opts.evidence ?? true));
  if (r.wallets.length) {
    L.push("");
    L.push(`${bold("WALLETS")} ${dim("(largest and most one-sided in the window)")}`);
    for (const w of r.wallets) {
      const tag = w.labels.length ? w.labels.join(", ") : "trader";
      L.push(`  ${cyan(short(w.address, 5))}  ${dim(tag)}`);
      L.push(`    ${F(w.summary)}`);
    }
  }
  if (r.receipts.length) {
    L.push("");
    const ok = r.receipts.filter((x) => x.status === "match").length;
    L.push(`${bold("RECEIPTS ON SOLANA")}  ${ok}/${r.receipts.length} match`);
    for (const x of r.receipts) {
      const m = x.status === "match" ? green("✓") : x.status === "mismatch" ? red("✗") : yellow("?");
      L.push(`  ${m} ${short(x.tx, 6)} ${x.side.padEnd(4)} ${dim(x.note)}`);
    }
  }
  if (r.notes.length) {
    L.push("");
    for (const n of r.notes) L.push(dim(`note: ${n}`));
  }
  const cgCalls = r.calls.filter((x) => x.service === "coingecko").length;
  const rpcCalls = r.calls.filter((x) => x.service === "solana-rpc").length;
  L.push("");
  L.push(dim(`${cgCalls} Coingecko calls · ${rpcCalls} Solana RPC calls · labels, scores and verdicts are Undertow's, not Coingecko's · not financial advice`));
  L.push("");
  return L.join("\n");
}

function renderFinding(f: Finding, r: Report, evidence: boolean): string[] {
  const F = (t: string) => renderSlots(t, r.facts);
  const out = [`  ${sevMark[f.severity]}${bold(F(f.title))}`, `          ${F(f.detail)}`];
  if (evidence) {
    for (const e of f.evidence.slice(0, 4)) {
      if (e.kind === "trade") {
        const tr = e.trade;
        out.push(dim(`          ${tr.side === "buy" ? "buy " : "sell"} ${usd(tr.usd).padStart(7)}  ${short(tr.wallet, 4)}  ${utcTime(tr.at)}  ${solscanTx(tr.tx)}${e.note ? `  (${e.note})` : ""}`));
      } else if (e.kind === "wallet") out.push(dim(`          wallet ${short(e.address, 5)}: ${e.note}`));
      else if (e.kind === "holder") out.push(dim(`          holder #${e.holder.rank} ${short(e.holder.address, 5)}: ${e.note}`));
      else if (e.kind === "liquidity") out.push(dim(`          ${e.event.kind} ${usd(e.event.usd)} ${utcTime(e.event.at)} ${solscanTx(e.event.tx)}`));
      else out.push(dim(`          ${e.callId}: ${e.note}`));
    }
    out.push(dim(`          rule: ${f.rule}`));
  }
  return out;
}
