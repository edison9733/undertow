import Link from "next/link";
import { ExampleChips, ScanList, ScanProvider } from "@/components/home/LiveScan";
import { SearchBox } from "@/components/home/SearchBox";
import { CodeLine } from "@/components/ui/CopyButton";
import { SectionHead } from "@/components/ui/bits";
import { IconArrow } from "@/components/ui/icons";

const STEPS: Array<{ title: string; text: string; source?: string; note?: string }> = [
  {
    title: "Read the trade tape",
    text: "The token's latest swaps from the Coingecko on-chain API: every trade with its wallet, side, size and Solana signature.",
    source: "/onchain/networks/solana/tokens/{mint}/trades",
  },
  {
    title: "Sort every wallet",
    text: "Bots trade at machine speed or in dust. Round-trippers buy and sell straight back. Everyone else picked a side, and only that counts as real volume.",
    note: "Undertow's own rules, with thresholds",
  },
  {
    title: "Look up wallet histories",
    text: "For the biggest wallets, Coingecko wallet PnL shows the all-time record: proven traders, brand-new wallets, or bots that trade everything.",
    source: "/onchain/wallets/{address}/pnl",
  },
  {
    title: "Check receipts on Solana",
    text: "Undertow re-reads sample trades from Solana mainnet and confirms the signer, the time and the amount match Coingecko's rows.",
    source: "getTransaction, Solana RPC",
  },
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

export default function HomePage() {
  return (
    <ScanProvider>
      <section className="hero">
        <div className="container">
          <p className="eyebrow hero-eyebrow">An AI agent for Solana tokens</p>
          <h1>
            Volume lies. <span>Wallets don&apos;t.</span>
          </h1>
          <p className="lede">
            Undertow is an AI agent that shows who is really trading a Solana token: bots, round trips, brand-new wallets or real traders, with a Solana receipt behind every
            number.
          </p>
          <SearchBox />
          <ExampleChips />
        </div>
        <HeroWaves />
      </section>

      <section className="section" aria-labelledby="scan-h">
        <div className="container">
          <ScanList />
        </div>
      </section>

      <section className="section" aria-labelledby="how-h">
        <div className="container">
          <SectionHead id="how-h" eyebrow="How it works" title="Four steps, each one a real call">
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
                Give Claude or any MCP client four read-only tools: <code>undertow_check_token</code>, <code>undertow_guard_swap</code>, <code>undertow_scan</code> and{" "}
                <code>undertow_wallet</code>.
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
                block with reasons. Undertow only checks. It never builds, signs or sends a transaction.
              </p>
            </div>
            <Link className="btn btn--primary" href="/guard">
              Try the guard <IconArrow />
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
