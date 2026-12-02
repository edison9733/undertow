// A compact, model-friendly view of a report for other AI agents (MCP clients). Numbers are already
// filled in, every claim keeps its rule and up to three Solana receipts, and the attribution and the
// "Undertow's own judgement" notes travel with the data.

import { renderSlots, solscanAccount, solscanTx, usd } from "./format";
import type { Report } from "./types";

export function agentView(r: Report) {
  const F = (t: string) => renderSlots(t, r.facts);
  return {
    token: { name: r.token.name, symbol: r.token.symbol, mint: r.token.mint, priceUsd: r.token.priceUsd, liquidityUsd: r.token.reserveUsd, volume24hUsd: r.token.volume24hUsd },
    verdict: r.verdict.label,
    verdictNote: "Undertow's own rules, not a Coingecko field. Not financial advice.",
    volumeSplit: {
      realShare: round(r.tape.realShare),
      botShare: round(r.tape.botShare),
      roundTripShare: round(r.tape.churnShare),
      window: r.tape.trades
        ? `${r.facts.trades?.display ?? r.tape.trades} trades over ${r.facts.window?.display ?? "n/a"} (${r.tape.from} to ${r.tape.to})`
        : "no trades in the last day",
      wallets: r.tape.wallets,
      volumeUsd: Math.round(r.tape.volumeUsd),
    },
    brief: r.brief.sentences.map(F),
    briefWriter: r.brief.writer,
    findings: r.findings.map((f) => ({
      severity: f.severity,
      title: F(f.title),
      detail: F(f.detail),
      rule: f.rule,
      receipts: f.evidence
        .filter((e) => e.kind === "trade")
        .slice(0, 3)
        .map((e) => (e.kind === "trade" ? `${e.trade.side} ${usd(e.trade.usd)} by ${e.trade.wallet} at ${e.trade.at}: ${solscanTx(e.trade.tx)}` : "")),
      wallets: f.evidence
        .filter((e) => e.kind === "wallet")
        .slice(0, 3)
        .map((e) => (e.kind === "wallet" ? `${e.address} (${e.note}) ${solscanAccount(e.address)}` : "")),
    })),
    wallets: r.wallets.map((w) => ({ address: w.address, labels: w.labels, summary: F(w.summary) })),
    receiptsOnSolana: r.receipts.map((x) => ({ tx: x.tx, status: x.status, note: x.note, link: solscanTx(x.tx) })),
    data: r.data.mode === "replay" ? `Recorded Coingecko responses from ${r.data.recordedAt}` : "Live",
    attribution: "On-chain data powered by Coingecko API (https://www.coingecko.com/en/api/)",
    notes: r.notes,
  };
}

function round(x: number) {
  return Math.round(x * 1000) / 1000;
}
