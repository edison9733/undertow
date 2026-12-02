// The payment check in the terminal: reading the asset and amount a person or agent typed, and
// rendering the result in the page's order (the money, the volume, the other side, then every reason
// with its receipts). The MCP server reads its input with the same helpers.

import { DEVNET_TOKENS, KNOWN_TOKENS } from "../engine/config";
import { ago, count, pct, price, short, usd } from "../engine/format";
import { knownToken, parseAmount, type PaymentCheck } from "../engine/pay-check";
import { isAddress } from "../engine/solana";
import { bold, cyan, dim, green, magenta, red, yellow } from "./render";

const KNOWN_SYMBOLS = KNOWN_TOKENS.map((k) => k.symbol).join(", ");

/**
 * The asset and atomic amount for a check. A known symbol means the issuer's own mint. Whole units need
 * the token's decimals, which Undertow knows only for its known tokens (and devnet USDC); for any other
 * mint the amount must already be atomic, as a 402 states it. Throws with a plain message.
 */
export function payAmount(assetQ: string, amount: { atomic?: string | null; whole?: string | number | null }): { asset: string; amount: string } {
  const q = assetQ.trim();
  const known = knownToken(q);
  const devnet = DEVNET_TOKENS[q];
  const mint = known?.mint ?? q;
  if (!known && !isAddress(mint)) throw new Error(`"${q.slice(0, 64)}" is not a Solana mint address or a known token (${KNOWN_SYMBOLS}).`);
  const hasAtomic = amount.atomic !== undefined && amount.atomic !== null && String(amount.atomic).trim() !== "";
  const hasWhole = amount.whole !== undefined && amount.whole !== null && String(amount.whole).trim() !== "";
  if (hasAtomic && hasWhole) throw new Error("Give the amount once: in atomic units or in whole units, not both.");
  if (hasAtomic) return { asset: mint, amount: String(amount.atomic).trim() };
  if (!hasWhole) throw new Error("Give the amount of the payment.");
  const decimals = known?.decimals ?? (devnet ? (knownToken(devnet.mainnetMint)?.decimals ?? null) : null);
  if (decimals === null) {
    throw new Error(`Undertow knows the decimals of ${KNOWN_SYMBOLS} only. For another token, give the amount in atomic units, as a 402 states it.`);
  }
  return { asset: mint, amount: parseAmount(amount.whole as string | number, decimals) };
}

// A token quantity, not money: format.ts covers USD, prices and shares, so whole units are written here.
const qty = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 9 });
const mark = (level: string) => (level === "block" ? red("✗ block") : level === "warn" ? yellow("! warn ") : green("✓ ok   "));
const vcol = (v: string) => (v === "block" || v === "avoid" ? red : v === "escrow" || v === "warn" || v === "caution" ? yellow : green);

export interface PayRenderOptions {
  notes?: string[]; // what the 402 parser noticed: Tessera pay-later offers, other schemes, skipped options
  option?: { index: number; of: number } | null; // which Solana option of a 402 was checked
}

export function renderPay(c: PaymentCheck, opts: PayRenderOptions = {}): string {
  const a = c.asset;
  const sym = a.symbol ?? short(a.mint);
  const payer = c.role === "payer";
  const L = [""];
  const what = c.amount.whole !== null ? `${qty(c.amount.whole)} ${sym}` : `${c.amount.atomic} atomic units of ${sym}`;
  const to = c.recipient ? `${payer ? " to" : " into"} ${short(c.recipient.address)}` : "";
  const net = c.network === "unknown" ? "" : ` on Solana ${c.network}`;
  L.push(`${bold(magenta("UNDERTOW PAY CHECK"))}  ${payer ? "pay" : "accept"} ${what}${to}${net}   ${dim("never holds keys, signs or pays")}`);
  L.push(`${bold("DECISION")}  ${bold(vcol(c.decision)(c.decision.toUpperCase()))}  ${c.advice}`);
  if (c.dataMode === "replay") {
    L.push(yellow(`Recorded data from ${c.recordedAt ?? "an earlier run"}: replay mode, no live calls. A token missing from the recording reads as unknown.`));
  }
  if (c.resource) L.push(dim(`For: ${c.resource}`));
  if (opts.option && opts.option.of > 1) {
    L.push(dim(`The 402 offers ${opts.option.of} Solana payments; this is number ${opts.option.index + 1} (--index ${opts.option.index}). Pick another with --index N, counting from 0.`));
  }
  for (const n of opts.notes ?? []) L.push(dim(`402: ${n}`));
  L.push("");

  // The money
  L.push(bold("THE MONEY"));
  const name = a.name && a.name !== a.symbol ? ` (${a.name})` : "";
  L.push(`  ${bold(sym)}${name}  ${dim(a.mint)}`);
  if (a.lookalikeOf) L.push(`  ${red(`Calls itself ${a.lookalikeOf} but is not the issuer's mint: a different asset.`)}`);
  else if (a.known) L.push(`  ${green(`The issuer's own ${a.known.symbol} mint.`)}`);
  else L.push(dim("  Not a known payment token."));
  if (a.priceUsd !== null) {
    const src = a.marketPriceUsd !== null ? "Coingecko aggregated" : "on-chain DEX, no aggregated price";
    const parts = [`Price ${price(a.priceUsd)} (${src})`];
    if (a.marketPriceUsd !== null && a.dexPriceUsd !== null) parts.push(`on-chain DEX ${price(a.dexPriceUsd)}`, `gap ${pct(a.priceGap, 1)}`);
    if (a.pegDeviation !== null) parts.push(`${pct(a.pegDeviation, 2)} off 1 USD`);
    L.push(`  ${parts.join(" · ")}`);
  } else L.push(`  ${yellow(c.dataMode === "replay" ? "No price in the recorded data." : "No price on Coingecko.")}`);
  const value = [`Worth ${usd(c.amount.paperUsd)}`];
  if (c.amount.maxUsd !== null) value.push(`your limit ${usd(c.amount.maxUsd)}`);
  if (c.amount.exitUsd !== null) value.push(`sells for ${usd(c.amount.exitUsd)} on Jupiter${c.amount.haircut !== null && c.amount.haircut > 0.01 ? ` (${pct(c.amount.haircut, 1)} less)` : ""}`);
  L.push(`  ${value.join(" · ")}`);
  if (!a.known && (a.liquidityUsd !== null || a.volume24hUsd !== null)) {
    L.push(dim(`  Liquidity ${usd(a.liquidityUsd)} · 24 h volume ${usd(a.volume24hUsd)}${a.gtScore !== null ? ` · GT Score ${Math.round(a.gtScore)}` : ""}`));
  }
  L.push("");

  // The volume
  L.push(bold("THE VOLUME"));
  if (c.volume) {
    const v = c.volume;
    L.push(`  ${bold(vcol(v.verdict)(v.verdictLabel.toUpperCase()))}  ${v.trades ? `real volume ${pct(v.realShare)} of ${count(v.trades)} trades` : "no trades in the last 24 hours"}`);
    for (const f of v.topFindings) L.push(`    ${f}`);
    L.push(dim(`  Full report: npm run cli -- check ${a.mint}`));
  } else if (a.known) L.push(dim(`  Not checked: ${a.known.symbol} is a known payment token.`));
  else L.push(dim("  Not checked (the reasons below say why)."));
  L.push("");

  // The other side
  L.push(bold("THE OTHER SIDE"));
  const r = c.recipient;
  if (!r) L.push(dim(payer ? "  No recipient given, so it was not checked." : "  No wallet given."));
  else {
    L.push(`  ${cyan(r.address)}  ${dim(payer ? "who you pay" : "your wallet")}`);
    if (r.checked) {
      const age: string[] = [];
      if (r.firstSeenAt) age.push(`first seen ${ago(r.firstSeenAt)}`);
      if (r.moreThanLimit) age.push("more than 1,000 transactions");
      else if (r.signaturesSeen !== null) age.push(`${count(r.signaturesSeen)} transactions`);
      if (r.funder) age.push(`funded by ${short(r.funder)}`);
      if (age.length) L.push(`  ${age.join(" · ")}`);
      for (const t of r.recentTx) L.push(dim(`    ${short(t.signature, 6)}  ${t.at ? ago(t.at).padEnd(12) : "".padEnd(12)}  ${t.url}`));
      if (r.holdingsUsd !== null) {
        const top = r.topHoldings.slice(0, 4).map((h) => `${h.symbol} ${usd(h.valueUsd)}`).join(", ");
        L.push(`  Holdings ${usd(r.holdingsUsd)}${top ? `: ${top}` : ""}`);
      }
      if (r.realizedPnlUsd !== null || r.unrealizedPnlUsd !== null) L.push(`  Profit and loss: realised ${usd(r.realizedPnlUsd)}, unrealised ${usd(r.unrealizedPnlUsd)}`);
      if (r.inTape.length) L.push(`  In this token's trading: ${r.inTape.join(", ")}`);
    }
    if (r.note) L.push(dim(`  ${r.note}`));
  }
  L.push("");

  // Every reason, with the calls behind it
  L.push(`${bold("REASONS")}  ${dim("(Undertow's own rules, not Coingecko fields)")}`);
  for (const x of c.reasons) {
    L.push(`  ${mark(x.level)}  ${x.rule.padEnd(6)} ${x.text}`);
    if (x.callIds.length) L.push(dim(`                  receipts: ${x.callIds.join(", ")}`));
  }
  const cited = new Set(c.reasons.flatMap((x) => x.callIds));
  const calls = c.calls.filter((x) => cited.has(x.id));
  if (calls.length) {
    L.push("");
    L.push(bold("RECEIPTS"));
    for (const x of calls) {
      const path = x.path.length > 96 ? `${x.path.slice(0, 95)}…` : x.path;
      // Replay mode logs Jupiter and Solana with status 0: they were skipped, not recorded.
      const tag = x.source !== "replay" ? "" : x.status === 0 ? "  (not called in replay mode)" : "  (replay)";
      L.push(dim(`  ${x.id.padEnd(5)} ${x.service.padEnd(10)} ${String(x.status || "-").padEnd(4)} ${path}${tag}`));
    }
  }
  const n = (svc: string, one: string, many: string) => {
    const k = c.calls.filter((x) => x.service === svc).length;
    return `${k} ${k === 1 ? one : many}`;
  };
  L.push("");
  L.push(dim(`${n("coingecko", "Coingecko call", "Coingecko calls")} · ${n("solana-rpc", "Solana RPC call", "Solana RPC calls")} · ${n("jupiter", "Jupiter quote", "Jupiter quotes")}`));
  L.push(dim(`${c.note} Not financial advice.`));
  L.push(dim(c.attribution));
  L.push("");
  return L.join("\n");
}
