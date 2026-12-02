// Shared types for the Undertow engine. Everything the web app, the CLI and the MCP server show
// comes from a Report built by analyze.ts. Numbers shown to people are Facts, so each one can be
// traced to the Coingecko call, Solana RPC call or formula that produced it.

export type Severity = "high" | "medium" | "low" | "good" | "info";
export type VerdictLevel = "clear" | "caution" | "avoid";
export type DataSource = "live" | "replay" | "cache";

/** One HTTP request made during a run (Coingecko, Solana RPC or Jupiter). Never contains a key. */
export interface CallRecord {
  id: string; // c1, c2, ... for Coingecko; r1, r2 ... for Solana RPC; j1 ... for Jupiter
  service: "coingecko" | "solana-rpc" | "jupiter";
  path: string; // path and query for Coingecko, method name for RPC
  status: number;
  ms: number;
  at: string; // ISO time the response arrived (or was recorded)
  source: DataSource;
}

/** A number or short value that may appear in the UI, the CLI or the brief. */
export interface Fact {
  id: string;
  label: string;
  value: number | string | boolean | null;
  display: string; // already formatted for people, e.g. "41%", "$12.4K", "20 min"
  origin: "coingecko" | "computed" | "solana-rpc" | "jupiter";
  /** Call ids for Coingecko/RPC facts, or a plain-words formula for computed ones. */
  basis: string;
}

/** One swap as Coingecko reports it, with numbers parsed. */
export interface TradeRow {
  tx: string;
  wallet: string;
  side: "buy" | "sell";
  usd: number;
  tokenAmount: number; // amount of the analysed token bought (buy) or sold (sell)
  at: string; // ISO
  ts: number; // unix seconds
  block: number;
  pool: string | null;
  dex: string | null;
  priceUsd: number | null; // price of the analysed token in this trade
}

export type Behaviour = "bot" | "churn" | "directional";

export interface WalletTape {
  address: string;
  trades: number;
  buys: number;
  sells: number;
  buyUsd: number;
  sellUsd: number;
  grossUsd: number;
  netUsd: number; // buyUsd - sellUsd
  tokenNet: number;
  firstAt: string;
  lastAt: string;
  medianGapSec: number | null;
  dustTrades: number;
  flipBlocks: number; // blocks where this wallet both bought and sold
  behaviour: Behaviour;
  behaviourWhy: string;
  tradeRefs: TradeRow[]; // this wallet's trades in the window, newest first (capped)
}

export interface TapeSample {
  label: string; // "latest", "6 h earlier", ...
  from: string;
  to: string;
  trades: number;
  callId: string | null;
}

export interface TapeSummary {
  from: string;
  to: string;
  minutes: number; // minutes actually covered (sum of the samples' spans)
  coverage: "latest" | "sampled" | "whole-day";
  samples: TapeSample[];
  trades: number;
  wallets: number;
  volumeUsd: number;
  buyUsd: number;
  sellUsd: number;
  dustTrades: number;
  flipBlocks: number;
  multiSwapTxs: number;
  realUsd: number;
  botUsd: number;
  churnUsd: number;
  realShare: number; // 0..1 of volume
  botShare: number;
  churnShare: number;
  realNetUsd: number; // net buying (+) or selling (-) by directional wallets
  top5Share: number;
  botWallets: number;
  churnWallets: number;
  realWallets: number;
  pagesRead: number;
  reachedEnd: boolean; // true when the window covers all trades of the period asked for
}

export type WalletLabel =
  | "bot"
  | "round-trip"
  | "proven-trader"
  | "losing-trader"
  | "new-wallet"
  | "trades-everything"
  | "top-holder"
  | "got-without-buying"
  | "net-buyer"
  | "net-seller";

export interface WalletHistory {
  realizedPnlUsd: number | null;
  unrealizedPnlUsd: number | null;
  tokensTraded: number | null;
  callId: string | null;
  error?: string;
}

export interface WalletTrace {
  firstSeenAt: string | null; // oldest signature found (only when the wallet has fewer than 1,000)
  signaturesSeen: number;
  moreThanLimit: boolean;
  funder: string | null; // who sent the first SOL, when it could be read
  callIds: string[];
  error?: string;
}

export interface WalletProfile {
  address: string;
  tape: WalletTape;
  history: WalletHistory | null;
  trace: WalletTrace | null;
  holder: HolderRow | null;
  labels: WalletLabel[];
  summary: string; // one plain sentence, no unchecked numbers (built from facts)
}

export interface HolderRow {
  rank: number;
  address: string;
  label: string | null;
  pct: number; // of supply
  valueUsd: number | null;
  buyCount: number | null;
  sellCount: number | null;
  avgBuyPriceUsd: number | null;
  realizedPnlUsd: number | null;
  unrealizedPnlUsd: number | null;
}

export interface HolderInsight {
  available: boolean;
  callId: string | null;
  top10Pct: number | null;
  devHoldingPct: number | null;
  holdersCount: number | null;
  holdersChange7dPct: number | null;
  rows: HolderRow[];
  gotWithoutBuying: HolderRow[]; // never bought on a DEX, hold >= 0.5% of supply
  gotWithoutBuyingPct: number;
  bigUnrealized: HolderRow[];
  error?: string;
}

export interface LiquidityEvent {
  tx: string;
  wallet: string;
  kind: "add" | "remove";
  usd: number;
  at: string;
}

export interface LiquidityInsight {
  supported: boolean; // Coingecko liquidity events cover PumpSwap and Meteora DAMM v2 pools on Solana
  pool: string | null;
  dex: string | null;
  events: LiquidityEvent[];
  removes24hUsd: number;
  adds24hUsd: number;
  callId: string | null;
  error?: string;
}

export interface TokenSnapshot {
  mint: string;
  name: string;
  symbol: string;
  decimals: number | null;
  imageUrl: string | null;
  priceUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  reserveUsd: number | null;
  volume24hUsd: number | null;
  coingeckoCoinId: string | null;
  topPool: { address: string; dex: string | null; name: string | null } | null;
  pools: string[];
  launchpad: string | null;
  categories: string[]; // Coingecko / GeckoTerminal categories from token info
  tokenizedAsset: boolean; // tokenized stock or other real-world asset: market makers round-trip by design
}

export interface SafetySnapshot {
  gtScore: number | null;
  mintAuthority: string | null; // as Coingecko returns it, e.g. "no"
  freezeAuthority: string | null;
  honeypot: string | null; // "true" | "false" | "unknown"
  verified: boolean | null;
}

export type Evidence =
  | { kind: "trade"; trade: TradeRow; note?: string }
  | { kind: "wallet"; address: string; note: string }
  | { kind: "holder"; holder: HolderRow; note: string }
  | { kind: "liquidity"; event: LiquidityEvent }
  | { kind: "call"; callId: string; note: string };

export interface Finding {
  id: string;
  severity: Severity;
  title: string; // may contain {fact} slots
  detail: string; // may contain {fact} slots
  facts: string[];
  evidence: Evidence[];
  rule: string; // the rule in plain words, with its threshold
}

export interface Verdict {
  level: VerdictLevel;
  label: string; // "Clear", "Caution", "Avoid"
  reasons: string[]; // finding ids, most important first
}

export interface ReceiptCheck {
  tx: string;
  wallet: string;
  side: "buy" | "sell";
  status: "match" | "mismatch" | "unavailable";
  checks: { found: boolean; succeeded: boolean | null; signer: boolean | null; time: boolean | null; amount: boolean | null };
  expectedTokenDelta: number;
  chainTokenDelta: number | null;
  chainBlockTime: number | null;
  callId: string | null;
  note: string;
}

export interface Brief {
  sentences: string[]; // with {fact} slots; render with renderSlots()
  writer: "template" | string; // "template" or the Claude model id
  note?: string; // why the template was used, when Claude was asked but failed
}

/** A Solana token found by name or ticker search. */
export interface Candidate {
  mint: string;
  name: string;
  symbol: string;
  pool: string;
  dex: string | null;
  reserveUsd: number;
  volume24hUsd: number;
}

export interface Report {
  version: 1;
  generatedAt: string;
  query: string;
  depth: "full" | "quick";
  /** How the query became a mint. For a ticker search, the other tokens that matched (most liquid first). */
  match: { via: "mint" | "pool" | "search"; others: Candidate[] };
  data: { mode: "live" | "replay"; recordedAt: string | null };
  token: TokenSnapshot;
  safety: SafetySnapshot;
  tape: TapeSummary;
  wallets: WalletProfile[];
  holders: HolderInsight;
  liquidity: LiquidityInsight;
  receipts: ReceiptCheck[];
  findings: Finding[];
  verdict: Verdict;
  facts: Record<string, Fact>;
  brief: Brief;
  calls: CallRecord[];
  notes: string[]; // anything that was unavailable or skipped, in plain words
}

export type StepStatus = "start" | "done" | "warn" | "skip";
export interface StepEvent {
  type: "step";
  step: string;
  label: string;
  status: StepStatus;
  detail?: string;
}
export type RunEvent = StepEvent | { type: "report"; report: Report } | { type: "error"; message: string };
