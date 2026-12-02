import { pct, price, short, usd } from "../engine/format";
import type { GuardResult } from "../engine/guard";
import type { ScanResult } from "../engine/scan";
import type { WalletCheck } from "../engine/portfolio";
import { bold, dim, green, red, yellow, magenta } from "./render";

const vcol = (v: string | null) => (v === "avoid" || v === "block" ? red : v === "caution" || v === "warn" ? yellow : v === "clear" || v === "allow" ? green : dim);

export function renderGuard(g: GuardResult): string {
  const L = [""];
  L.push(`${bold(magenta("UNDERTOW GUARD"))}  ${g.amount} ${g.input.symbol} → ${g.output.symbol}   ${dim("never signs or sends")}`);
  L.push(`${bold("DECISION")}  ${bold(vcol(g.decision)(g.decision.toUpperCase()))}`);
  if (g.quote) {
    L.push(dim(`Jupiter: ${g.quote.outAmount.toPrecision(6)} ${g.output.symbol} (at least ${g.quote.minOutAmount.toPrecision(6)}) via ${g.quote.route.join(" → ")}`));
  }
  if (g.fairOutAmount !== null) L.push(dim(`Coingecko on-chain prices: ${g.input.symbol} ${price(g.input.priceUsd)}, ${g.output.symbol} ${price(g.output.priceUsd)}; fair amount ${g.fairOutAmount.toPrecision(6)}`));
  L.push("");
  for (const r of g.reasons) {
    const m = r.level === "block" ? red("✗ block") : r.level === "warn" ? yellow("! warn ") : green("✓ ok   ");
    L.push(`  ${m}  ${r.text}`);
  }
  L.push("");
  L.push(dim("Prices: Coingecko API (on-chain). Quote: Jupiter. Decision rules are Undertow's own. Not financial advice."));
  L.push("");
  return L.join("\n");
}

export function renderScan(s: ScanResult): string {
  const L = [""];
  L.push(`${bold(magenta("UNDERTOW SCAN"))}  ${dim(`${s.rows.length} Solana tokens from trending and new pools · ${s.scannedAt.slice(0, 16).replace("T", " ")} UTC`)}`);
  if (s.dataMode === "replay") L.push(yellow(`Recorded data from ${s.recordedAt ?? "an earlier run"}.`));
  L.push("");
  for (const r of s.rows) {
    const v = vcol(r.verdict)(r.verdictLabel.toUpperCase().padEnd(7));
    L.push(`  ${v} ${bold(r.symbol.padEnd(12))} real ${pct(r.realShare).padStart(4)}  bots ${pct(r.botShare).padStart(4)}  round trips ${pct(r.churnShare).padStart(4)}  ${usd(r.volume24hUsd).padStart(7)} 24 h  ${dim(r.source)}`);
    if (r.topFinding) L.push(dim(`          ${r.topFinding}`));
  }
  L.push("");
  L.push(dim("Pools and trades: Coingecko API (on-chain). Verdicts are Undertow's own. Not financial advice."));
  L.push("");
  return L.join("\n");
}

export function renderWallet(w: WalletCheck): string {
  const L = [""];
  L.push(`${bold(magenta("UNDERTOW WALLET"))}  ${w.address}  ${dim(`total ${usd(w.totalValueUsd)}`)}`);
  L.push("");
  for (const h of w.holdings) {
    const v = h.verdict ? vcol(h.verdict)(String(h.verdictLabel).toUpperCase().padEnd(7)) : dim((h.longTail ? "n/a" : "major").padEnd(7));
    L.push(`  ${v} ${bold(h.symbol.padEnd(10))} ${usd(h.valueUsd).padStart(8)}  ${h.realShare !== null ? `real ${pct(h.realShare)}` : ""}  ${dim(short(h.mint, 4))}`);
    if (h.topFinding) L.push(dim(`          ${h.topFinding}`));
  }
  L.push("");
  L.push(dim("Holdings and trades: Coingecko API (on-chain). Verdicts are Undertow's own. Not financial advice."));
  L.push("");
  return L.join("\n");
}
