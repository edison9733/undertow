import type { Metadata } from "next";
import Link from "next/link";
import { RULES } from "@/engine/config";
import { COINGECKO_API_URL } from "@/engine/format";

export const metadata: Metadata = {
  title: { absolute: "Methods: how Undertow decides" },
  description: "Every rule Undertow uses, with its threshold: the volume split, wallet labels, findings, the verdict, the grounded brief and the data sources.",
};

// Thresholds come from RULES in src/engine/config.ts, so this page changes when the engine does.
const money = (n: number) => `$${Math.abs(n).toLocaleString("en-US")}`;
const share = (r: number) => `${Math.round(r * 100)}%`;

const SPLIT = [
  {
    key: "bots",
    name: "Bots",
    rule: `${RULES.botMinTrades} or more trades in the tape with a median gap of ${RULES.botMaxMedianGapSec} s or less between them, or ${RULES.botMinDust} or more trades under ${money(RULES.dustUsd)}.`,
  },
  {
    key: "churn",
    name: "Round trips",
    rule: `Bought and sold in the same block at least once, or made ${RULES.churnMinTrades} or more trades, both buys and sells, with net flow under ${share(RULES.churnMaxNetRatio)} of what it traded.`,
  },
  { key: "real", name: "Real", rule: "Everyone else: the wallet picked a side, buying or selling. Real volume is their share of all volume read." },
];

const LABEL_RULES: Array<[string, string]> = [
  ["Bot", "As in the volume split above."],
  ["Round trips", "As in the volume split above."],
  [
    "Proven trader",
    `A real trader in this tape with ${money(RULES.provenMinRealizedUsd)} or more all-time realised profit (but under ${money(RULES.marketMakerMinRealizedUsd)}), across ${RULES.provenMinTokens} to ${RULES.everythingMinTokens - 1} tokens.`,
  ],
  ["Losing trader", `All-time realised loss of ${money(RULES.losingMaxRealizedUsd)} or more.`],
  ["New wallet", `${RULES.newWalletMaxTokens} or fewer tokens traded, ever.`],
  [
    "Trades everything",
    `${RULES.everythingMinTokens} or more different tokens traded, or ${money(RULES.marketMakerMinRealizedUsd)} or more realised: the profile of a market maker or arbitrage bot, not a person.`,
  ],
  ["Top holder", "Appears in Coingecko's top holders for the token."],
  ["Never bought", `A top holder with ${RULES.gotWithoutBuyingMinPct}% or more of supply and no DEX buys: it received the tokens by transfer.`],
  ["Net buyer / Net seller", `A real trader whose buys minus sells in the tape come to ${money(RULES.netFlowUsd)} or more, either way.`],
];

const FINDINGS: Array<{ name: string; when: string; severity: string }> = [
  { name: "Mint authority active", when: "Coingecko token info shows an active mint authority.", severity: "High, and a hard stop" },
  { name: "Freeze authority active", when: "Coingecko token info shows an active freeze authority.", severity: "High, and a hard stop" },
  { name: "Honeypot", when: "Coingecko's honeypot check is true.", severity: "High, and a hard stop" },
  {
    name: "Bots",
    when: `Bots made ${share(RULES.botShareMedium)} or more of the volume, or there are ${RULES.botMinWallets} or more bot wallets.`,
    severity: `High at ${share(RULES.botShareHigh)}+, Medium at ${share(RULES.botShareMedium)}+, else Low; at most Medium for established tokens`,
  },
  {
    name: "Round trips",
    when: `Round trips made ${share(RULES.churnShareMedium)} or more of the volume, or ${RULES.flipMinBlocks} or more same-block buy-and-sell pairs.`,
    severity: `High at ${share(RULES.churnShareHigh)}+, Medium at ${share(RULES.churnShareMedium)}+, else Low; at most Medium for established tokens; Info for tokenized assets`,
  },
  { name: "Dust", when: `${share(RULES.dustShareLow)} or more of trades were under ${money(RULES.dustUsd)}.`, severity: `Medium at ${share(RULES.dustShareMedium)}+, else Low` },
  { name: "Concentration", when: `The five largest wallets made ${share(RULES.top5Low)} or more of the volume.`, severity: `Medium at ${share(RULES.top5Medium)}+, else Low` },
  { name: "Real volume", when: `${share(RULES.realGood)} or more of the volume is real.`, severity: "Good" },
  { name: "Proven traders", when: "Any profiled wallet is a proven trader.", severity: "Good when they net buy, Low when they net sell" },
  { name: "Trades everything", when: `${RULES.marketMakerMinWallets} or more profiled wallets trade everything.`, severity: `Low when they made ${share(RULES.marketMakerShareLow)}+ of the volume, else Info` },
  { name: "New wallets", when: `${RULES.newWalletsMin} or more profiled wallets are new.`, severity: "Medium" },
  { name: "Shared funder", when: `${RULES.sharedFunderMin} or more traced wallets got their first SOL from the same address (Solana RPC).`, severity: "High" },
  { name: "Never bought", when: `Top holders that never bought hold ${RULES.gotWithoutBuyingMediumPct}% or more of supply together.`, severity: `High at ${RULES.gotWithoutBuyingHighPct}%+, else Medium` },
  { name: "Top 10 holders", when: `The top 10 hold ${RULES.top10Pct}% or more of supply (Coingecko).`, severity: "Medium" },
  { name: "Developer holding", when: `The developer holds ${RULES.devPct}% or more of supply (Coingecko).`, severity: "Medium" },
  { name: "Holders falling or rising", when: `Holder count down ${share(-RULES.holdersFall7d)} or more, or up ${share(RULES.holdersRise7d)} or more, over 7 days.`, severity: "Medium when falling, Good when rising" },
  {
    name: "Liquidity pulled",
    when: `Liquidity removed in the last 24 h is ${share(RULES.lpPulledMedium)} or more of the liquidity left (PumpSwap and Meteora DAMM v2 pools).`,
    severity: `High at ${share(RULES.lpPulledHigh)}+ and a hard stop, else Medium`,
  },
  { name: "Thin liquidity", when: `Under ${money(RULES.thinLiquidityUsd)} of liquidity in all pools.`, severity: "Medium" },
  { name: "Tokenized asset", when: "Coingecko categories mark a tokenized stock or real-world asset, where market makers round-trip by design.", severity: "Info" },
  {
    name: "Established token",
    when: `Market cap or FDV of ${money(RULES.establishedUsd)} or more, or ${RULES.establishedHolders.toLocaleString("en-US")} or more holders: arbitrage and market-making bots normally make much of the volume.`,
    severity: "Info; caps the bot and round-trip findings at Medium",
  },
  {
    name: "Receipts",
    when: `Sample trades re-read on Solana: signer, block time within ${RULES.receiptTimeSec} s, and token amount within ${(RULES.receiptAmountTolerance * 100).toFixed(1)}% of what the wallet moved in that transaction.`,
    severity: "Good when all match, Medium when any do not",
  },
  { name: "No trades", when: "Coingecko returned no trades for the last day.", severity: "Medium" },
];

const SOURCES: Array<[string, string, string]> = [
  ["Token data", "/onchain/networks/solana/tokens/{mint}?include=top_pools", "Name, price, liquidity, 24 h volume, FDV and top pools."],
  ["Token info", "/onchain/networks/solana/tokens/{mint}/info", "GT Score, mint and freeze authority, honeypot check, holders, top 10 share, developer holding, categories."],
  ["Token trades", "/onchain/networks/solana/tokens/{mint}/trades", "The trade tape: every swap with its wallet, side, size, block, time and Solana signature."],
  ["Top holders", "/onchain/networks/solana/tokens/{mint}/top_holders", "Top holders with their buy and sell counts, to find holders that never bought."],
  ["Holders chart", "/onchain/networks/solana/tokens/{mint}/holders_chart", "The 7-day change in holders."],
  ["Wallet PnL", "/onchain/wallets/{address}/pnl", "All-time realised profit and tokens traded for the biggest wallets."],
  ["Wallet balances", "/onchain/wallets/{address}/balances", "The holdings checked on the My wallet page."],
  ["Liquidity events", "/onchain/networks/solana/pools/{pool}/liquidity_events", "Liquidity added and removed (PumpSwap and Meteora DAMM v2 pools)."],
  ["Trending pools", "/onchain/networks/solana/trending_pools", "What the live scan checks on its own."],
  ["New pools", "/onchain/networks/solana/new_pools", "Newly created pools for the live scan."],
  ["Search pools", "/onchain/search/pools", "Turns a ticker or name into a mint."],
  ["Tokens multi", "/onchain/networks/solana/tokens/multi/{a},{b}", "Both prices and decimals for the swap guard."],
];

export default function MethodsPage() {
  return (
    <div className="container page methods">
      <header className="page-head">
        <p className="eyebrow">Methods</p>
        <h1>How Undertow decides</h1>
        <p className="lede">
          Undertow reads a token&apos;s recent trades from the Coingecko on-chain API, sorts every wallet by how it trades, looks up the biggest wallets&apos; histories and confirms
          sample trades on Solana. The labels, the volume split and the verdict are Undertow&apos;s own rules, written down here with their thresholds. They are not Coingecko fields.
        </p>
        <nav className="toc" aria-label="On this page">
          <a href="#split">Volume split</a>
          <a href="#labels">Wallet labels</a>
          <a href="#findings">Findings</a>
          <a href="#verdict">Verdict</a>
          <a href="#brief">The brief</a>
          <a href="#sources">Data sources</a>
          <a href="#not">What it does not do</a>
        </nav>
      </header>

      <section id="split" className="m-section" aria-labelledby="split-h">
        <h2 id="split-h">The volume split</h2>
        <p>
          A full check reads the latest trades of the last day, plus three 30-minute samples from earlier in the day when a busy token&apos;s latest trades cover only minutes. Every
          trade is grouped by the wallet that sent it, and each wallet falls in exactly one group. A group&apos;s share is its wallets&apos; buys plus sells over all the volume
          read. Every report says exactly which trades it read.
        </p>
        <ul className="m-split">
          {SPLIT.map((s) => (
            <li key={s.key}>
              <span className={`sw sw--${s.key}`} aria-hidden="true" />
              <div>
                <h3>{s.name}</h3>
                <p>{s.rule}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section id="labels" className="m-section" aria-labelledby="labels-h">
        <h2 id="labels-h">Wallet labels</h2>
        <p>
          Each check profiles up to {RULES.profileWallets} wallets: the largest by volume plus the biggest net buyers and sellers. For each, Undertow asks Coingecko for the
          wallet&apos;s all-time PnL on Solana. Up to {RULES.traceWallets} brand-new wallets are also traced on Solana, to find their first transaction and the wallet that funded
          them.
        </p>
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th scope="col">Label</th>
                <th scope="col">When it applies</th>
              </tr>
            </thead>
            <tbody>
              {LABEL_RULES.map(([name, rule]) => (
                <tr key={name}>
                  <td className="m-name">{name}</td>
                  <td>{rule}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section id="findings" className="m-section" aria-labelledby="findings-h">
        <h2 id="findings-h">Findings</h2>
        <p>
          Each finding states its rule and threshold, names the facts it uses and carries its evidence: trades with Solana signatures, wallets and holders. Findings about the tape
          need at least {RULES.minTradesForTape} trades.
        </p>
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th scope="col">Finding</th>
                <th scope="col">Shown when</th>
                <th scope="col">Severity</th>
              </tr>
            </thead>
            <tbody>
              {FINDINGS.map((f) => (
                <tr key={f.name}>
                  <td className="m-name">{f.name}</td>
                  <td>{f.when}</td>
                  <td className="m-sev">{f.severity}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section id="verdict" className="m-section" aria-labelledby="verdict-h">
        <h2 id="verdict-h">The verdict</h2>
        <ul className="m-verdicts">
          <li className="verdict--avoid">
            <h3>Avoid</h3>
            <p>
              A hard stop (an active mint or freeze authority, a honeypot flag, or {share(RULES.lpPulledHigh)} or more of liquidity pulled in 24 h), real volume under{" "}
              {share(RULES.realAvoidBelow)}, or two or more high findings.
            </p>
          </li>
          <li className="verdict--caution">
            <h3>Caution</h3>
            <p>One high finding, two or more medium findings, real volume under {share(RULES.realCautionBelow)}, or no trades in the last day.</p>
          </li>
          <li className="verdict--clear">
            <h3>Clear</h3>
            <p>None of the above.</p>
          </li>
        </ul>
        <p className="m-note">
          The real-volume conditions need at least {RULES.minTradesForTape} trades. They do not apply to tokenized assets, where market makers trade back and forth by design, and the
          under-{share(RULES.realAvoidBelow)} rule does not apply to established tokens. The verdict card lists up
          to four reasons: the most serious findings that are not Good or Info.
        </p>
      </section>

      <section id="brief" className="m-section" aria-labelledby="brief-h">
        <h2 id="brief-h">The brief: the writer never types a number</h2>
        <p>
          The brief is three or four plain sentences on top of the report. Claude writes it when an Anthropic key is set; otherwise a fixed template does. Either way, numbers come
          only from facts.
        </p>
        <ol className="m-steps">
          <li>The writer gets the facts (id, label and value) and the findings.</li>
          <li>
            To mention a value, it writes the fact&apos;s slot, such as <code>{"{real_share}"}</code>, never the number itself.
          </li>
          <li>
            Code checks the draft: one to four sentences, each under 320 characters; every slot must name a real fact; no digit, <code>$</code> or <code>%</code> outside a slot.
          </li>
          <li>If any check fails, the fixed template is used, and the report says why.</li>
          <li>Code fills each slot from the facts. On the page, every filled number shows its label, its origin and the call or formula behind it.</li>
        </ol>
        <p>The fixed template&apos;s first sentence, before code fills it:</p>
        <pre className="m-quote">
          <code>Of {"{volume}"} traded across {"{window}"}, {"{real_share}"} came from real traders; bots made {"{bot_share}"} and round trips {"{churn_share}"}.</code>
        </pre>
      </section>

      <section id="sources" className="m-section" aria-labelledby="sources-h">
        <h2 id="sources-h">Data sources</h2>
        <p>
          <a href={COINGECKO_API_URL} target="_blank" rel="noreferrer">
            Coingecko&apos;s on-chain API
          </a>{" "}
          (network <code>solana</code>) is the main source. The key stays on the server: the browser only talks to Undertow&apos;s own API routes. Every report ends with the list of
          calls it made, with path, status and time.
        </p>
        <div className="table-wrap">
          <table className="tbl tbl--sources">
            <thead>
              <tr>
                <th scope="col">Coingecko endpoint</th>
                <th scope="col">Path</th>
                <th scope="col">Used for</th>
              </tr>
            </thead>
            <tbody>
              {SOURCES.map(([name, path, use]) => (
                <tr key={name}>
                  <td className="m-name">{name}</td>
                  <td className="path">{path}</td>
                  <td>{use}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="m-note">
          When you paste a pool address, or when token-level trades are unavailable, Undertow also reads the pool (<code>/onchain/networks/solana/pools/{"{pool}"}</code>) and its
          trades.
        </p>
        <div className="m-other">
          <div>
            <h3>Solana RPC, mainnet</h3>
            <p>
              <code>getTransaction</code> re-reads sample trades to confirm the signer, block time and token balance change, and reads a new wallet&apos;s first transaction to find
              its funder. <code>getSignaturesForAddress</code> finds when a new wallet first appeared.
            </p>
          </div>
          <div>
            <h3>Jupiter</h3>
            <p>The swap guard asks Jupiter for a quote and compares it with Coingecko&apos;s on-chain prices.</p>
          </div>
          <div>
            <h3>Claude, optional</h3>
            <p>Writes the brief under the rules above. Everything else is deterministic code.</p>
          </div>
        </div>
      </section>

      <section id="not" className="m-section" aria-labelledby="not-h">
        <h2 id="not-h">What Undertow does not do</h2>
        <ul className="m-not">
          <li>It does not trade. It never builds, signs or sends a transaction, the swap guard included.</li>
          <li>My wallet is read-only: Undertow asks your wallet for its address and nothing else.</li>
          <li>It does not predict prices or tell you to buy or sell. Nothing here is financial advice.</li>
          <li>
            Its labels are rules of thumb with stated thresholds, not proof. A fast human can look like a bot, and honest arbitrage can look like a round trip. The receipts are
            there so you can judge.
          </li>
          <li>It can only check tokens with pools that Coingecko tracks on Solana.</li>
        </ul>
        <p>
          <Link href="/">Check a token</Link>
        </p>
      </section>
    </div>
  );
}
