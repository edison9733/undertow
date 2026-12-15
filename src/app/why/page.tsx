import type { Metadata } from "next";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { ExtLink } from "@/components/ui/bits";
import { CodeLine } from "@/components/ui/CopyButton";
import { IconArrow, IconInfo } from "@/components/ui/icons";
import { Src, Tag } from "@/components/ui/Src";
import { EVIDENCE, OWN, type EvidenceId, type OwnMeasurement } from "@/lib/evidence";
import "./why.css";

export const metadata: Metadata = {
  title: { absolute: "Why Undertow: the case, with sources" },
  description:
    "The problems Undertow answers, how we know they are real, what we have not proven yet, and how Undertow solves them. Every number is linked to its source.",
};

// Every outside source this page cites, in the order it is first used on the page. The Sources list
// at the bottom is built from this, and <Cite> takes only these ids, so a number cannot be cited
// here without its entry in that list. D4 and D5 share D3's page, so the table links that page once.
const CITED = [
  "C11",
  // Problem 1
  "A1",
  "A4",
  "A9",
  "B6",
  "C12",
  "C13",
  "A15",
  "C9",
  "A13",
  // Problem 2
  "F12",
  "F13",
  "F14",
  "F18",
  "F1",
  // Problem 3
  "F19",
  "F2",
  "F6",
  "F7",
  "F11",
  // Compared with
  "D9",
  "D38",
  "D3",
  "D4",
  "D5",
  "D16",
  "D37",
  "C20",
  "F22",
  // The market
  "E1",
  "C4",
  "F3",
] as const satisfies readonly EvidenceId[];

type CitedId = (typeof CITED)[number];

/** A source link for an outside number on this page. */
function Cite({ id }: { id: CitedId }) {
  return <Src id={id} />;
}

/** One link per source page: ids that share a page (D3, D4 and D5) get a single link. */
function CiteAll({ ids }: { ids: readonly CitedId[] }) {
  const seen = new Set<string>();
  const firsts = ids.filter((id) => {
    const url = EVIDENCE[id].url;
    if (seen.has(url)) return false;
    seen.add(url);
    return true;
  });
  return (
    <>
      {firsts.map((id, i) => (
        <Fragment key={id}>
          {i > 0 ? " " : null}
          <Cite id={id} />
        </Fragment>
      ))}
    </>
  );
}

/** The four labelled rows of a problem. */
function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="why-row">
      <dt>{term}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** The exact label that travels with each of Undertow's own measurements. */
function OwnLabel({ children }: { children: ReactNode }) {
  return (
    <p className="why-label">
      <IconInfo size={13} />
      <span>{children}</span>
    </p>
  );
}

const NEW_LINE = "New in December 2026. No outside agent uses it yet.";

// U4: the three answers, as rows. Typed through OwnMeasurement so the optional `why` reads on every case.
const PAY_CASES: NonNullable<OwnMeasurement["cases"]> = OWN.U4.cases;
const answerTone = (answer: string) => (answer.startsWith("Don't") ? "block" : answer === "Pay" || answer === "Accept" ? "pay" : "escrow");

const COMPARE: Array<{ name: string; gives: ReactNode; misses: ReactNode; src: readonly CitedId[] }> = [
  {
    name: "GMGN agent API",
    gives: (
      <>
        A true or false <code>is_wash_trading</code> flag
      </>
    ),
    misses: "How it is detected",
    src: ["D9"],
  },
  {
    name: "Jupiter Organic Score",
    gives: "A 0 to 100 score that leaves non-organic wallets out",
    misses: "Its thresholds",
    src: ["D38"],
  },
  {
    name: "GeckoTerminal GT Score",
    gives: "A score that counts 24 h volume and unique traders as positives and, on Solana, adds cluster, sniper and bundler shares",
    misses: "It says sophisticated manipulation may not be caught",
    src: ["D3", "D4", "D5"],
  },
  {
    name: "RugCheck API",
    gives: "Flags wash-trading \"trade networks\"",
    misses: "Per-trade receipts are not documented on the page we read",
    src: ["D16"],
  },
  {
    name: "Mobula",
    gives: "\"Organic\" volume with bots and MEV filtered out, in windows of 1 min to 24 h",
    misses: "What \"organic\" means; per-wallet receipts are not documented on the page we read",
    src: ["D37"],
  },
  {
    name: "Webacy Trading Lite",
    gives: "A Solana pre-trade risk score, with honeypot, liquidity and holder checks, in under 200 ms (claimed)",
    misses: "How it judges volume: not described on the page we read",
    src: ["C20"],
  },
  {
    name: "x402 client defaults",
    gives: "A 1 USD cap and a stablecoin allowlist",
    misses: "The value of a long-tail token, or who the recipient is",
    src: ["F12"],
  },
  {
    name: "Circle agent wallets",
    gives: "Transfer caps and recipient allowlists",
    misses: "Anything about a recipient not on the list",
    src: ["F22"],
  },
];

const PATH: Array<{ title: string; text: string; undertow?: boolean }> = [
  { title: "The offer", text: "A merchant answers 402 Payment Required: this token, this amount, this wallet." },
  { title: "Undertow's check", text: "The token, its value and the recipient. Pay, pay through escrow or don't pay, with reasons.", undertow: true },
  { title: "Tessera's escrow vault", text: "The payment lands in a vault on Solana, not with the merchant." },
  { title: "The hash on Solana", text: "The merchant commits the answer's hash on Solana, then delivers." },
  { title: "Paid or refunded", text: "The merchant is paid after a hold set by its on-chain record. No answer: a full refund." },
];

const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");

export default function WhyPage() {
  return (
    <div className="container page why">
      <header className="page-head">
        <p className="eyebrow">Why</p>
        <h1>Check before the money moves</h1>
        <p className="lede">
          AI agents on Solana can now trade and pay with their own wallets <Cite id="C11" />. The numbers they decide on, a token&apos;s volume and a payment&apos;s own claims,
          are cheap to fake. This page sets out each problem, the evidence that it is real, what we have not proven yet, and what Undertow does about it.
        </p>
        <nav className="toc" aria-label="On this page">
          <a href="#problems">The problems</a>
          <a href="#own">Our own measurement</a>
          <a href="#compared">Compared with</a>
          <a href="#market">The market</a>
          <a href="#tessera">With Tessera</a>
          <a href="#not">What it is not</a>
          <a href="#sources">Sources</a>
        </nav>
      </header>

      <div id="problems">
        {/* ---------- Problem 1 ---------- */}
        <section id="p1" className="m-section why-problem" aria-labelledby="p1-h">
          <p className="eyebrow">Problem 1</p>
          <h2 id="p1-h">Trending lists rank on volume, and much of that volume is not real trading</h2>
          <dl className="why-rows">
            <Row term="The problem">
              <p>
                An agent that picks Solana tokens from trending lists or by volume is reading a number that is cheap to fake. Trending lists rank partly on volume and trade count,
                and agent toolkits hand those lists to agents.
              </p>
            </Row>
            <Row term="How we know">
              <ul className="why-list">
                <li>
                  58% of the Solana DEX volume Bitquery could price from 24 Aug to 22 Sep 2026 (117.7B of 201.4B USD) was not real trading, by its rules-based tests. Bitquery calls
                  this a floor and an inference, not a finding about anyone&apos;s intent. <Cite id="A1" />
                </li>
                <li>
                  Solana&apos;s flagged share was 58.4%, against 19.0% on five other chains combined, and Bitquery ran the fewest of its checks on Solana. <Cite id="A4" />
                </li>
                <li>
                  At least 17% of trading transactions on pump.fun are wash trades, in a study of 15.2 million coins. <Cite id="A9" />
                </li>
                <li>
                  DEX Screener&apos;s trending score uses volume, transactions and unique makers, with no stated fake-volume filter. <Cite id="B6" /> GeckoTerminal ranks trending
                  pools partly on volume and transactions and does not publish the weights. <Cite id="C12" />
                </li>
                <li>
                  Wash trading raises a coin&apos;s rank on volume-sorted lists (peer-reviewed, USENIX Security &apos;26). <Cite id="C13" />
                </li>
                <li>
                  100,000 USD of volume costs 2.1 SOL from a public vendor. <Cite id="A15" />
                </li>
                <li>
                  Solana Agent Kit lists Coingecko trending tokens and pools among the actions it gives agents. <Cite id="C9" />
                </li>
              </ul>
            </Row>
            <Row term="Not proven yet">
              <p>
                We found no verified case of an AI agent losing money on a fake-volume token. We have not yet asked agent builders how their agents pick tokens, or tested whether
                tokens marked Caution or Avoid do worse afterwards than Clear ones.
              </p>
              <p>
                Narrower methods find far less wash trading: Chainalysis&apos;s tests put it at 0.035% and 0.046% of DEX volume in November 2024, on Ethereum, BNB Smart Chain and
                Base, with Solana not covered. <Cite id="A13" />
              </p>
            </Row>
            <Row term="What Undertow does">
              <p className="why-status">
                <Tag kind="run" />
                <span>The volume check</span>
              </p>
              <p>
                Reads up to 1,200 of the token&apos;s trades from the Coingecko on-chain API, sorts every wallet by rules written on the Methods page, and gives the share of volume
                from real traders. With live data it re-reads sample trades on Solana mainnet and traces brand-new wallets to the wallet that funded them. It answers Clear, Caution
                or Avoid, and the swap guard turns that into allow, warn or block before an agent signs.
              </p>
              <p>
                <Link className="why-more" href="/methods">
                  The rules <IconArrow />
                </Link>
              </p>
            </Row>
          </dl>

          <div id="own" className="why-card">
            <h3>Our own measurement</h3>
            <OwnLabel>{OWN.U1.label}</OwnLabel>
            <p>{OWN.U1.text}</p>
            <p>
              <span className="why-lead">One of the 8, as a worked example.</span> {OWN.U2.text}
            </p>
            <p className="why-sub">Reproduce</p>
            <CodeLine code="npm run cli -- scan --limit 8" label="command for the 8-token scan" />
            <CodeLine code="npm run cli -- check TRUMP" label="command for the worked example" />
            <p className="why-note">
              With no Coingecko key set, both commands replay the recorded data. Receipts on Solana and wallet tracing are skipped in replay.
            </p>
          </div>
        </section>

        {/* ---------- Problem 2 ---------- */}
        <section id="p2" className="m-section why-problem" aria-labelledby="p2-h">
          <p className="eyebrow">Problem 2</p>
          <h2 id="p2-h">An x402 bill names its own token, amount and recipient</h2>
          <dl className="why-rows">
            <Row term="The problem">
              <p>
                When an agent meets &quot;402 Payment Required&quot;, the server says what to pay, how much and to whom. Nothing in the bill proves the token is real, what the amount
                is worth, or who will get it.
              </p>
            </Row>
            <Row term="How we know">
              <ul className="why-list">
                <li>
                  Until the August 2026 fixes, the default x402 client enforced no spending limit, and the server alone set the amount, the token and the recipient. The new
                  TypeScript defaults are a 1 USD cap and a stablecoin allowlist, and a single setting turns them off. <Cite id="F12" />
                </li>
                <li>
                  The Solana x402 verifier, in versions 2.0.0 to 2.22.0, accepted a transaction that moved no tokens. It was fixed in 2.23.0. <Cite id="F13" />
                </li>
                <li>
                  In a sandboxed test, hidden instructions on live malicious sites got 4 of 26 AI models to pay for a fake 3 USD licence. <Cite id="F14" />
                </li>
                <li>
                  Blockaid found 54,000+ fake stablecoin tokens across chains; it gives no count for Solana. <Cite id="F18" />
                </li>
                <li className="why-own-item">
                  <OwnLabel>{OWN.U3.label}</OwnLabel>
                  <p>{OWN.U3.text}</p>
                  <p>
                    <ExtLink href={OWN.U3.href}>The list and its script</ExtLink>
                  </p>
                </li>
              </ul>
            </Row>
            <Row term="Not proven yet">
              <p>
                We found no case of an x402 buyer paying a fake token in production. 99.6% of x402 volume has settled in USDC, and the average payment is about 0.26 USD (our
                division of TRM&apos;s totals). <Cite id="F1" />
              </p>
              <p>
                By default, the fixed TypeScript client allows recognised USD stablecoins up to 1 USD a payment. <Cite id="F12" /> So the check matters where those defaults stop:
                larger payments, other tokens, controls switched off, and agents that are paid in a token.
              </p>
            </Row>
            <Row term="What Undertow does">
              <p className="why-status">
                <Tag kind="new" />
                <span>The payment check. {NEW_LINE}</span>
              </p>
              <p>
                It reads a 402 offer, or a token, an amount, a recipient and the agent&apos;s own USD limit. It checks whether a token calling itself USDC, USDT, PYUSD or SOL is the
                issuer&apos;s real mint or a copy, compares Coingecko&apos;s market price with its on-chain price, checks a stablecoin&apos;s peg, values the payment against the
                agent&apos;s limit, asks Jupiter what the amount would really fetch, and, for other tokens, checks how much of the volume is real. A payer gets pay, pay through
                escrow or don&apos;t pay; a payee gets accept, accept with a margin or ask for USDC, or don&apos;t accept. Each reason comes with its rule and a receipt.
              </p>
              <p>
                The rules run in code, not in a model, so a hidden instruction on a web page cannot argue with them. That protects an agent when the check sits in its payment path,
                outside the model, as in Tessera&apos;s buyer agents when <code>BUYER_MAX_USD</code> is set: a Don&apos;t pay answer stops the purchase. Called as an MCP tool, it
                is advice the agent can skip.
              </p>
              <p>
                It runs on the <Link href="/pay">payment check page</Link>, in the terminal (<code>npm run cli -- pay</code>), at <code>POST /api/pay</code> and as the MCP tool{" "}
                <code>undertow_check_payment</code>.
              </p>
              <p>
                <Link className="why-more" href="/methods#pay">
                  The payment rules <IconArrow />
                </Link>
              </p>
            </Row>
          </dl>

          <div className="why-card">
            <h3>What the payment check says</h3>
            <OwnLabel>{OWN.U4.label}</OwnLabel>
            <ul className="why-cases">
              {PAY_CASES.map((c) => (
                <li key={c.offer}>
                  <span className="eyebrow">{c.role === "payer" ? "Payer" : "Payee"}</span>
                  <p className="why-offer">{c.offer}</p>
                  <p className={`why-answer why-answer--${answerTone(c.answer)}`}>{c.answer}</p>
                  {c.why ? <p className="why-why">{c.why}</p> : null}
                </li>
              ))}
            </ul>
            <p className="why-note">
              Data recorded at 12:37 UTC. These are three of the examples on the payment check page. With no Coingecko key set, the page and the terminal replay the recorded data; on
              live data the answers can differ.
            </p>
            <details className="why-repro">
              <summary>Run them in the terminal</summary>
              {OWN.U4.reproduce.commands.map((cmd, i) => (
                <CodeLine key={cmd} code={cmd} label={`command for example ${i + 1}`} />
              ))}
            </details>
            <p>
              <Link className="why-more" href="/pay">
                Check a payment <IconArrow />
              </Link>
            </p>
          </div>
        </section>

        {/* ---------- Problem 3 ---------- */}
        <section id="p3" className="m-section why-problem" aria-labelledby="p3-h">
          <p className="eyebrow">Problem 3</p>
          <h2 id="p3-h">The agent does not know who it is paying, and a payment cannot be taken back</h2>
          <dl className="why-rows">
            <Row term="The problem">
              <p>A plain x402 payment goes to the wallet the server names. If the work never comes, the money is already with the seller.</p>
            </Row>
            <Row term="How we know">
              <ul className="why-list">
                <li>
                  Lookalike payment addresses targeted about 4.5 million Solana wallets in 11 months; at least 940,106 USD went to fakes, a floor. <Cite id="F19" />
                </li>
                <li>
                  After TRM screened settled x402 activity, about half of the volume fell away, and 0.6% to 7.5% looked agentic, about 5,000 to 11,000 USD a month. A seller&apos;s
                  x402 numbers alone say little about real customers. <Cite id="F2" />
                </li>
                <li>
                  The big payment companies check the agent or cap its spending: Visa&apos;s signatures <Cite id="F6" />, Mastercard&apos;s registered agents <Cite id="F7" />,
                  Coinbase&apos;s spending caps <Cite id="F11" />. None of these three pages describes a check of the recipient&apos;s on-chain history (absence on the pages we
                  read, not proof).
                </li>
              </ul>
            </Row>
            <Row term="Not proven yet">
              <p>
                We have no data on how often sellers fail to deliver. We have not tested whether buyers will wait for escrow, or whether a wallet&apos;s age predicts a bad seller.
                The age check also warns on every honest seller with a new wallet.
              </p>
            </Row>
            <Row term="What Undertow does">
              <p className="why-status">
                <Tag kind="new" />
                <span>The recipient check. {NEW_LINE}</span>
              </p>
              <p>
                It looks at the wallet that would be paid: how old it is and who funded it, its latest Solana transactions, its holdings and profit and loss from Coingecko&apos;s
                wallet endpoints, and whether it is a bot or round-trip wallet among the wallets the token check names and the token&apos;s top holders.
              </p>
              <p>
                The wallet&apos;s age, its funder and its recent transactions are read from Solana with live data; replay mode skips Solana. Coingecko indexes mainnet, not devnet,
                so on devnet the recipient is not looked up; there, the escrow and the merchant&apos;s on-chain record are the check on who is paid.
              </p>
              <p className="why-status why-status--later">
                <Tag kind="devnet">Escrow on devnet</Tag>
              </p>
              <p>
                Tessera&apos;s escrow holds the payment until the delivery&apos;s hash is on-chain, and refunds unanswered orders. <a href="#tessera">How a payment goes</a>
              </p>
            </Row>
          </dl>
        </section>
      </div>

      {/* ---------- Compared with ---------- */}
      <section id="compared" className="m-section" aria-labelledby="compared-h">
        <h2 id="compared-h">Compared with</h2>
        <p>What agents can use today, and what each one shows, as described on the pages we read.</p>
        <div className="table-wrap">
          <table className="tbl why-compare">
            <thead>
              <tr>
                <th scope="col">Tool</th>
                <th scope="col">What it gives an agent</th>
                <th scope="col">What it does not show</th>
                <th scope="col">Source</th>
              </tr>
            </thead>
            <tbody>
              {COMPARE.map((r) => (
                <tr key={r.name}>
                  <th scope="row" className="m-name">
                    {r.name}
                  </th>
                  <td>{r.gives}</td>
                  <td>{r.misses}</td>
                  <td>
                    <CiteAll ids={r.src} />
                  </td>
                </tr>
              ))}
              <tr className="why-us">
                <th scope="row" className="m-name">
                  Undertow
                </th>
                <td>
                  <span className="why-cell-line">
                    Real-volume share from labelled wallets <Tag kind="run" />
                  </span>
                  <span className="why-cell-line">
                    The payment and recipient check <Tag kind="new" />
                  </span>
                  <span className="why-cell-line">
                    Escrow through Tessera <Tag kind="devnet" />
                  </span>
                </td>
                <td>Speed: a full check can take tens of seconds. Proof of intent: its labels are rules of thumb, shown with their receipts</td>
                <td>
                  <Link href="/methods">Methods</Link>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p>
          Others detect fake volume too. What Undertow adds is the written rule, the wallets and the Solana transactions behind every volume finding, and, new in December 2026,
          the step from a token check to a payment decision.
        </p>
      </section>

      {/* ---------- The market ---------- */}
      <section id="market" className="m-section" aria-labelledby="market-h">
        <h2 id="market-h">The market, honestly</h2>
        <ul className="why-list why-list--flat">
          <li>
            DefiLlama counts 44.39B USD of Solana DEX volume in the 30 days to 2 Dec 2026, from all traders, agents and everyone else. <Cite id="E1" />
          </li>
          <li>
            Solana carried 76% of x402 transactions in the four weeks to 22 Sep 2026, by Artemis&apos;s count, which includes activity that is not agents buying.{" "}
            <Cite id="C4" /> An Artemis analyst found in December 2025 that 47% of x402 transactions were not legitimate, mostly leaderboard gaming, though they made up 14% of
            dollar volume. <Cite id="F3" />
          </li>
          <li>
            Payments by agents are still small: TRM puts agent-driven x402 volume at roughly 5,000 to 11,000 USD a month. <Cite id="F2" />
          </li>
        </ul>
        <p>So Undertow starts with agents that trade, and offers the payment check to agents as they start to pay.</p>
      </section>

      {/* ---------- With Tessera ---------- */}
      <section id="tessera" className="m-section" aria-labelledby="tessera-h">
        <h2 id="tessera-h">With Tessera: check, then hold</h2>
        <p>When the seller sells through Tessera, a payment goes in five steps.</p>
        <ol className="why-path">
          {PATH.map((s, i) => (
            <li key={s.title} className={s.undertow ? "is-undertow" : undefined}>
              <span className="why-n">{String(i + 1).padStart(2, "0")}</span>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
              {s.undertow ? <Tag kind="new" /> : null}
            </li>
          ))}
        </ol>
        <p className="m-note">
          Steps 3 to 5 are Tessera&apos;s, and they run on Solana devnet with devnet USDC. In Tessera&apos;s buyer agents, step 2 sits in the payment path when{" "}
          <code>BUYER_MAX_USD</code> is set: a Don&apos;t pay answer stops the purchase before any money moves. On devnet, Coingecko has no data on the recipient, so there the
          escrow and the merchant&apos;s on-chain record are the check on who is paid. Undertow&apos;s token fact check is built to be sold to other agents this way, for 0.40 devnet
          USDC. It is tested against the escrow program on a local validator; the hosted demo agents do not list it yet, and no outside agent has bought it. Undertow never holds keys or moves money.
        </p>
        <p className="why-line">Undertow checks before the money moves; Tessera holds it for a set time after delivery, so a false delivery can be disputed.</p>
      </section>

      {/* ---------- What it is not ---------- */}
      <section id="not" className="m-section" aria-labelledby="not-h">
        <h2 id="not-h">What Undertow is not</h2>
        <ul className="m-not">
          <li>Not a trading bot and not a wallet. It never holds keys, signs or pays.</li>
          <li>
            Not financial advice. It does not predict prices. Its verdicts (Clear, Caution, Avoid) and the guard&apos;s allow, warn or block apply written rules to trading data;
            whether to trade stays with the developer who sets the agent&apos;s rules.
          </li>
          <li>
            Not proof of intent. Its labels are rules of thumb with thresholds. A fast human can look like a bot, and honest arbitrage can look like a round trip. The receipts are
            there so a person can judge.
          </li>
          <li>
            Not an agent identity system. Visa&apos;s Trusted Agent Protocol <Cite id="F6" /> and Mastercard Agent Pay <Cite id="F7" /> answer &quot;who is this agent?&quot;.
            Undertow asks whether the token, the payment and the recipient are what they seem.
          </li>
          <li>Not a replacement for spending limits. Use both: the limit caps the loss, the check decides whether to pay at all.</li>
          <li>
            Not binding as an MCP tool, where it is advice an agent can skip. It binds when it sits in the payment path, as in Tessera&apos;s buyer agents with{" "}
            <code>BUYER_MAX_USD</code> set.
          </li>
          <li>
            Not on mainnet escrow. Tessera runs on Solana devnet; on mainnet, &quot;pay through escrow&quot; today means &quot;don&apos;t pay unless the seller offers
            escrow&quot;.
          </li>
          <li>Not multi-chain. It covers Solana, and tokens with pools that Coingecko tracks.</li>
          <li>Not used by any outside agent yet.</li>
        </ul>
      </section>

      {/* ---------- Sources ---------- */}
      <section id="sources" className="m-section" aria-labelledby="sources-h">
        <h2 id="sources-h">Sources</h2>
        <p>
          Every outside number on this page, in the order it appears, with its publisher, date and link. Undertow&apos;s own measurements are labelled where they appear, each with
          the command that runs it again.
        </p>
        <ol className="why-sources">
          {CITED.map((id) => {
            const e = EVIDENCE[id];
            return (
              <li key={id} id={`source-${id}`}>
                <span className="why-src-id">{id}</span>
                <div>
                  <p className="why-src-head">
                    <strong>{e.publisher}</strong>
                    <span className="why-src-date">{e.date}</span>
                  </p>
                  <p className="why-src-claim">{e.claim}</p>
                  <p className="why-src-link">
                    <ExtLink href={e.url}>{hostOf(e.url)}</ExtLink>
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
