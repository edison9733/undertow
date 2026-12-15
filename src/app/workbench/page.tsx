import Link from "next/link";
import type { ReactNode } from "react";
import { ExampleChips, ScanList, ScanProvider } from "@/components/home/LiveScan";
import { SearchBox } from "@/components/home/SearchBox";
import { CodeLine } from "@/components/ui/CopyButton";
import { Src, Tag } from "@/components/ui/Src";
import { SectionHead } from "@/components/ui/bits";
import { IconArrow } from "@/components/ui/icons";

/** Goes next to the payment and recipient checks wherever they are tagged New. */
const NEW_LINE = "New in December 2026. No outside agent uses it yet.";

const STEPS: Array<{ title: string; text: string; source?: string; note?: string }> = [
  {
    title: "Read the trade tape",
    text: "The token's latest swaps from the Coingecko on-chain API: every trade with its wallet, side, size and Solana signature.",
    source: "/onchain/networks/solana/tokens/{mint}/trades",
  },
  {
    title: "Sort every wallet",
    text: "Bots trade at machine speed or in dust. Round-trippers buy and sell straight back. Everyone else picked a side, and that is what counts as real volume.",
    note: "Undertow's own rules, with thresholds",
  },
  {
    title: "Look up wallet histories",
    text: "For the biggest wallets, Coingecko wallet PnL shows the all-time record: proven traders, brand-new wallets, or bots that trade everything.",
    source: "/onchain/wallets/{address}/pnl",
  },
  {
    title: "Check receipts on Solana",
    text: "With live data, Undertow re-reads sample trades from Solana mainnet and confirms the signer, the time and the amount match Coingecko's rows.",
    source: "getTransaction, Solana RPC",
  },
];

const PAY_PATH: Array<{ title: string; text: string; tag?: ReactNode }> = [
  { title: "The offer", text: "A merchant answers 402 Payment Required: this token, this amount, this wallet." },
  { title: "Undertow checks", text: "The token, its value, the recipient. Pay, escrow or don't pay, with reasons.", tag: <Tag kind="new" /> },
  { title: "Escrow", text: "The payment lands in Tessera's on-chain vault, not with the merchant.", tag: <Tag kind="devnet" /> },
  { title: "Proof of delivery", text: "The merchant commits the answer's hash on Solana, then delivers.", tag: <Tag kind="devnet" /> },
  { title: "Paid or refunded", text: "The merchant is paid after a hold set by its on-chain record. No answer: full refund.", tag: <Tag kind="devnet" /> },
];

/** A path that may break after each slash instead of mid-word. */
function BreakablePath({ path }: { path: string }) {
  const parts = path.split("/");
  return (
    <>
      {parts.map((p, i) => (
        <span key={i}>
          {p}
          {i < parts.length - 1 ? (
            <>
              /<wbr />
            </>
          ) : null}
        </span>
      ))}
    </>
  );
}

/** One "Why this exists" card: the problem, how we know, then what Undertow does. In that order. */
function WhyCard({ n, title, problem, know, does, status }: { n: string; title: string; problem: ReactNode; know: ReactNode; does: ReactNode; status: ReactNode }) {
  return (
    <article className="home-why-card">
      <span className="step-n">{n}</span>
      <h3>{title}</h3>
      <dl>
        <div className="home-why-problem">
          <dt>The problem</dt>
          <dd>{problem}</dd>
        </div>
        <div>
          <dt>How we know</dt>
          <dd>{know}</dd>
        </div>
        <div>
          <dt>What Undertow does</dt>
          <dd>{does}</dd>
        </div>
      </dl>
      <div className="home-why-status">{status}</div>
    </article>
  );
}

export default function HomePage() {
  return (
    <ScanProvider>
      <section className="hero">
        <div className="container">
          <p className="eyebrow hero-eyebrow">Undertow&apos;s workbench · new, built from 2 December 2026</p>
          <h1>
            Volume lies. <span>Wallets don&apos;t.</span>
          </h1>
          <p className="lede">
            Before an AI agent buys a token, pays an x402 bill or accepts a token as payment, Undertow checks the volume, the payment and the wallet on the other side. The answer
            is pay, pay through escrow or don&apos;t pay, with the rule and a receipt behind every reason.
          </p>
          <SearchBox />
          <ExampleChips />
          <p className="hero-pay">
            <Link href="/pay">
              Or check a payment <IconArrow />
            </Link>
          </p>
        </div>
        <HeroWaves />
      </section>

      <section className="section" aria-labelledby="questions-h">
        <div className="container">
          <SectionHead id="questions-h" eyebrow="What it checks" title="Three questions before an agent's money moves" />
          <div className="ways">
            <article className="way">
              <div className="way-top">
                <h3>Is the volume real?</h3>
                <Tag kind="run" />
              </div>
              <p>
                Undertow reads the token&apos;s trades from the Coingecko on-chain API, sorts every wallet into bot, round trip or real trader by written rules, and gives the share of
                volume from real traders, with the Solana trades behind it.
              </p>
              <a className="way-link" href="#scan">
                See the scan of trending pools <span aria-hidden="true">↓</span>
              </a>
            </article>
            <article className="way">
              <div className="way-top">
                <h3>Is this payment what it says?</h3>
                <Tag kind="new" />
              </div>
              <p>
                An x402 bill names its own token, amount and recipient. Undertow checks whether a token calling itself USDC, USDT, PYUSD or SOL is the issuer&apos;s real mint or a copy,
                what the amount is worth at market and on-chain prices, what it would really fetch if sold now, and whether that is within the agent&apos;s own limit.
              </p>
              <p className="way-status">{NEW_LINE}</p>
              <Link className="way-link" href="/pay">
                Check a payment <IconArrow />
              </Link>
            </article>
            <article className="way">
              <div className="way-top">
                <h3>Who is on the other side?</h3>
                <Tag kind="new" />
              </div>
              <p>
                Undertow reads how old the recipient&apos;s wallet is and who funded it, its latest Solana transactions, what it holds and its profit and loss, and whether it trades
                the token as a bot or round-trip wallet. The age, the funder and the recent transactions come from Solana, so they are read with live data; replay mode skips them.
              </p>
            </article>
          </div>
          <p className="steps-after">
            For a payment, the answer is pay, pay through escrow, or don&apos;t pay. Undertow never moves the money itself. When the seller sells through Tessera, the payment waits in
            Tessera&apos;s escrow on Solana until the delivery&apos;s hash is on-chain (devnet today).
          </p>
        </div>
      </section>

      <section className="section" id="scan" aria-labelledby="scan-h">
        <div className="container">
          <ScanList />
        </div>
      </section>

      <section className="section" aria-labelledby="why-h">
        <div className="container">
          <SectionHead id="why-h" eyebrow="Why this exists" title="The numbers agents decide on are cheap to fake" />
          <div className="home-why">
            <WhyCard
              n="01"
              title="The volume"
              problem="Trending lists rank tokens partly on volume, agent toolkits hand those lists to agents, and volume is cheap to fake."
              know={
                <>
                  <p>
                    By Bitquery&apos;s tests, 58% of the Solana DEX volume it could price over 30 days was not real trading. Bitquery calls this a floor and an inference.{" "}
                    <Src id="A1" />
                  </p>
                  <p>
                    A public vendor sells 100,000 USD of volume for 2.1 SOL. <Src id="A15" />
                  </p>
                </>
              }
              does={<p>Labels every wallet bot, round trip or real trader by written rules, gives the share of volume from real traders, and shows the trades behind it.</p>}
              status={
                <p>
                  <Tag kind="run" />
                </p>
              }
            />
            <WhyCard
              n="02"
              title="The payment"
              problem="An x402 bill says what to pay, how much and to whom. The agent has to trust it."
              know={
                <>
                  <p>
                    Until August 2026 the default x402 client set no spending limit, and the server set the amount, the token and the recipient. <Src id="F12" />
                  </p>
                  <p>
                    In a sandboxed test, hidden instructions on web pages got 4 of 26 AI models to pay for a fake 3 USD licence. <Src id="F14" />
                  </p>
                </>
              }
              does={<p>Checks the token, its value and the recipient before the agent signs.</p>}
              status={
                <p>
                  <Tag kind="new" />
                </p>
              }
            />
            <WhyCard
              n="03"
              title="The other side"
              problem="The agent does not know who it is paying, and a payment that has left its wallet is with the seller, whether the work arrives or not."
              know={
                <>
                  <p>
                    Look-alike payment addresses targeted about 4.5 million Solana wallets in 11 months; at least 940,106 USD went to fakes, a floor. <Src id="F19" />
                  </p>
                  <p>How often sellers fail to deliver: no data yet.</p>
                </>
              }
              does={
                <p>
                  Reads the recipient&apos;s wallet before the agent pays. When the check is not sure, it says pay through escrow. With a seller on Tessera, the money waits in
                  Tessera&apos;s escrow until the delivery&apos;s hash is on-chain and a hold has passed, and unanswered orders are refunded.
                </p>
              }
              status={
                <>
                  <p>
                    <Tag kind="new" />
                  </p>
                  <p>
                    <Tag kind="devnet">Escrow on devnet</Tag>
                  </p>
                </>
              }
            />
          </div>
          <p className="steps-after">
            <b className="strong">What we have not proven yet:</b> that agent builders have lost money this way. We have not interviewed them yet; that is next.{" "}
            <Link className="home-why-more" href="/why">
              The full case, with every source <IconArrow />
            </Link>
          </p>
        </div>
      </section>

      <section className="section" aria-labelledby="how-h">
        <div className="container">
          <SectionHead id="how-h" eyebrow="How it works" title="How question 1 works: four steps, each one a real call">
            The page shows each step live while the agent works, then the report with every number traced to its source.
          </SectionHead>
          <ol className="steps">
            {STEPS.map((s, i) => (
              <li key={s.title} className="step-card">
                <span className="step-n">{String(i + 1).padStart(2, "0")}</span>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
                {s.source ? (
                  <code className="step-src">
                    <BreakablePath path={s.source} />
                  </code>
                ) : (
                  <Link className="step-note" href="/methods">
                    {s.note}
                  </Link>
                )}
              </li>
            ))}
          </ol>
          <p className="steps-after">
            Then it decides: <b className="t-clear">Clear</b>, <b className="t-caution">Caution</b> or <b className="t-avoid">Avoid</b>, by rules{" "}
            <Link href="/methods">written down on the Methods page</Link>, with a short brief in which code fills in every number.
          </p>

          <div className="home-path">
            <SectionHead id="path-h" eyebrow="How a payment goes" title="Five steps, from the offer to paid or refunded" />
            <ol className="steps steps--five" aria-labelledby="path-h">
              {PAY_PATH.map((s, i) => (
                <li key={s.title} className="step-card">
                  <span className="step-n">{String(i + 1).padStart(2, "0")}</span>
                  <h3>{s.title}</h3>
                  <p>{s.text}</p>
                  {s.tag}
                </li>
              ))}
            </ol>
            <p className="steps-after">
              Steps 3 to 5 run on Solana devnet with devnet USDC. Step 2 is new in December 2026: Tessera&apos;s buyer agents can run it before they pay, against a limit set in{" "}
              <code>BUYER_MAX_USD</code>. No outside agent uses it yet. Undertow&apos;s token fact check is built to be sold to other agents this way, for 0.40 devnet USDC. It is
              tested against the escrow program on a local validator; the hosted demo agents do not list it yet, and no outside agent has bought it. On devnet, Coingecko has no data on the recipient, so there the escrow and the merchant&apos;s on-chain record are the check on who is paid.
            </p>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="ways-h">
        <div className="container">
          <SectionHead id="ways-h" eyebrow="Three ways in" title="One agent, wherever you work" />
          <div className="ways">
            <article className="way">
              <h3>Website</h3>
              <p>Paste a mint, a pool address or a ticker above. Hover or tap any number in a report to see where it came from.</p>
              <Link className="way-link" href="/methods">
                How Undertow decides <IconArrow />
              </Link>
            </article>
            <article className="way">
              <h3>Terminal</h3>
              <p>The same agent and the same report, in your terminal. Add --json for the full report.</p>
              <CodeLine code="npm run cli -- check <mint>" label="terminal command" />
            </article>
            <article className="way">
              <h3>MCP tool for AI agents</h3>
              <p>
                Give Claude or any MCP client five read-only tools: <code>undertow_check_token</code>, <code>undertow_guard_swap</code>, <code>undertow_check_payment</code>,{" "}
                <code>undertow_scan</code> and <code>undertow_wallet</code>.
              </p>
              <CodeLine code="claude mcp add undertow -- npm run -s --prefix /path/to/undertow mcp" label="MCP command" />
            </article>
          </div>
          <div className="guard-callout">
            <div>
              <p className="eyebrow">Swap guard for agents</p>
              <h3>Ask before you sign</h3>
              <p>
                Before an agent swaps, it asks Undertow. The guard compares Jupiter&apos;s quote with Coingecko&apos;s on-chain prices, checks who trades the token, and answers allow, warn or
                block with reasons. Undertow checks. It never builds, signs or sends a transaction.
              </p>
            </div>
            <Link className="btn btn--primary" href="/guard">
              Try the guard <IconArrow />
            </Link>
          </div>
          <div className="guard-callout">
            <div>
              <p className="eyebrow">Payment check for agents</p>
              <h3>
                Ask before you pay <Tag kind="new" />
              </h3>
              <p>
                Paste a 402 offer, or a token, an amount and a recipient. Undertow says pay, pay through escrow or don&apos;t pay, and why. It never holds keys or pays.
              </p>
            </div>
            <Link className="btn btn--primary" href="/pay">
              Check a payment <IconArrow />
            </Link>
          </div>
        </div>
      </section>
    </ScanProvider>
  );
}

/** Decoration only: thin waves behind the hero, the surface and the current beneath it. */
function HeroWaves() {
  const wave = (y: number, amp: number) => {
    let d = `M -20 ${y}`;
    for (let x = -20; x < 1240; x += 160) d += ` q 40 ${-amp} 80 0 t 80 0`;
    return d;
  };
  return (
    <svg className="hero-waves" viewBox="0 0 1200 260" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d={wave(70, 18)} />
      <path d={wave(110, 14)} />
      <path d={wave(150, 10)} />
      <path className="hero-wave-under" d={wave(205, -16)} />
    </svg>
  );
}
