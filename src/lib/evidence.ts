// Every outside number on the site, with its source, in one place, so a number and its link cannot
// drift apart. A page cites a number with <Src id="A1" /> (src/components/ui/Src.tsx).
//
// EVIDENCE: verified public evidence, keyed by the ids of the evidence table (section 1, 2 Dec 2026).
// `url`, `publisher`, `date` and `figure` are copied from the table exactly. `month` comes from the
// date column; a page with no date of its own (docs, a price list) carries the month it was read.
// `claim` is the table's wording, trimmed for a link's title.
//
// OWN: Undertow's own measurements (U1 to U4). Each one goes on the site with its label, exactly.

export type Evidence = {
  readonly id: string;
  /** What the source shows. Src uses it as the link's title. */
  readonly claim: string;
  /** The number, exactly as the evidence table gives it. */
  readonly figure: string;
  /** The table's date column, exactly. */
  readonly date: string;
  /** Short month and year for the link text, such as "Sep 2026". */
  readonly month: string;
  readonly publisher: string;
  readonly url: string;
};

const BITQUERY_SOLANA = "https://bitquery.io/investigations/solana-volume-bots";
const GT_SCORE = "https://support.coingecko.com/hc/en-us/articles/38381394237593-What-is-the-GT-Score-How-is-the-GT-Score-calculated";
const THE_BLOCK_WALLETS = "https://www.theblock.co/post/389524/coinbase-rolls-out-ai-tool-to-give-any-agent-a-wallet";
const TRM = "https://www.trmlabs.com/trm-tech-blog/whos-actually-paying-measuring-ai-agent-payments-onchain";
const CSA = "https://labs.cloudsecurityalliance.org/research/csa-research-note-x402-agent-payment-sdk-flaws-20261025-csa/";

export const EVIDENCE = {
  // ---------- fake volume, and the lists that rank on it ----------
  A1: {
    id: "A1",
    claim:
      "Bitquery's rules-based tests classed most of the Solana DEX volume it could price over 30 days as not real trading. Bitquery calls it a floor and an inference, not a finding about anyone's intent",
    figure: "117.7B of 201.4B USD (58%)",
    date: "24 Aug to 22 Sep 2026; verified 23 Sep 2026",
    month: "Sep 2026",
    publisher: "Bitquery",
    url: BITQUERY_SOLANA,
  },
  A4: {
    id: "A4",
    claim: "Solana had the highest flagged share of six chains; Bitquery ran the fewest of its checks on Solana, so its share is the least tested",
    figure: "58.4% on Solana vs 19.0% on the five others combined",
    date: "24 Aug to 22 Sep 2026; measured 24 Sep 2026",
    month: "Sep 2026",
    publisher: "Bitquery",
    url: "https://bitquery.io/investigations/crypto-wash-trading-six-chains",
  },
  A9: {
    id: "A9",
    claim: "Study of 15.2M pump.fun coins: lower bound of wash trades",
    figure: "At least 17% of trading transactions",
    date: "9 Sep 2026",
    month: "Sep 2026",
    publisher: "arXiv (Szwajcok et al.)",
    url: "https://arxiv.org/html/2609.10246",
  },
  A13: {
    id: "A13",
    claim: "Chainalysis's narrower heuristics on Ethereum, BNB Smart Chain and Base; Solana not mentioned",
    figure: "Up to 2.57B USD (an upper bound); 0.035% and 0.046% of DEX volume (Nov 2024)",
    date: "29 Jan 2025, updated 13 Feb 2025",
    month: "Jan 2025",
    publisher: "Chainalysis",
    url: "https://www.chainalysis.com/blog/crypto-market-manipulation-wash-trading-pump-and-dump-2025/",
  },
  A15: {
    id: "A15",
    claim: "Public volume-bot price list; the page says it does not create real buyers",
    figure: "100,000 USD of volume for 2.1 SOL",
    date: "Read 2 Dec 2026",
    month: "Dec 2026",
    publisher: "SolanaVolumeBot.com (vendor)",
    url: "https://solanavolumebot.com/",
  },
  B6: {
    id: "B6",
    claim: "DEX Screener's Trending Score uses volume, transactions and unique makers; the page states no fake-volume filter",
    figure: "Five market-activity inputs",
    date: "Read 2 Dec 2026",
    month: "Dec 2026",
    publisher: "DEX Screener docs",
    url: "https://docs.dexscreener.com/trending",
  },
  C9: {
    id: "C9",
    claim: "Solana Agent Kit: 60+ actions, including Coingecko trending tokens and pools",
    figure: "60+ actions",
    date: "Read 2 Dec 2026",
    month: "Dec 2026",
    publisher: "SendAI (GitHub)",
    url: "https://github.com/sendaifun/solana-agent-kit",
  },
  C12: {
    id: "C12",
    claim: "GeckoTerminal trending pools are ranked partly on volume and transactions (pools, not tokens)",
    figure: "Weights not published",
    date: "Read 2 Dec 2026",
    month: "Dec 2026",
    publisher: "Coingecko API docs",
    url: "https://docs.coingecko.com/reference/trending-pools-network.md",
  },
  C13: {
    id: "C13",
    claim: "Peer-reviewed (USENIX Security '26): wash trading raises a coin's rank on volume-sorted lists such as DexScreener",
    figure: "Median 1,772% one-day volume jump",
    date: "USENIX Security '26",
    // The table gives the venue, not a month.
    month: "2026",
    publisher: "arXiv 2507.01963",
    url: "https://arxiv.org/html/2507.01963v2",
  },

  // ---------- what other tools give an agent ----------
  C20: {
    id: "C20",
    claim: "Webacy Trading Lite: a Solana pre-trade risk endpoint (risk score, honeypot, liquidity, holders)",
    figure: "Under 200 ms (claimed)",
    date: "Read 2 Dec 2026",
    month: "Dec 2026",
    publisher: "Webacy docs",
    url: "https://docs.webacy.com/agentic/trading-bot-risk-engine",
  },
  D3: {
    id: "D3",
    claim: "GT Score counts 24 h volume and unique traders as positives",
    figure: "No wash adjustment described",
    date: "About 23 Nov 2026",
    month: "Nov 2026",
    publisher: "CoinGecko (GeckoTerminal)",
    url: GT_SCORE,
  },
  D4: {
    id: "D4",
    claim: "GT Score on Solana includes cluster, sniper and bundler shares",
    figure: "Three Solana signals",
    date: "About 23 Nov 2026",
    month: "Nov 2026",
    publisher: "CoinGecko (GeckoTerminal)",
    url: GT_SCORE,
  },
  D5: {
    id: "D5",
    claim: "GT Score page: sophisticated manipulation may not be caught",
    figure: "No wash detection claimed",
    date: "About 23 Nov 2026",
    month: "Nov 2026",
    publisher: "CoinGecko (GeckoTerminal)",
    url: GT_SCORE,
  },
  D9: {
    id: "D9",
    claim: "GMGN agent API: is_wash_trading true/false; method not stated",
    figure: "Boolean",
    date: "File changed 13 Nov 2026",
    month: "Nov 2026",
    publisher: "GMGN.AI",
    url: "https://raw.githubusercontent.com/GMGNAI/gmgn-skills/HEAD/skills/gmgn-market/SKILL.md",
  },
  D16: {
    id: "D16",
    claim: 'RugCheck detects wash-trading "trade networks"',
    figure: "Listed in insider-network analysis",
    date: "Read 2 Dec 2026",
    month: "Dec 2026",
    publisher: "FluxRPC (RugCheck API docs)",
    url: "https://fluxrpc.com/docs/rugcheck",
  },
  D37: {
    id: "D37",
    claim: 'Mobula serves "organic" volume with bots and MEV filtered out; "organic" not defined',
    figure: "Windows 1 min to 24 h",
    date: "Read 2 Dec 2026",
    month: "Dec 2026",
    publisher: "Mobula",
    url: "https://docs.mobula.io/spot/streams/pulse-stream-v2.md",
  },
  D38: {
    id: "D38",
    claim: "Jupiter Organic Score 0 to 100; non-organic wallets left out; no published thresholds",
    figure: "0 to 100",
    date: "26 Mar 2026",
    month: "Mar 2026",
    publisher: "Jupiter",
    url: "https://developers.jup.ag/blog/what-is-organic-score",
  },

  // ---------- the market ----------
  C4: {
    id: "C4",
    claim: "Solana's share of x402 transactions in four weeks (Artemis data; counts all x402 transactions, including activity that is not agents buying)",
    figure: "76%; 23.2M transactions",
    date: "4 weeks to 22 Sep 2026",
    month: "Sep 2026",
    publisher: "Solana Compass (Artemis data)",
    url: "https://solanacompass.com/news/solana-processes-76-of-all-x402-ai-agent-transactions-232-million-in-four-weeks",
  },
  C11: {
    id: "C11",
    claim: "Coinbase Agentic Wallets let agents hold funds, pay and trade, with Solana at launch",
    figure: "Solana supported",
    date: "11 Feb 2026",
    month: "Feb 2026",
    publisher: "The Block",
    url: THE_BLOCK_WALLETS,
  },
  E1: {
    id: "E1",
    claim: "Solana DEX volume, last 30 days, all traders (agents and everyone else)",
    figure: "44.39B USD",
    date: "Retrieved 2 Dec 2026",
    month: "Dec 2026",
    publisher: "DefiLlama",
    url: "https://api.llama.fi/overview/dexs/solana?excludeTotalDataChart=true&excludeTotalDataChartBreakdown=true",
  },
  F1: {
    id: "F1",
    claim: "x402 settled volume and transactions since May 2025, through known facilitators on Base, Solana and Polygon; 99.6% in USDC",
    figure: "52.7M USD; 198.9M transactions",
    date: "9 Sep 2026",
    month: "Sep 2026",
    publisher: "TRM Labs",
    url: TRM,
  },
  F2: {
    id: "F2",
    claim:
      "TRM screened out self-payment, bulk flows and sellers with few buyers: about half of settled volume fell away (25.62M USD remains). Two tests put the share that looks agentic at 0.6% to 7.5%; agent-driven volume about 5,000 to 11,000 USD a month",
    figure: "0.6% to 7.5%; 5,000 to 11,000 USD a month",
    date: "9 Sep 2026",
    month: "Sep 2026",
    publisher: "TRM Labs",
    url: TRM,
  },
  F3: {
    id: "F3",
    claim: "Share of x402 transactions that were illegitimate, mostly leaderboard gaming (Artemis analyst, via Bankless)",
    figure: "47% of transactions; 14% of dollar volume",
    date: "19 Dec 2025",
    month: "Dec 2025",
    publisher: "Bankless",
    url: "https://www.bankless.com/read/x402-v2-and-the-road-to-agentic-commerce",
  },

  // ---------- payments: what the bill claims, and who checks what ----------
  F6: {
    id: "F6",
    claim: "Visa Trusted Agent Protocol: agent signatures to tell trusted agents from bots",
    figure: "Agent-specific signatures",
    date: "17 Oct 2025",
    month: "Oct 2025",
    publisher: "Visa",
    url: "https://www.visa.com/en-ua/newsroom/visa-trusted-agent-protocol",
  },
  F7: {
    id: "F7",
    claim: "Mastercard Agent Pay: registered and verified agents",
    figure: "Agentic Tokens",
    date: "29 Apr 2025",
    month: "Apr 2025",
    publisher: "Mastercard",
    url: "https://newsroom.mastercard.com/news/press/2025/april/mastercard-unveils-agent-pay-pioneering-agentic-payments-technology-to-power-commerce-in-the-age-of-ai",
  },
  F11: {
    id: "F11",
    claim: "Coinbase Agentic Wallets: spending limits and session caps",
    figure: "Limits and caps",
    date: "11 Feb 2026",
    month: "Feb 2026",
    publisher: "The Block",
    url: THE_BLOCK_WALLETS,
  },
  F12: {
    id: "F12",
    claim:
      "Until the Aug 2026 fixes the default x402 client enforced no spending limit, took the first payment option a server offered, and the server alone set amount, token, recipient and network. New TypeScript 2.23.0 defaults: a 1 USD per-payment cap and a recognised-USD-stablecoin allowlist; spendControls: false turns them off. Python and Go patch contents not confirmed by CSA; no advisory published as of 23 Oct 2026",
    figure: "25 vulnerabilities, 3 critical",
    date: "25 Oct 2026",
    month: "Oct 2026",
    publisher: "Cloud Security Alliance",
    url: CSA,
  },
  F13: {
    id: "F13",
    claim: "The @x402/svm verifier (2.0.0 to 2.22.0) passed a transaction that approved a delegate and moved no tokens",
    figure: "Fixed in 2.23.0",
    date: "25 Oct 2026",
    month: "Oct 2026",
    publisher: "Cloud Security Alliance",
    url: CSA,
  },
  F14: {
    id: "F14",
    claim: "Hidden prompt injections on live malicious sites; tested in a sandboxed agent with no real funds",
    figure: "4 of 26 models paid for a fake 3 USD licence",
    date: "2 Jul 2026",
    month: "Jul 2026",
    publisher: "Zscaler ThreatLabz",
    url: "https://www.zscaler.com/blogs/security-research/indirect-prompt-injection-web-content-targets-ai-agents",
  },
  F18: {
    id: "F18",
    claim: "Fake stablecoin tokens across chains; the page gives no Solana count",
    figure: "54,000+",
    date: "26 Mar 2026",
    month: "Mar 2026",
    publisher: "Blockaid",
    url: "https://www.blockaid.io/blog/stablecoin-impersonation-threats-expanding-across-malicious-tokens-and-dapps",
  },
  F19: {
    id: "F19",
    claim:
      "Lookalike payment addresses targeted Solana wallets between 30 Oct 2025 and 7 Oct 2026 (11 months; targeting, not losses); at least 940,106 USD paid to fakes by 1,104 wallets, a floor",
    figure: "About 4.5M wallets",
    date: "12 Oct 2026",
    month: "Oct 2026",
    publisher: "CryptoSlate (reporting Bitquery)",
    url: "https://cryptoslate.com/fake-payment-addresses-targeted-4-5-million-solana-wallets-study-finds/",
  },
  F22: {
    id: "F22",
    claim: "Circle agent wallets: recipient allowlists or blocklists, contract allowlists, four transfer caps; default 100 USDC a month",
    figure: "Default 100 USDC a month",
    date: "Read 2 Dec 2026",
    month: "Dec 2026",
    publisher: "Circle docs",
    url: "https://developers.circle.com/agent-stack/agent-wallets/wallet-operations/custom-policies",
  },
} as const satisfies Record<string, Evidence>;

export type EvidenceId = keyof typeof EVIDENCE;

// The type check fails when an entry's `id` is not its own key (here and in OWN below).
type Mismatched<T> = { [K in keyof T]: T[K] extends { readonly id: K } ? never : K }[keyof T];
type NoMismatch<T extends true> = T;
export type EvidenceIdsMatchKeys = NoMismatch<[Mismatched<typeof EVIDENCE>] extends [never] ? true : false>;

/** Every entry, in the order above: for a page's list of sources. */
export const EVIDENCE_LIST: readonly Evidence[] = Object.values(EVIDENCE);

// ---------- Undertow's own measurements ----------

export type OwnMeasurement = {
  readonly id: string;
  /** Goes next to the result, exactly as written. */
  readonly label: string;
  /** The result in plain sentences. Any caveat that must travel with it is part of the text. */
  readonly text: string;
  /** How to run it again from the repository. */
  readonly reproduce: { readonly commands: readonly string[]; readonly note: string };
  /** The published data behind it, when there is a file to link. */
  readonly href?: string;
  /** U4 only: the same three answers as rows. */
  readonly cases?: readonly { readonly role: "payer" | "payee"; readonly offer: string; readonly answer: string; readonly why?: string }[];
};

export const OWN = {
  U1: {
    id: "U1",
    label: "Undertow's measurement on data recorded 2 Dec 2026 (07:48 UTC)",
    text: "Of 8 trending Solana tokens, 4 had less than half of the volume read from real traders. The real-volume share ranged from 20% to 77% (median about 46%) across 7,087 trades read: 6 Caution, 2 Clear, 0 Avoid. One of the 8 is a tokenized stock, where market makers trade back and forth by design, and two are established tokens, where arbitrage bots are normal. These are Undertow's own rules, on a sample of each token's trades, at one moment.",
    reproduce: { commands: ["npm run cli -- scan --limit 8"], note: "With no Coingecko key set, it replays the recorded data." },
  },
  // Never a headline about TRUMP on its own: cite it as one of the 8 tokens in U1, or as a worked example.
  U2: {
    id: "U2",
    label: "Undertow's measurement on data recorded 2 Dec 2026 (07:48 UTC)",
    text: "OFFICIAL TRUMP: 1,200 trades from 248 wallets, about 73,800 USD read (samples between 1 Dec 13:46 and 2 Dec 07:48 UTC). Bots made 71% of the volume read (22 wallets), round trips 6% (119 wallets) and real traders 24% (107 wallets); 472 of the 1,200 trades were under 1 USD. Verdict: Caution. TRUMP is an established token, so Undertow caps these findings at Medium: arbitrage and market-making bots normally make much of a large token's volume.",
    reproduce: { commands: ["npm run cli -- check TRUMP --json"], note: "With no Coingecko key set, it replays the recorded data." },
  },
  U3: {
    id: "U3",
    label: "Undertow's count on live Coingecko data, 2 Dec 2026 (12:10 UTC)",
    text: "In Coingecko's pool search on Solana, Undertow counted 60 tokens whose symbol reads USDC, USDT or PYUSD but whose mint is not the issuer's: 35 USDT, 24 PYUSD and 1 USDC. 17 were priced near 1 USD, and 42 had under 1,000 USD of liquidity. Some are bridged versions, which are different assets, not scams.",
    reproduce: {
      commands: ["npx tsx docs/evidence/lookalikes-count.mts docs/evidence/lookalikes-<date>.json"],
      note: "Live data only: it needs a Coingecko key. The 2 Dec 2026 run made 85 calls.",
    },
    href: "https://github.com/edison9733/undertow/blob/main/docs/evidence/lookalikes-2026-12-02.json",
  },
  U4: {
    id: "U4",
    label: "Undertow's payment check on data recorded 2 Dec 2026",
    text: 'A token named "USD Coin" with symbol USDC that is not Circle\'s mint (5vJm…raVZ), 100 units offered as payment: Don\'t accept (PAY-1 look-alike; PAY-6 Jupiter finds no route to sell it for USDC; PAY-9 0% of its recent volume real). Circle\'s USDC, 0.40 with a 1 USD limit: Pay. 25 TRUMP offered as payment: Accept with a margin (PAY-9: Caution, about a quarter of the volume read was from real traders). Data recorded at 12:37 UTC.',
    reproduce: {
      commands: [
        "npm run cli -- pay 5vJmAfBjsS6wEHcgQGNm69P3fbyPmUU1dVfE5j1rraVZ 100000000 --atomic --role payee",
        "npm run cli -- pay USDC 0.4 --to 5g1mPDQMYUc7ic4DwaSGHkvgdykbFZsjiswR8eKfdn8E --max-usd 1",
        "npm run cli -- pay 6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN 25000000 --atomic --role payee",
      ],
      note: "With no Coingecko key set, it replays the recorded data.",
    },
    cases: [
      {
        role: "payee",
        offer: 'A token named "USD Coin" with symbol USDC that is not Circle\'s mint (5vJm…raVZ), 100 units offered as payment',
        answer: "Don't accept",
        why: "PAY-1 look-alike; PAY-6 Jupiter finds no route to sell it for USDC; PAY-9 0% of its recent volume real",
      },
      { role: "payer", offer: "Circle's USDC, 0.40 with a 1 USD limit", answer: "Pay" },
      {
        role: "payee",
        offer: "25 TRUMP offered as payment",
        answer: "Accept with a margin",
        why: "PAY-9: Caution, about a quarter of the volume read was from real traders",
      },
    ],
  },
} as const satisfies Record<string, OwnMeasurement>;

export type OwnId = keyof typeof OWN;
export type OwnIdsMatchKeys = NoMismatch<[Mismatched<typeof OWN>] extends [never] ? true : false>;
