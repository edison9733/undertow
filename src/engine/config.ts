import path from "node:path";

export type DataMode = "live" | "record" | "replay";

export interface EngineConfig {
  cgKey: string | null;
  cgPlan: "pro" | "demo";
  cgBase: string;
  cgHeader: string;
  mode: DataMode;
  fixturesDir: string;
  rpcUrl: string;
  /** Asked as well when `rpcUrl` is slow, rate limited or down (see SolanaRpc.askBoth). Public: it never carries a key. */
  rpcBackupUrl?: string | null;
  anthropicKey: string | null;
  model: string;
  webhookUrl: string | null;
}

function clean(v: string | undefined): string | null {
  const t = (v ?? "").trim();
  return t.length ? t : null;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): EngineConfig {
  const cgKey = clean(env.COINGECKO_API_KEY);
  const cgPlan = clean(env.COINGECKO_PLAN) === "demo" ? "demo" : "pro";
  const requested = clean(env.UNDERTOW_DATA);
  let mode: DataMode;
  if (requested === "replay" || requested === "record" || requested === "live") mode = requested;
  else mode = cgKey ? "live" : "replay";
  if (mode !== "replay" && !cgKey) mode = "replay"; // no key: never call the API
  return {
    cgKey,
    cgPlan,
    cgBase: cgPlan === "demo" ? "https://api.coingecko.com/api/v3" : "https://pro-api.coingecko.com/api/v3",
    cgHeader: cgPlan === "demo" ? "x-cg-demo-api-key" : "x-cg-pro-api-key",
    mode,
    fixturesDir: clean(env.UNDERTOW_FIXTURES) ?? path.join(process.cwd(), "fixtures", "recorded"),
    rpcUrl: clean(env.SOLANA_RPC_URL) ?? "https://api.mainnet-beta.solana.com",
    rpcBackupUrl: "https://solana-rpc.publicnode.com",
    anthropicKey: clean(env.ANTHROPIC_API_KEY),
    model: clean(env.UNDERTOW_MODEL) ?? "claude-opus-5-5",
    webhookUrl: clean(env.UNDERTOW_WEBHOOK_URL),
  };
}

/** Undertow's own thresholds. They are ours, not Coingecko fields, and the UI says so. */
export const RULES = {
  dustUsd: 1, // a trade under 1 USD is "dust"
  botMinTrades: 10, // a wallet with at least this many trades in the window ...
  botMaxMedianGapSec: 6, // ... and a median gap this short trades at machine speed
  botMinDust: 5, // or one that sends this many dust trades
  churnMaxNetRatio: 0.2, // bought and sold back: |net| at most 20% of what it traded
  churnMinTrades: 3,
  provenMinRealizedUsd: 25_000,
  provenMinTokens: 20,
  losingMaxRealizedUsd: -10_000,
  newWalletMaxTokens: 3,
  everythingMinTokens: 500,
  marketMakerMinRealizedUsd: 50_000_000, // realised profit this large is a market maker or bot, not a person

  netFlowUsd: 500, // net buyer / net seller label in the window
  gotWithoutBuyingMinPct: 0.5,
  bigUnrealizedUsd: 10_000,
  profileWallets: 10,
  traceWallets: 6,
  receipts: 5,

  // findings and verdict (shares are 0..1, holder shares are % of supply)
  minTradesForTape: 30, // tape findings need at least this many trades
  botShareMedium: 0.15,
  botShareHigh: 0.4,
  botMinWallets: 3,
  churnShareMedium: 0.15,
  churnShareHigh: 0.35,
  flipMinBlocks: 5,
  dustShareLow: 0.2,
  dustShareMedium: 0.4,
  top5Low: 0.5,
  top5Medium: 0.7,
  realGood: 0.7,
  realAvoidBelow: 0.25,
  realCautionBelow: 0.5,
  marketMakerMinWallets: 2,
  marketMakerShareLow: 0.3,
  newWalletsMin: 2,
  sharedFunderMin: 2,
  gotWithoutBuyingMediumPct: 2,
  gotWithoutBuyingHighPct: 5,
  top10Pct: 50,
  devPct: 5,
  holdersFall7d: -0.1,
  holdersRise7d: 0.2,
  lpPulledMedium: 0.1,
  lpPulledHigh: 0.3,
  thinLiquidityUsd: 10_000,
  establishedUsd: 100_000_000,
  establishedHolders: 50_000,
  receiptTimeSec: 2,
  receiptAmountTolerance: 0.005, // of everything the wallet moved in the transaction

  // swap guard
  guardDeviationWarn: -0.02,
  guardDeviationBlock: -0.05,
  guardImpactWarn: 0.015,
  guardImpactBlock: 0.05,

  // payment check (PAY-n rules in pay-check.ts); shares are 0..1
  payPegWarn: 0.005, // a stablecoin more than 0.5% off 1 USD: warn (DEX prices of USDC sit about 0.15% off)
  payPegBlock: 0.02, // more than 2% off: it is not holding its peg, block
  payPriceGapWarn: 0.05, // Coingecko's aggregated price and the on-chain DEX price disagree by more than 5%
  payPriceGapBlock: 0.2, // more than 20%: one of the two prices is not real (blocks the payee, warns the payer)
  payExitWarn: 0.1, // selling it for USDC through Jupiter returns over 10% less than its paper value
  payExitBlock: 0.3, // over 30% less: the paper price has no exit behind it
  payNewWalletHours: 24, // a recipient first seen on Solana less than this many hours ago is brand new

  // goods check (goods-check.ts): how far a delivered number may sit from Coingecko's reading now.
  // Goods say when they were made, so some drift is expected: inside "ok" it is reported, not failed.
  goodsPriceOk: 0.05, // price within 5% of now: confirmed
  goodsPriceFalse: 0.2, // more than 20% off: false (5 to 20%: differs)
  goodsMarketOk: 0.25, // liquidity and 24 h volume move faster: within 25% is confirmed
  goodsMarketFalse: 0.6, // more than 60% off: false (25 to 60%: differs)
  // Goods older than this are compared with a market that has had hours to move: past the "ok" band
  // they differ, never false (a buyer checks within Tessera's hold window, minutes after delivery).
  goodsFreshHours: 1,
  // The real-volume share is re-read on the very trades the delivery measured (its newest trade is
  // volume.to), so it does not drift; on 3 Dec 2026 honest TRUMP deliveries 10 minutes to 9 hours
  // old re-read 0 points apart. Read from fresh trades instead, it moved up to 18 points in minutes.
  goodsShareOk: 0.15, // real-volume share (0..1) within 0.15 of Undertow's re-read: confirmed
  goodsShareFalse: 0.3, // more than 0.30 off: false (0.15 to 0.30: differs)
} as const;

export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
// Tether's Solana mint. An earlier value here (…4wGFn5KF4PNMQf) was wrong: Coingecko returns 404 for it.
export const USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
export const PYUSD_MINT = "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo";
export const MAJOR_MINTS = new Set([SOL_MINT, USDC_MINT, USDT_MINT]);

export interface KnownToken {
  symbol: string;
  name: string;
  mint: string; // the issuer's canonical Solana mint
  decimals: number;
  stable: boolean; // pegged to 1 USD
  coingeckoId: string;
  issuerMint: string; // how the payment check names the canonical mint, e.g. "Circle's mint"
}

/** The tokens agents actually pay in. A token using one of these symbols on another mint is a look-alike. */
export const KNOWN_TOKENS: readonly KnownToken[] = [
  { symbol: "USDC", name: "USD Coin", mint: USDC_MINT, decimals: 6, stable: true, coingeckoId: "usd-coin", issuerMint: "Circle's mint" },
  { symbol: "USDT", name: "Tether USD", mint: USDT_MINT, decimals: 6, stable: true, coingeckoId: "tether", issuerMint: "Tether's Solana mint" },
  { symbol: "PYUSD", name: "PayPal USD", mint: PYUSD_MINT, decimals: 6, stable: true, coingeckoId: "paypal-usd", issuerMint: "the PayPal USD (Paxos) mint" },
  { symbol: "SOL", name: "Wrapped SOL", mint: SOL_MINT, decimals: 9, stable: false, coingeckoId: "solana", issuerMint: "the wrapped SOL mint" },
];

export const DEVNET_USDC_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";

/**
 * Devnet tokens with no market of their own, valued as the mainnet token they stand for. Coingecko
 * indexes mainnet only, so Circle's devnet USDC (what x402 and Tessera use in tests) is priced as USDC.
 */
export const DEVNET_TOKENS: Readonly<Record<string, { mainnetMint: string; symbol: string; note: string }>> = {
  [DEVNET_USDC_MINT]: {
    mainnetMint: USDC_MINT,
    symbol: "USDC",
    note: "This is Circle's devnet USDC. Devnet tokens have no market, so it is valued as mainnet USDC.",
  },
};
