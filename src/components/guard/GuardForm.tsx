"use client";

// The swap guard: an agent (or a person) asks "should I make this swap?" before signing.
// The form posts to /api/guard; Undertow only checks and never builds, signs or sends anything.

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { pct, price, short, usd } from "@/engine/format";
import type { GuardResult } from "@/engine/guard";
import { amount, FALLBACK_EXAMPLES, isAddressLike, KNOWN_MINTS, signedPct, SOL_MINT, USDC_MINT } from "@/lib/ui";
import { Attribution, DataBadge, OwnNote, SplitBar, SplitLegend, VerdictChip } from "@/components/ui/bits";
import { CodeLine } from "@/components/ui/CopyButton";
import { IconArrow, IconCheck, IconChevron, IconCross, IconSwap, IconWarn, Spinner } from "@/components/ui/icons";

const IconChevronDown = () => <IconChevron size={15} className="chev" />;
import { CallTable } from "@/components/report/Tables";

type Phase =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "done"; result: GuardResult }
  | { status: "error"; message: string };

const DECISION = {
  allow: { label: "Allow", line: "Nothing in Undertow's checks stands in the way of this swap." },
  warn: { label: "Warn", line: "Read the reasons before you sign." },
  block: { label: "Block", line: "Undertow would not make this swap." },
} as const;

export function GuardForm({ initialIn, initialOut, initialAmount }: { initialIn?: string; initialOut?: string; initialAmount?: string }) {
  const [inputMint, setInputMint] = useState(initialIn && isAddressLike(initialIn) ? initialIn : SOL_MINT);
  const [outputMint, setOutputMint] = useState(initialOut && isAddressLike(initialOut) ? initialOut : "");
  const [amountText, setAmountText] = useState(initialAmount && Number(initialAmount) > 0 ? initialAmount : "1");
  const [bpsText, setBpsText] = useState("100");
  const [touched, setTouched] = useState(false);
  const [phase, setPhase] = useState<Phase>({ status: "idle" });
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);

  const amountNum = Number(amountText);
  const bpsNum = Number(bpsText);
  const errors: Partial<Record<"in" | "out" | "amount" | "bps", string>> = {};
  if (!isAddressLike(inputMint.trim())) errors.in = "Paste a Solana mint address.";
  if (!isAddressLike(outputMint.trim())) errors.out = outputMint.trim() ? "That is not a Solana mint address." : "Paste the mint of the token you want.";
  else if (outputMint.trim() === inputMint.trim()) errors.out = "Pick a different token from the one you pay with.";
  if (!Number.isFinite(amountNum) || amountNum <= 0) errors.amount = "Enter an amount above 0.";
  if (!Number.isInteger(bpsNum) || bpsNum < 1 || bpsNum > 5000) errors.bps = "1 to 5000 bps.";
  const valid = Object.keys(errors).length === 0;
  const inSymbol = KNOWN_MINTS[inputMint.trim()] ?? "tokens";

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (!valid) return;
    setPhase({ status: "loading" });
    try {
      const res = await fetch("/api/guard", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ inputMint: inputMint.trim(), outputMint: outputMint.trim(), amount: amountNum, slippageBps: bpsNum }),
      });
      const body = (await res.json().catch(() => null)) as (GuardResult & { error?: string }) | null;
      if (!res.ok || !body || typeof body.error === "string") {
        setPhase({ status: "error", message: body?.error ?? `The guard failed (HTTP ${res.status}).` });
        return;
      }
      setPhase({ status: "done", result: body });
      const qs = new URLSearchParams({ in: inputMint.trim(), out: outputMint.trim(), amount: amountText.trim() });
      window.history.replaceState(null, "", `/guard?${qs.toString()}`);
    } catch {
      setPhase({ status: "error", message: "Could not reach the Undertow server." });
    }
  }

  const swapSides = () => {
    setInputMint(outputMint || inputMint);
    setOutputMint(inputMint);
  };

  const payload = JSON.stringify(
    {
      inputMint: inputMint.trim() || SOL_MINT,
      outputMint: outputMint.trim() || "<mint you want>",
      amount: Number.isFinite(amountNum) && amountNum > 0 ? amountNum : 1,
      slippageBps: Number.isInteger(bpsNum) && bpsNum > 0 ? bpsNum : 100,
    },
    null,
    2,
  ).replace(/\n/g, "\n  ");
  const curl = `curl -s -X POST ${origin || "http://localhost:3000"}/api/guard \\\n  -H 'content-type: application/json' \\\n  -d '${payload}'`;

  return (
    <div className="guard-grid">
      <div className="guard-main">
        <form className="card guard-form" onSubmit={submit} noValidate>
          <div className="field">
            <label htmlFor="g-in">You pay</label>
            <input id="g-in" className="input mono" value={inputMint} onChange={(e) => setInputMint(e.target.value)} spellCheck={false} autoComplete="off" aria-invalid={touched && !!errors.in} aria-describedby="g-in-help" />
            <div className="field-help" id="g-in-help">
              <QuickPicks onPick={setInputMint} current={inputMint} picks={[["SOL", SOL_MINT], ["USDC", USDC_MINT]]} />
              {touched && errors.in && <span className="field-err">{errors.in}</span>}
            </div>
          </div>

          <div className="swap-row">
            <button type="button" className="btn btn--sm btn--ghost" onClick={swapSides} aria-label="Swap the two tokens">
              <IconSwap size={15} /> Swap sides
            </button>
          </div>

          <div className="field">
            <label htmlFor="g-out">You get</label>
            <input
              id="g-out"
              className="input mono"
              value={outputMint}
              onChange={(e) => setOutputMint(e.target.value)}
              placeholder="Mint of the token you want"
              spellCheck={false}
              autoComplete="off"
              aria-invalid={touched && !!errors.out}
              aria-describedby="g-out-help"
            />
            <div className="field-help" id="g-out-help">
              <QuickPicks onPick={setOutputMint} current={outputMint} picks={[["USDC", USDC_MINT], ["SOL", SOL_MINT], ...FALLBACK_EXAMPLES.map((x) => [x.symbol, x.mint] as [string, string])]} />
              {touched && errors.out && <span className="field-err">{errors.out}</span>}
            </div>
          </div>

          <div className="field-row">
            <div className="field">
              <label htmlFor="g-amt">Amount</label>
              <div className="input-suffix">
                <input id="g-amt" className="input mono" inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} aria-invalid={touched && !!errors.amount} />
                <span>{inSymbol}</span>
              </div>
              {touched && errors.amount && <span className="field-err">{errors.amount}</span>}
            </div>
            <div className="field">
              <label htmlFor="g-bps">Slippage</label>
              <div className="input-suffix">
                <input id="g-bps" className="input mono" inputMode="numeric" value={bpsText} onChange={(e) => setBpsText(e.target.value)} aria-invalid={touched && !!errors.bps} />
                <span>bps{Number.isFinite(bpsNum) && bpsNum > 0 ? ` = ${(bpsNum / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%` : ""}</span>
              </div>
              {touched && errors.bps && <span className="field-err">{errors.bps}</span>}
            </div>
          </div>

          <button type="submit" className="btn btn--primary btn--wide" disabled={phase.status === "loading"}>
            {phase.status === "loading" ? (
              <>
                <Spinner size={15} /> Checking the swap
              </>
            ) : (
              "Check this swap"
            )}
          </button>
          <p className="guard-never">Undertow only checks. It never builds, signs or sends a transaction.</p>
        </form>

        {phase.status === "loading" && (
          <div className="card guard-wait" role="status">
            <Spinner size={16} />
            <div>
              <strong>Checking the swap</strong>
              <span>Reading Coingecko prices for both tokens, asking Jupiter for a quote, and checking who trades the long-tail token. This takes up to 20 s.</span>
            </div>
          </div>
        )}
        {phase.status === "error" && (
          <div className="card fail-card" role="alert">
            <h2>The guard could not check this swap</h2>
            <p className="fail-msg">{phase.message}</p>
          </div>
        )}
        {phase.status === "done" && <GuardResultView r={phase.result} />}
      </div>

      <aside className="guard-side" aria-label="Use the guard from an agent">
        <div className="card">
          <p className="eyebrow">For agents</p>
          <h2 className="side-h">Call it before you sign</h2>
          <p className="muted small">The same check as this form, as one request. It returns allow, warn or block with reasons.</p>
          <CodeLine code={curl} label="curl request" />
          <p className="side-sub">MCP tool</p>
          <p className="small">
            <code>undertow_guard_swap</code> with <code>inputMint</code>, <code>outputMint</code>, <code>amount</code> and optional <code>slippageBps</code>.
          </p>
          <CodeLine code="claude mcp add undertow -- npm run -s --prefix /path/to/undertow mcp" label="MCP command" />
        </div>
      </aside>
    </div>
  );
}

function QuickPicks({ picks, current, onPick }: { picks: Array<[string, string]>; current: string; onPick: (mint: string) => void }) {
  return (
    <span className="picks">
      {picks.map(([sym, mint]) => (
        <button key={mint} type="button" className={`pick ${current.trim() === mint ? "is-on" : ""}`} onClick={() => onPick(mint)} aria-pressed={current.trim() === mint}>
          {sym}
        </button>
      ))}
    </span>
  );
}

function GuardResultView({ r }: { r: GuardResult }) {
  const d = DECISION[r.decision];
  const q = r.quote;
  const rep = r.report;
  return (
    <div className="guard-result">
      <section className={`card decision decision--${r.decision}`} aria-labelledby="decision-h">
        <div className="decision-top">
          <p className="eyebrow">Decision</p>
          {rep ? <DataBadge mode={rep.data.mode} recordedAt={rep.data.recordedAt} /> : <DataBadge mode={r.dataMode} recordedAt={r.recordedAt} />}
        </div>
        <h2 id="decision-h" className="decision-label">
          <span className="verdict-ring" aria-hidden="true" />
          {d.label}
        </h2>
        <p className="decision-line">
          {d.line} {amount(r.amount)} {r.input.symbol} <IconArrow size={12} /> {r.output.symbol}.
        </p>
        <ul className="greasons">
          {r.reasons.map((x, i) => (
            <li key={i} className={`greason greason--${x.level}`}>
              {x.level === "ok" ? <IconCheck size={15} /> : x.level === "warn" ? <IconWarn size={15} /> : <IconCross size={15} />}
              <span>{x.text}</span>
            </li>
          ))}
        </ul>
        <OwnNote>The decision rules are Undertow&apos;s own, not Coingecko fields.</OwnNote>
      </section>

      <div className="guard-cards">
        <section className="card" aria-labelledby="quote-h">
          <p className="eyebrow" id="quote-h">
            Jupiter quote
          </p>
          {q ? (
            <dl className="kv">
              <div>
                <dt>You pay</dt>
                <dd>
                  {amount(r.amount)} {r.input.symbol}
                </dd>
              </div>
              <div>
                <dt>Quote</dt>
                <dd>
                  {amount(q.outAmount)} {r.output.symbol}
                </dd>
              </div>
              <div>
                <dt>Minimum after slippage</dt>
                <dd>
                  {amount(q.minOutAmount)} {r.output.symbol}
                </dd>
              </div>
              <div>
                <dt>Slippage</dt>
                <dd>{q.slippageBps} bps</dd>
              </div>
              <div>
                <dt>Price impact</dt>
                <dd>{q.priceImpact === null ? "n/a" : pct(q.priceImpact, 2)}</dd>
              </div>
              <div>
                <dt>Route</dt>
                <dd className="route">{q.route.length ? q.route.join(" → ") : "n/a"}</dd>
              </div>
            </dl>
          ) : (
            <p className="muted">No quote: Jupiter returned no route for this swap.</p>
          )}
        </section>

        <section className="card" aria-labelledby="prices-h">
          <p className="eyebrow" id="prices-h">
            Coingecko prices
          </p>
          <dl className="kv">
            <div>
              <dt>{r.input.symbol}</dt>
              <dd>{price(r.input.priceUsd)}</dd>
            </div>
            <div>
              <dt>{r.output.symbol}</dt>
              <dd>{price(r.output.priceUsd)}</dd>
            </div>
            <div>
              <dt>Fair amount at these prices</dt>
              <dd>{r.fairOutAmount === null ? "n/a" : `${amount(r.fairOutAmount)} ${r.output.symbol}`}</dd>
            </div>
            <div>
              <dt>Quote against fair</dt>
              <dd className={r.deviation === null ? "" : r.deviation <= -0.05 ? "neg" : r.deviation <= -0.02 ? "warnc" : ""}>{signedPct(r.deviation, 2)}</dd>
            </div>
            <div>
              <dt>Value in</dt>
              <dd>{r.input.priceUsd === null ? "n/a" : usd(r.amount * r.input.priceUsd)}</dd>
            </div>
          </dl>
          <Attribution />
        </section>
      </div>

      {r.checkedToken && (
        <section className="card checked" aria-labelledby="checked-h">
          <div className="checked-top">
            <div>
              <p className="eyebrow" id="checked-h">
                Who trades {r.checkedToken.symbol}
              </p>
              <p className="checked-line">
                <VerdictChip level={r.checkedToken.verdict} label={r.checkedToken.verdictLabel} /> <span className="mono">{short(r.checkedToken.mint, 6)}</span>
              </p>
            </div>
            <Link className="btn btn--sm" href={`/t/${r.checkedToken.mint}`}>
              Full report <IconArrow />
            </Link>
          </div>
          {rep && rep.tape.trades > 0 && (
            <div className="checked-split">
              <SplitBar real={rep.tape.realShare} bots={rep.tape.botShare} churn={rep.tape.churnShare} />
              <SplitLegend real={rep.tape.realShare} bots={rep.tape.botShare} churn={rep.tape.churnShare} />
              <p className="small">A quick check on its own sample of trades. Every check reads the trades of its own moment, so one large wallet near a threshold can move between bots and round trips.</p>
            </div>
          )}
          {r.checkedToken.topFindings.length > 0 && (
            <ul className="checked-findings">
              {r.checkedToken.topFindings.map((t) => (
                <li key={t}>
                  <IconWarn size={14} />
                  {t}
                </li>
              ))}
            </ul>
          )}
          <OwnNote>Verdict and volume split are Undertow&apos;s own rules, not Coingecko fields.</OwnNote>
          <Attribution />
        </section>
      )}

      {r.calls.length > 0 && (
        <details className="calls card">
          <summary>
            <span className="calls-title">Calls for the prices and the quote</span>
            <span className="calls-sum">
              {r.calls.length} calls{rep ? ` · the token check made ${rep.calls.length} more` : ""}
            </span>
            <IconChevronDown />
          </summary>
          <CallTable calls={r.calls} />
        </details>
      )}
    </div>
  );
}
