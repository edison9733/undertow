// Undertow's rules. Each finding states its rule and threshold, names the facts it uses, and carries
// its evidence (trades with Solana signatures, wallets, holders). Labels and verdicts are Undertow's
// own judgement, not Coingecko fields; the UI says so next to them.

import { MAJOR_MINTS, RULES } from "./config";
import { count, duration, pct, pct100, price, usd, ago } from "./format";
import { flipPairs } from "./tape";
import { Run } from "./run";
import type {
  Evidence,
  Finding,
  HolderInsight,
  LiquidityInsight,
  ReceiptCheck,
  SafetySnapshot,
  Severity,
  TapeSummary,
  TokenSnapshot,
  TradeRow,
  Verdict,
  WalletProfile,
  WalletTape,
} from "./types";

export interface FindingInput {
  token: TokenSnapshot;
  safety: SafetySnapshot;
  tape: TapeSummary;
  trades: TradeRow[];
  tapeWallets: WalletTape[];
  profiles: WalletProfile[];
  holders: HolderInsight;
  liquidity: LiquidityInsight;
  receipts: ReceiptCheck[];
  callIds: { token: string; info: string | null; trades: string[] };
}

const SEV_ORDER: Record<Severity, number> = { high: 0, medium: 1, low: 2, info: 3, good: 4 };
const signedUsd = (n: number) => (n > 0 ? `+${usd(n)}` : usd(n));
const authorityActive = (v: string | null) => v !== null && v !== "" && v.toLowerCase() !== "no" && v.toLowerCase() !== "false";

export function buildFindings(run: Run, x: FindingInput): { findings: Finding[]; verdict: Verdict; walletSummaries: Record<string, string> } {
  const { token, safety, tape, trades, tapeWallets, profiles, holders, liquidity, receipts } = x;
  const tradeCalls = x.callIds.trades.join(", ") || "none";
  const F = (id: string, label: string, value: Fact["value"], display: string, origin: Fact["origin"], basis: string) =>
    run.fact({ id, label, value, display, origin, basis });

  // ---- facts: market and safety (Coingecko fields) ----
  F("token", "Token", `${token.name} (${token.symbol})`, `${token.name} (${token.symbol})`, "coingecko", x.callIds.token);
  F("price", "Price", token.priceUsd, price(token.priceUsd), "coingecko", x.callIds.token);
  F("reserve", "Liquidity (token side, all pools)", token.reserveUsd, usd(token.reserveUsd), "coingecko", x.callIds.token);
  F("vol24", "Volume, 24 h", token.volume24hUsd, usd(token.volume24hUsd), "coingecko", x.callIds.token);
  F("fdv", "Fully diluted value", token.fdvUsd, usd(token.fdvUsd), "coingecko", x.callIds.token);
  const infoBasis = x.callIds.info ?? "unavailable";
  F("gt_score", "GT Score (Coingecko)", safety.gtScore, safety.gtScore === null ? "n/a" : `${Math.round(safety.gtScore)}/100`, "coingecko", infoBasis);
  F("mint_auth", "Mint authority", safety.mintAuthority, safety.mintAuthority === null ? "n/a" : authorityActive(safety.mintAuthority) ? "active" : "renounced", "coingecko", infoBasis);
  F("freeze_auth", "Freeze authority", safety.freezeAuthority, safety.freezeAuthority === null ? "n/a" : authorityActive(safety.freezeAuthority) ? "active" : "renounced", "coingecko", infoBasis);
  F("honeypot", "Honeypot check", safety.honeypot, safety.honeypot ?? "n/a", "coingecko", infoBasis);
  F("top10", "Top 10 holders' share of supply", holders.top10Pct, pct100(holders.top10Pct), "coingecko", infoBasis);
  F("dev_pct", "Developer holding", holders.devHoldingPct, pct100(holders.devHoldingPct), "coingecko", infoBasis);
  F("holders_count", "Holders", holders.holdersCount, count(holders.holdersCount), "coingecko", infoBasis);
  F(
    "holders_7d",
    "Change in holders, 7 days",
    holders.holdersChange7dPct,
    holders.holdersChange7dPct === null ? "n/a" : `${holders.holdersChange7dPct >= 0 ? "+" : ""}${pct(holders.holdersChange7dPct, 1)}`,
    "computed",
    "first and last point of the 7-day holders chart",
  );

  // ---- facts: the tape (computed from Coingecko trades) ----
  const tapeBasis = (what: string) => `${what}, from ${count(tape.trades)} trades (calls ${tradeCalls})`;
  const moments = tape.samples.filter((s) => s.trades > 0).length;
  const windowText =
    tape.coverage === "whole-day" ? "the whole last day" : tape.coverage === "sampled" ? `${moments} moments of the last day` : `the last ${duration(tape.minutes)}`;
  F(
    "window",
    "Which trades were read",
    windowText,
    windowText,
    "computed",
    tape.coverage === "sampled"
      ? `the latest trades plus 30-minute samples ${tape.samples.filter((s) => s.label !== "latest").map((s) => s.label).join(", ")} (calls ${tradeCalls})`
      : tape.coverage === "whole-day"
        ? `every trade of the last 24 h (calls ${tradeCalls})`
        : `newest minus oldest trade time (calls ${tradeCalls})`,
  );
  F("covered", "Time covered by the trades read", tape.minutes, duration(tape.minutes), "computed", tapeBasis("sum of each sample's span"));
  F("trades", "Trades read", tape.trades, count(tape.trades), "computed", tapeBasis("count"));
  F("wallets", "Wallets trading", tape.wallets, count(tape.wallets), "computed", tapeBasis("distinct tx_from_address"));
  F("volume", "Volume in the window", tape.volumeUsd, usd(tape.volumeUsd), "computed", tapeBasis("sum of volume_in_usd"));
  F("real_share", "Real volume", tape.realShare, pct(tape.realShare), "computed", tapeBasis("volume from wallets that are neither bots nor round-trips, over all volume"));
  F("bot_share", "Bot volume", tape.botShare, pct(tape.botShare), "computed", tapeBasis("volume from bot wallets over all volume"));
  F("churn_share", "Round-trip volume", tape.churnShare, pct(tape.churnShare), "computed", tapeBasis("volume from round-trip wallets over all volume"));
  F("real_usd", "Real volume, USD", tape.realUsd, usd(tape.realUsd), "computed", tapeBasis("sum"));
  F("bot_usd", "Bot volume, USD", tape.botUsd, usd(tape.botUsd), "computed", tapeBasis("sum"));
  F("churn_usd", "Round-trip volume, USD", tape.churnUsd, usd(tape.churnUsd), "computed", tapeBasis("sum"));
  F("real_net", "Net buying by real traders", tape.realNetUsd, signedUsd(tape.realNetUsd), "computed", tapeBasis("buys minus sells of real-trader wallets"));
  F("dust_share", "Trades under $1", tape.trades ? tape.dustTrades / tape.trades : null, pct(tape.trades ? tape.dustTrades / tape.trades : null), "computed", tapeBasis("share of trades under $1"));
  F("dust_count", "Dust trades", tape.dustTrades, count(tape.dustTrades), "computed", tapeBasis("trades under $1"));
  F("flips", "Same-block buy and sell", tape.flipBlocks, count(tape.flipBlocks), "computed", tapeBasis("blocks where one wallet both bought and sold"));
  F("top5_share", "Volume from the top 5 wallets", tape.top5Share, pct(tape.top5Share), "computed", tapeBasis("five largest wallets' volume over all volume"));
  F("bot_wallets", "Bot wallets", tape.botWallets, count(tape.botWallets), "computed", tapeBasis("count"));
  F("churn_wallets", "Round-trip wallets", tape.churnWallets, count(tape.churnWallets), "computed", tapeBasis("count"));
  F("real_wallets", "Real-trader wallets", tape.realWallets, count(tape.realWallets), "computed", tapeBasis("count"));

  // ---- per-wallet facts ----
  const walletSummaries: Record<string, string> = {};
  profiles.forEach((p, i) => {
    const k = `w${i + 1}`;
    const t = p.tape;
    F(`${k}_trades`, "Trades in the window", t.trades, count(t.trades), "computed", tapeBasis(`trades by ${p.address}`));
    F(`${k}_gross`, "Traded in the window", t.grossUsd, usd(t.grossUsd), "computed", tapeBasis(`buys plus sells by ${p.address}`));
    F(`${k}_net`, "Net in the window", t.netUsd, signedUsd(t.netUsd), "computed", tapeBasis(`buys minus sells by ${p.address}`));
    F(`${k}_gap`, "Median time between trades", t.medianGapSec, t.medianGapSec === null ? "n/a" : `${Math.round(t.medianGapSec)} s`, "computed", tapeBasis(`median gap for ${p.address}`));
    const h = p.history;
    if (h && h.callId) {
      F(`${k}_pnl`, "All-time realised profit (Coingecko)", h.realizedPnlUsd, h.realizedPnlUsd === null ? "n/a" : signedUsd(h.realizedPnlUsd), "coingecko", h.callId);
      F(`${k}_tokens`, "Tokens ever traded (Coingecko)", h.tokensTraded, count(h.tokensTraded), "coingecko", h.callId);
    }
    if (p.trace?.firstSeenAt) F(`${k}_age`, "First transaction on Solana", p.trace.firstSeenAt, ago(p.trace.firstSeenAt, Date.parse(tape.to) || Date.now()), "solana-rpc", p.trace.callIds.join(", "));
    if (p.holder) F(`${k}_hold`, "Share of supply held", p.holder.pct, pct100(p.holder.pct, 2), "coingecko", holders.callId ?? "unavailable");

    const parts: string[] = [];
    if (t.behaviour === "bot") parts.push(`Trades like a bot: {${k}_trades} trades, a median of {${k}_gap} apart.`);
    else if (t.behaviour === "churn") parts.push(`Bought and sold back: traded {${k}_gross}, net {${k}_net}.`);
    else parts.push(t.netUsd >= 0 ? `Net buyer: {${k}_net} over {${k}_trades} trades.` : `Net seller: {${k}_net} over {${k}_trades} trades.`);
    if (h?.callId && h.tokensTraded !== null) {
      if (h.tokensTraded <= RULES.newWalletMaxTokens) parts.push(`New wallet: has traded only {${k}_tokens} tokens ever.`);
      else parts.push(`History: {${k}_tokens} tokens traded, {${k}_pnl} realised.`);
    }
    if (p.trace?.firstSeenAt) parts.push(`First seen on Solana {${k}_age}.`);
    if (p.holder) parts.push(`Holds {${k}_hold} of supply${p.holder.buyCount === 0 ? ", and never bought on a DEX" : ""}.`);
    walletSummaries[p.address] = parts.join(" ");
  });

  const findings: Finding[] = [];
  const add = (fd: Finding) => findings.push(fd);
  const tradeEv = (t: TradeRow, note?: string): Evidence => ({ kind: "trade", trade: t, note });
  const enough = tape.trades >= RULES.minTradesForTape;

  // ---- authorities and honeypot ----
  // Bridged and issuer-backed tokens (bridged ZEC, tokenized stocks) keep these authorities by design.
  // When Coingecko lists the token or GeckoTerminal verifies it, say so instead of calling it a hard stop.
  const listedAs = token.coingeckoCoinId;
  const issuerBacked = Boolean(listedAs) || safety.verified === true || token.tokenizedAsset;
  if (issuerBacked) F("listed_as", "Coingecko coin id", listedAs, listedAs ?? "GeckoTerminal verified", "coingecko", infoBasis);
  const issuerNote = listedAs
    ? ` Coingecko lists it as "${listedAs}", so this is most likely ${/bridged|wrapped|wormhole/i.test(listedAs) ? "the bridge" : "the issuer"} that mints it: check that it is who you expect.`
    : " GeckoTerminal marks the token as verified, so this is most likely its issuer: check that it is who you expect.";
  const evidence: Evidence[] = [{ kind: "call", callId: infoBasis, note: "Coingecko token info" }];
  if (authorityActive(safety.mintAuthority))
    add(
      issuerBacked
        ? { id: "mint-authority", severity: "medium", title: "Mint authority is held by its issuer or bridge", detail: `Whoever holds it can create more tokens.${issuerNote}`, facts: ["mint_auth", "listed_as"], evidence, rule: "Active mint authority on a token Coingecko lists or GeckoTerminal verifies: medium, not a hard stop." }
        : { id: "mint-authority", severity: "high", title: "Mint authority is still active", detail: "Whoever holds it can create more tokens at any time. Mint authority: {mint_auth}.", facts: ["mint_auth"], evidence, rule: "Active mint authority on a token Coingecko does not list (Coingecko token info): a hard stop." },
    );
  if (authorityActive(safety.freezeAuthority))
    add(
      issuerBacked
        ? { id: "freeze-authority", severity: "medium", title: "Freeze authority is held by its issuer", detail: `Whoever holds it can freeze any holder's tokens.${issuerNote}`, facts: ["freeze_auth", "listed_as"], evidence, rule: "Active freeze authority on a token Coingecko lists or GeckoTerminal verifies: medium, not a hard stop." }
        : { id: "freeze-authority", severity: "high", title: "Freeze authority is still active", detail: "Whoever holds it can freeze any holder's tokens, so you may be unable to sell. Freeze authority: {freeze_auth}.", facts: ["freeze_auth"], evidence, rule: "Active freeze authority on a token Coingecko does not list (Coingecko token info): a hard stop." },
    );
  if (safety.honeypot === "true")
    add({ id: "honeypot", severity: "high", title: "Coingecko flags this token as a honeypot", detail: "Honeypot check: {honeypot}. Buying may work while selling does not.", facts: ["honeypot"], evidence: [{ kind: "call", callId: infoBasis, note: "Coingecko token info" }], rule: "Coingecko's is_honeypot is true." });

  // ---- established tokens: arbitrage and market-making bots are normal there ----
  const size = token.marketCapUsd ?? token.fdvUsd ?? 0;
  const established = !token.tokenizedAsset && (size >= RULES.establishedUsd || (holders.holdersCount ?? 0) >= RULES.establishedHolders);
  const capSev = (s: Severity): Severity => (established && s === "high" ? "medium" : s);
  if (established) {
    F("size", "Market cap (or FDV)", size || null, usd(size || null), "coingecko", x.callIds.token);
    add({
      id: "established-token",
      severity: "info",
      title: "A large, established token",
      detail: "With a market cap of {size} and {holders_count} holders, arbitrage and market-making bots normally make much of its on-chain volume, so bots and round trips matter less here than for a new token.",
      facts: ["size", "holders_count"],
      evidence: [],
      rule: `Market cap or FDV of ${usd(RULES.establishedUsd)}+, or ${count(RULES.establishedHolders)}+ holders (Coingecko). Bot and round-trip findings are capped at medium.`,
    });
  }

  // ---- bots ----
  const bots = tapeWallets.filter((w) => w.behaviour === "bot");
  const busiest = [...bots].sort((a, b) => b.trades - a.trades)[0];
  if (busiest && enough && (tape.botShare >= RULES.botShareMedium || bots.length >= RULES.botMinWallets)) {
    F("bot_top_trades", "Trades by the busiest bot", busiest.trades, count(busiest.trades), "computed", tapeBasis(`trades by ${busiest.address}`));
    F("bot_top_gap", "Busiest bot's median gap", busiest.medianGapSec, busiest.medianGapSec === null ? "n/a" : `${Math.round(busiest.medianGapSec)} s`, "computed", tapeBasis(`median gap for ${busiest.address}`));
    add({
      id: "bots",
      severity: capSev(tape.botShare >= RULES.botShareHigh ? "high" : tape.botShare >= RULES.botShareMedium ? "medium" : "low"),
      title: "Bots made {bot_share} of the volume",
      detail: "{bot_wallets} wallets traded at machine speed or in dust-sized trades, worth {bot_usd} across {window}. The busiest made {bot_top_trades} trades, a median of {bot_top_gap} apart.",
      facts: ["bot_share", "bot_wallets", "bot_usd", "window", "bot_top_trades", "bot_top_gap"],
      evidence: [
        ...bots.slice(0, 3).map((w): Evidence => ({ kind: "wallet", address: w.address, note: w.behaviourWhy })),
        ...busiest.tradeRefs.slice(0, 3).map((t) => tradeEv(t, "busiest bot")),
      ],
      rule: `A bot is a wallet with ${RULES.botMinTrades}+ trades in the window and a median gap of ${RULES.botMaxMedianGapSec} s or less, or ${RULES.botMinDust}+ trades under $${RULES.dustUsd}.`,
    });
  }

  // ---- round trips ----
  const churners = tapeWallets.filter((w) => w.behaviour === "churn");
  if (token.tokenizedAsset)
    add({
      id: "tokenized-asset",
      severity: "info",
      title: "This is a tokenized real-world asset",
      detail: "Its price follows an asset outside crypto, so market makers buy and sell all day to keep it in line. Round trips are expected here and are not, on their own, a sign of fake demand.",
      facts: [],
      evidence: [{ kind: "call", callId: infoBasis, note: `Coingecko categories: ${token.categories.join(", ") || "n/a"}` }],
      rule: "Coingecko categories or coin id mark it as a tokenized stock or real-world asset.",
    });

  if (enough && (tape.churnShare >= RULES.churnShareMedium || tape.flipBlocks >= RULES.flipMinBlocks)) {
    const pairs = flipPairs(trades, 3);
    add({
      id: "round-trips",
      severity: token.tokenizedAsset ? "info" : capSev(tape.churnShare >= RULES.churnShareHigh ? "high" : tape.churnShare >= RULES.churnShareMedium ? "medium" : "low"),
      title: "{churn_share} of the volume went in and straight back out",
      detail: token.tokenizedAsset
        ? "{churn_wallets} wallets bought and then sold back about the same amount, worth {churn_usd}, mostly market makers keeping the price in line. This volume moves no tokens to new owners."
        : "{churn_wallets} wallets bought and then sold back about the same amount, worth {churn_usd}. {flips} times a wallet bought and sold inside the same block. This volume moves no tokens to new owners.",
      facts: ["churn_share", "churn_wallets", "churn_usd", "flips"],
      evidence: [
        ...pairs.flatMap((p) => [tradeEv(p.buy, "same block: buy"), tradeEv(p.sell, "same block: sell")]),
        ...churners.slice(0, 3).map((w): Evidence => ({ kind: "wallet", address: w.address, note: w.behaviourWhy })),
      ],
      rule: `A round-trip wallet bought and sold in the same block, or made ${RULES.churnMinTrades}+ trades with net flow under ${RULES.churnMaxNetRatio * 100}% of what it traded.`,
    });
  }

  // ---- dust ----
  if (enough && tape.dustTrades / Math.max(tape.trades, 1) >= RULES.dustShareLow)
    add({
      id: "dust",
      severity: tape.dustTrades / tape.trades >= RULES.dustShareMedium ? "medium" : "low",
      title: "{dust_share} of trades were under $1",
      detail: "{dust_count} of {trades} trades were dust. They pad the trade count that screeners rank tokens by, without moving real money.",
      facts: ["dust_share", "dust_count", "trades"],
      evidence: trades.filter((t) => t.usd < RULES.dustUsd).slice(0, 4).map((t) => tradeEv(t, "dust trade")),
      rule: `Share of trades under $${RULES.dustUsd} is ${pct(RULES.dustShareLow)} or more.`,
    });

  // ---- concentration ----
  if (enough && tape.top5Share >= RULES.top5Low)
    add({
      id: "concentration",
      severity: tape.top5Share >= RULES.top5Medium ? "medium" : "low",
      title: "5 wallets made {top5_share} of the volume",
      detail: "Out of {wallets} wallets, the five largest traded {top5_share} of everything across {window}.",
      facts: ["top5_share", "wallets", "window"],
      evidence: tapeWallets.slice(0, 5).map((w): Evidence => ({ kind: "wallet", address: w.address, note: `${usd(w.grossUsd)} traded, ${w.behaviourWhy}` })),
      rule: `The five largest wallets made ${pct(RULES.top5Low)} or more of the volume read.`,
    });

  // ---- real volume is high ----
  if (enough && tape.realShare >= RULES.realGood)
    add({
      id: "real-volume",
      severity: "good",
      title: "Most of the volume is real: {real_share}",
      detail: "{real_wallets} wallets picked a side, buying or selling, without bot patterns or round trips. Net flow from them: {real_net}.",
      facts: ["real_share", "real_wallets", "real_net"],
      evidence: tapeWallets.filter((w) => w.behaviour === "directional").slice(0, 3).map((w): Evidence => ({ kind: "wallet", address: w.address, note: w.netUsd >= 0 ? `net buyer, ${signedUsd(w.netUsd)}` : `net seller, ${signedUsd(w.netUsd)}` })),
      rule: `${pct(RULES.realGood)} or more of the volume came from wallets that are neither bots nor round-trips.`,
    });

  // ---- proven traders ----
  const proven = profiles.filter((p) => p.labels.includes("proven-trader"));
  if (proven.length) {
    const net = proven.reduce((s, p) => s + p.tape.netUsd, 0);
    F("proven_count", "Proven traders among the biggest wallets", proven.length, count(proven.length), "computed", "wallets with $25K+ all-time realised profit over 20+ tokens (Coingecko wallet PnL)");
    F("proven_net", "Their net flow in the window", net, signedUsd(net), "computed", tapeBasis("buys minus sells of those wallets"));
    add({
      id: "proven-traders",
      severity: net >= 0 ? "good" : "low",
      title:
        proven.length === 1
          ? net >= 0
            ? "{proven_count} proven trader is net buying"
            : "{proven_count} proven trader is net selling"
          : net >= 0
            ? "{proven_count} proven traders are net buying"
            : "{proven_count} proven traders are net selling",
      detail: "Wallets with a long, profitable record on Solana moved {proven_net} on net in this window.",
      facts: ["proven_count", "proven_net"],
      evidence: proven.slice(0, 4).map((p): Evidence => ({ kind: "wallet", address: p.address, note: `${p.history?.realizedPnlUsd !== null ? signedUsd(p.history!.realizedPnlUsd!) : "n/a"} realised over ${count(p.history?.tokensTraded)} tokens; ${signedUsd(p.tape.netUsd)} here` })),
      rule: `Proven trader: $${RULES.provenMinRealizedUsd.toLocaleString("en-US")}+ all-time realised profit across ${RULES.provenMinTokens} to ${RULES.everythingMinTokens - 1} tokens (Coingecko wallet PnL), not a bot or round-tripper in this window, and under $${(RULES.marketMakerMinRealizedUsd / 1e6).toFixed(0)}M realised (above that it is a market maker).`,
    });
  }

  // ---- market makers and arbitrage bots (wallets that trade everything) ----
  const pros = profiles.filter((p) => p.labels.includes("trades-everything"));
  if (pros.length >= RULES.marketMakerMinWallets) {
    const vol = pros.reduce((s, p) => s + p.tape.grossUsd, 0);
    const share = tape.volumeUsd > 0 ? vol / tape.volumeUsd : 0;
    F("pro_count", "Biggest wallets that trade hundreds of tokens", pros.length, count(pros.length), "computed", `profiled wallets with ${RULES.everythingMinTokens}+ tokens ever traded (Coingecko wallet PnL)`);
    F("pro_share", "Their share of the volume", share, pct(share), "computed", tapeBasis("their buys plus sells over all volume"));
    add({
      id: "market-makers",
      severity: share >= RULES.marketMakerShareLow ? "low" : "info",
      title: "{pro_count} of the biggest wallets trade everything",
      detail: "Each has traded hundreds of different tokens or realised profits no person makes, the profile of market-making and arbitrage bots. They made {pro_share} of the volume, which says little about real interest in this token.",
      facts: ["pro_count", "pro_share"],
      evidence: pros.slice(0, 4).map((p): Evidence => {
        const r = p.history?.realizedPnlUsd ?? null;
        return { kind: "wallet", address: p.address, note: `${count(p.history?.tokensTraded)} tokens ever, ${r === null ? "n/a" : signedUsd(r)} realised (Coingecko); ${usd(p.tape.grossUsd)} traded here` };
      }),
      rule: `A wallet that has traded ${RULES.everythingMinTokens}+ different tokens or realised $${(RULES.marketMakerMinRealizedUsd / 1e6).toFixed(0)}M+ (Coingecko wallet PnL). Shown when ${RULES.marketMakerMinWallets}+ of the biggest wallets match.`,
    });
  }

  // ---- new wallets and shared funders ----
  const fresh = profiles.filter((p) => p.labels.includes("new-wallet"));
  if (fresh.length >= RULES.newWalletsMin) {
    const buys = fresh.reduce((s, p) => s + p.tape.buyUsd, 0);
    F("new_count", "Brand-new wallets among the biggest", fresh.length, count(fresh.length), "computed", "wallets that have traded 3 tokens or fewer ever (Coingecko wallet PnL)");
    F("new_buy_usd", "Their buys in the window", buys, usd(buys), "computed", tapeBasis("sum of buys by those wallets"));
    add({
      id: "new-wallets",
      severity: "medium",
      title: "{new_count} of the biggest wallets are brand new",
      detail: "They have traded 3 tokens or fewer, ever, and bought {new_buy_usd} here across {window}. Fresh wallets buying together is a common way to fake demand.",
      facts: ["new_count", "new_buy_usd", "window"],
      evidence: fresh.slice(0, 5).map((p): Evidence => ({ kind: "wallet", address: p.address, note: `${count(p.history?.tokensTraded)} tokens ever${p.trace?.firstSeenAt ? `, first seen ${ago(p.trace.firstSeenAt)}` : ""}` })),
      rule: `New wallet: ${RULES.newWalletMaxTokens} or fewer tokens ever traded (Coingecko wallet PnL). Shown when ${RULES.newWalletsMin}+ of the biggest wallets are new.`,
    });
  }
  const byFunder = new Map<string, WalletProfile[]>();
  for (const p of profiles) if (p.trace?.funder) byFunder.set(p.trace.funder, [...(byFunder.get(p.trace.funder) ?? []), p]);
  const cluster = [...byFunder.entries()].sort((a, b) => b[1].length - a[1].length)[0];
  if (cluster && cluster[1].length >= RULES.sharedFunderMin) {
    F("cluster_size", "Wallets funded by one wallet", cluster[1].length, count(cluster[1].length), "solana-rpc", cluster[1].flatMap((p) => p.trace?.callIds ?? []).join(", "));
    add({
      id: "shared-funder",
      severity: "high",
      title: "{cluster_size} of the top wallets were funded by the same wallet",
      detail: "Their first Solana transaction was a transfer from one address. Different-looking buyers with one source of money are usually one trader.",
      facts: ["cluster_size"],
      evidence: [
        { kind: "wallet", address: cluster[0], note: "funder" },
        ...cluster[1].map((p): Evidence => ({ kind: "wallet", address: p.address, note: `funded by ${cluster[0].slice(0, 4)}…` })),
      ],
      rule: "Two or more profiled wallets whose first transaction on Solana received SOL from the same address (Solana RPC).",
    });
  }

  // ---- holders ----
  if (holders.available && holders.gotWithoutBuyingPct >= RULES.gotWithoutBuyingMediumPct) {
    const sells = holders.gotWithoutBuying.reduce((s, h) => s + (h.sellCount ?? 0), 0);
    F("gwb_pct", "Supply held by wallets that never bought", holders.gotWithoutBuyingPct, pct100(holders.gotWithoutBuyingPct), "coingecko", holders.callId ?? "");
    F("gwb_count", "Such holders", holders.gotWithoutBuying.length, count(holders.gotWithoutBuying.length), "coingecko", holders.callId ?? "");
    F("gwb_sells", "Their sells", sells, count(sells), "coingecko", holders.callId ?? "");
    add({
      id: "got-without-buying",
      severity: holders.gotWithoutBuyingPct >= RULES.gotWithoutBuyingHighPct ? "high" : "medium",
      title: "Holders with {gwb_pct} of supply never bought it on a DEX",
      detail:
        holders.gotWithoutBuying.length === 1
          ? "{gwb_count} top holder received its tokens by transfer instead of buying, the usual sign of a team, insider or bundled sniper wallet. It has sold {gwb_sells} times."
          : "{gwb_count} top holders received their tokens by transfer instead of buying, the usual sign of team, insider or bundled sniper wallets. They have sold {gwb_sells} times.",
      facts: ["gwb_pct", "gwb_count", "gwb_sells"],
      evidence: holders.gotWithoutBuying.slice(0, 5).map((h): Evidence => ({ kind: "holder", holder: h, note: `holds ${pct100(h.pct, 2)}, 0 buys, ${count(h.sellCount)} sells` })),
      rule: `Top holders (Coingecko, labelled pools and exchanges excluded) with 0 DEX buys holding ${RULES.gotWithoutBuyingMinPct}%+ of supply, together ${RULES.gotWithoutBuyingMediumPct}% or more.`,
    });
  }
  if (holders.top10Pct !== null && holders.top10Pct >= RULES.top10Pct)
    add({ id: "top10", severity: "medium", title: "The top 10 holders own {top10} of supply", detail: "A few wallets can move the price on their own.", facts: ["top10"], evidence: holders.rows.slice(0, 5).map((h): Evidence => ({ kind: "holder", holder: h, note: `rank ${h.rank}, ${pct100(h.pct, 2)}` })), rule: `Top 10 share of ${RULES.top10Pct}% or more (Coingecko token info).` });
  if (holders.devHoldingPct !== null && holders.devHoldingPct >= RULES.devPct)
    add({ id: "dev-holding", severity: "medium", title: "The developer holds {dev_pct} of supply", detail: "Coingecko links this share to the token's developer address.", facts: ["dev_pct"], evidence: [{ kind: "call", callId: infoBasis, note: "Coingecko token info" }], rule: `Developer holding of ${RULES.devPct}% or more (Coingecko token info).` });
  if (holders.holdersChange7dPct !== null && holders.holdersChange7dPct <= RULES.holdersFall7d)
    add({ id: "holders-falling", severity: "medium", title: "Holders fell {holders_7d} in 7 days", detail: "More wallets left than arrived over the week.", facts: ["holders_7d"], evidence: [], rule: `Holder count down ${pct(-RULES.holdersFall7d)} or more over 7 days (Coingecko holders chart).` });
  if (holders.holdersChange7dPct !== null && holders.holdersChange7dPct >= RULES.holdersRise7d)
    add({ id: "holders-rising", severity: "good", title: "Holders grew {holders_7d} in 7 days", detail: "Now {holders_count} holders.", facts: ["holders_7d", "holders_count"], evidence: [], rule: `Holder count up ${pct(RULES.holdersRise7d)} or more over 7 days (Coingecko holders chart).` });

  // ---- liquidity ----
  if (liquidity.supported && liquidity.removes24hUsd > 0 && token.reserveUsd) {
    const share = liquidity.removes24hUsd / Math.max(token.reserveUsd, 1);
    F("lp_removed", "Liquidity removed in 24 h", liquidity.removes24hUsd, usd(liquidity.removes24hUsd), "coingecko", liquidity.callId ?? "");
    F("lp_removed_share", "Removed, as a share of liquidity now", share, pct(share), "computed", "liquidity removed in 24 h over current token-side reserve");
    if (share >= RULES.lpPulledMedium)
      add({ id: "liquidity-pulled", severity: share >= RULES.lpPulledHigh ? "high" : "medium", title: "{lp_removed} of liquidity was pulled in 24 hours", detail: "That is {lp_removed_share} of the liquidity left now. Thin liquidity makes the price easy to push and hard to exit.", facts: ["lp_removed", "lp_removed_share"], evidence: liquidity.events.filter((e) => e.kind === "remove").slice(0, 4).map((e): Evidence => ({ kind: "liquidity", event: e })), rule: `Liquidity removed in the last 24 h of ${pct(RULES.lpPulledMedium)} or more of current liquidity (Coingecko liquidity events).` });
  }
  if (token.reserveUsd !== null && token.reserveUsd < RULES.thinLiquidityUsd && !MAJOR_MINTS.has(token.mint))
    add({ id: "thin-liquidity", severity: "medium", title: "Thin liquidity: only {reserve} of the token in its pools", detail: "That counts the token's own side of every pool. A small trade can move the price a lot, and selling a position may be hard.", facts: ["reserve"], evidence: [], rule: `Total token-side liquidity under ${usd(RULES.thinLiquidityUsd)} (Coingecko).` });

  // ---- receipts ----
  const checked = receipts.filter((r) => r.status !== "unavailable");
  if (checked.length) {
    const ok = checked.filter((r) => r.status === "match").length;
    F("receipts_ok", "Receipts that match Solana", ok, count(ok), "solana-rpc", checked.map((r) => r.callId).join(", "));
    F("receipts_total", "Receipts checked", checked.length, count(checked.length), "solana-rpc", checked.map((r) => r.callId).join(", "));
    add({
      id: ok === checked.length ? "receipts-match" : "receipts-mismatch",
      severity: ok === checked.length ? "good" : "medium",
      title: ok === checked.length ? "{receipts_ok} of {receipts_total} receipts match Solana" : "Only {receipts_ok} of {receipts_total} receipts match Solana",
      detail:
        ok === checked.length
          ? "Undertow re-read these trades from Solana mainnet: the signer, the block time and the token balance change all match Coingecko's rows."
          : "Undertow re-read these trades from Solana mainnet and some did not match Coingecko's rows, so treat the numbers above with care.",
      facts: ["receipts_ok", "receipts_total"],
      evidence: checked.map((r): Evidence => ({ kind: "call", callId: r.callId ?? "", note: `${r.tx.slice(0, 8)}… ${r.status}: ${r.note}` })),
      rule: `Signer, block time (within ${RULES.receiptTimeSec} s) and token amount (within ${pct(RULES.receiptAmountTolerance, 1)} of what the wallet moved) must all match.`,
    });
  }

  if (tape.trades === 0)
    add({ id: "no-trades", severity: "medium", title: "No trades in the last 24 hours", detail: "Nobody is trading this token now, so there is nothing to read in the tape.", facts: [], evidence: [], rule: "Coingecko returned no trades for the last day." });

  findings.sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity]);

  // ---- verdict ----
  const highs = findings.filter((x2) => x2.severity === "high");
  const mediums = findings.filter((x2) => x2.severity === "medium");
  const hardStop = highs.some((x2) => ["mint-authority", "freeze-authority", "honeypot", "liquidity-pulled"].includes(x2.id));
  const staged = enough && tape.realShare < RULES.realAvoidBelow && !token.tokenizedAsset && !established;
  let level: Verdict["level"];
  if (hardStop || staged || highs.length >= 2) level = "avoid";
  else if (highs.length || mediums.length >= 2 || (enough && tape.realShare < RULES.realCautionBelow && !token.tokenizedAsset) || tape.trades === 0) level = "caution";
  else level = "clear";
  const verdict: Verdict = {
    level,
    label: level === "avoid" ? "Avoid" : level === "caution" ? "Caution" : "Clear",
    reasons: findings.filter((x2) => x2.severity !== "good" && x2.severity !== "info").slice(0, 4).map((x2) => x2.id),
  };
  F("verdict", "Undertow verdict", verdict.label, verdict.label, "computed", "Undertow's rules: see each finding");
  return { findings, verdict, walletSummaries };
}

type Fact = import("./types").Fact;
