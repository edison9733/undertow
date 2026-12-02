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
} as const;

export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY4wGFn5KF4PNMQf";
export const MAJOR_MINTS = new Set([SOL_MINT, USDC_MINT, USDT_MINT]);
