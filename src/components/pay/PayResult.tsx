"use client";

// The answer of a payment check: the decision first, in plain words, then the money, the volume and
// the other side, then every rule with its receipts (call ids), then where the data came from.
// Every number and rule comes from the engine's result; this file only lays it out.

import Link from "next/link";
import { useCallback, useState } from "react";
import { ago, count, pct, price, short, solscanAccount, solscanToken, usd, utcTime } from "@/engine/format";
import type { PaymentCheck, PayLevel, PayReason, PayRole } from "@/engine/pay-check";
import type { CallRecord, WalletLabel } from "@/engine/types";
import { amount, LABELS, SERVICE_NAME, signedUsd, utcDateTime } from "@/lib/ui";
import { Addr, Attribution, CheckMark, DataBadge, OwnNote, TxLink, VerdictChip } from "@/components/ui/bits";
import { IconArrow, IconCheck, IconChevron, IconCross, IconWarn } from "@/components/ui/icons";
import { CallTable } from "@/components/report/Tables";

/** What /api/pay returns: the check, plus which 402 option it is when a 402 was pasted. */
export type PayResponse = PaymentCheck & { options?: number; index?: number; x402Notes?: string[] };

const DECISION_LABEL: Record<PayRole, Record<PaymentCheck["decision"], string>> = {
  payer: { pay: "Pay", escrow: "Pay through escrow", block: "Don't pay" },
  payee: { pay: "Accept", escrow: "Accept with a margin", block: "Don't accept" },
};
// Reuses the swap guard's decision colours.
const TONE = { pay: "allow", escrow: "warn", block: "block" } as const;
const LEVEL_NAME: Record<PayLevel, string> = { block: "Block", warn: "Warn", ok: "OK" };
const levelClass = (l: PayLevel | undefined) => (l === "block" ? "neg" : l === "warn" ? "warnc" : "");

function LevelIcon({ level }: { level: PayLevel }) {
  if (level === "ok") return <IconCheck size={15} />;
  if (level === "warn") return <IconWarn size={15} />;
  return <IconCross size={15} />;
}

export function PayResult({ r, busy, onPickOption }: { r: PayResponse; busy: boolean; onPickOption: (index: number) => void }) {
  const [callsOpen, setCallsOpen] = useState(false);
  const calls = new Map(r.calls.map((c) => [c.id, c]));
  const rule = (id: string) => r.reasons.find((x) => x.rule === id);

  const focusCall = useCallback((id: string) => {
    setCallsOpen(true);
    window.setTimeout(() => {
      const row = document.getElementById(`call-${id}`);
      if (!row) return;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      row.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
      row.classList.remove("flash");
      void row.offsetWidth;
      row.classList.add("flash");
    }, 80);
  }, []);

  const a = r.asset;
  const m = r.amount;
  const sym = a.symbol ?? short(a.mint);
  const payer = r.role === "payer";
  const drivers = [...r.reasons.filter((x) => x.level === "block"), ...r.reasons.filter((x) => x.level === "warn")];
  const what = m.whole !== null ? `${amount(m.whole)} ${sym}` : `${m.atomic} atomic units of ${sym}`;
  const worth = m.paperUsd !== null ? ` (worth ${usd(m.paperUsd)})` : " (no price)";
  const summary = payer ? `Paying ${what}${worth}${r.recipient ? ` to ${short(r.recipient.address)}` : ""}.` : `Being paid ${what}${worth}.`;
  const devnet = r.network === "devnet";

  return (
    <div className="guard-result pay-result">
      {r.options !== undefined && r.options > 1 && (
        <div className="card pay-options" role="group" aria-label="Payment options in this 402">
          <p>
            This 402 offers {count(r.options)} ways to pay on Solana. This is Solana option {(r.index ?? 0) + 1}; pick another to check it.
          </p>
          <span className="picks">
            {Array.from({ length: Math.min(r.options, 12) }, (_, i) => (
              <button key={i} type="button" className={`pick ${i === r.index ? "is-on" : ""}`} aria-pressed={i === r.index} disabled={busy} onClick={() => onPickOption(i)}>
                Solana option {i + 1}
              </button>
            ))}
          </span>
        </div>
      )}
      {r.x402Notes && r.x402Notes.length > 0 && (
        <ul className="notes">
          {r.x402Notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}

      {/* 1. The decision, in plain words */}
      <section className={`card decision decision--${TONE[r.decision]} pay-decision`} aria-labelledby="pay-decision-h">
        <div className="decision-top">
          <p className="eyebrow">{payer ? "Should you pay this?" : "Should you accept this?"}</p>
          <DataBadge mode={r.dataMode} recordedAt={r.recordedAt} at={r.checkedAt} />
        </div>
        <h2 id="pay-decision-h" className="decision-label">
          <span className="verdict-ring" aria-hidden="true" />
          {DECISION_LABEL[r.role][r.decision]}
        </h2>
        <p className="decision-line">{r.advice}</p>
        <p className="pay-summary">{summary}</p>
        {r.resource && (
          <p className="pay-for">
            <span>For</span> {r.resource}
          </p>
        )}
        {drivers.length > 0 ? (
          <ul className="greasons">
            {drivers.slice(0, 3).map((x, i) => (
              <li key={i} className={`greason greason--${x.level}`}>
                <LevelIcon level={x.level} />
                <span>
                  <span className="sr-only">{LEVEL_NAME[x.level]}: </span>
                  {x.text}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="pay-allpass">
            <IconCheck size={15} /> Every rule that ran passed.
          </p>
        )}
        {drivers.length > 3 && <p className="small muted pay-more">{drivers.length - 3} more below, with every rule that passed.</p>}
      </section>

      {/* 2. The money */}
      <section className="card pay-block" aria-labelledby="pay-money-h">
        <p className="eyebrow">Is this payment what it says?</p>
        <h2 id="pay-money-h">The money</h2>
        <p className="pay-answer">
          <RealMark r={r} />
        </p>
        <dl className="kv">
          <div>
            <dt>Token</dt>
            <dd>
              {sym}
              {a.name ? <span className="muted pay-name"> {a.name}</span> : null} <SolAddr a={a.mint} kind="token" devnet={devnet} />
            </dd>
          </div>
          <div>
            <dt>Amount</dt>
            <dd>
              {m.whole !== null ? `${amount(m.whole)} ${sym}` : "n/a: decimals unknown"}
              <span className="pay-atomic">{m.atomic} atomic units</span>
            </dd>
          </div>
          <div>
            <dt>{r.dataMode === "replay" ? "Worth when recorded" : "Worth now"}</dt>
            <dd className={levelClass(rule("PAY-2")?.level)}>{m.paperUsd !== null ? usd(m.paperUsd) : "no price"}</dd>
          </div>
          {payer && m.maxUsd !== null && (
            <div>
              <dt>Your limit</dt>
              <dd className={levelClass(rule("PAY-4")?.level)}>
                {usd(m.maxUsd)}
                {rule("PAY-4") ? (rule("PAY-4")?.level === "block" ? ": over it" : ": under it") : ""}
              </dd>
            </div>
          )}
          <div>
            <dt>Market price (Coingecko, aggregated)</dt>
            <dd>{a.marketPriceUsd !== null ? price(a.marketPriceUsd) : "none"}</dd>
          </div>
          <div>
            <dt>On-chain DEX price (Coingecko)</dt>
            <dd>{a.dexPriceUsd !== null ? price(a.dexPriceUsd) : "none"}</dd>
          </div>
          {a.priceGap !== null && (
            <div>
              <dt>Gap between the two</dt>
              <dd className={levelClass(rule("PAY-5")?.level)}>{pct(a.priceGap, 1)}</dd>
            </div>
          )}
          {a.pegDeviation !== null && (
            <div>
              <dt>Off its 1 USD peg</dt>
              <dd className={levelClass(rule("PAY-3")?.level)}>{pct(a.pegDeviation, 2)}</dd>
            </div>
          )}
          <ExitRow r={r} reason={rule("PAY-6")} />
          {a.honeypot !== null && (
            <div>
              <dt>Coingecko honeypot flag</dt>
              <dd className={a.honeypot ? "neg" : ""}>{a.honeypot ? "flagged" : "not flagged"}</dd>
            </div>
          )}
        </dl>
        <Attribution />
      </section>

      {/* 3. The volume */}
      <section className="card pay-block" aria-labelledby="pay-volume-h">
        <p className="eyebrow">Is the volume real?</p>
        <h2 id="pay-volume-h">The volume</h2>
        <VolumeBody r={r} />
        <Attribution />
      </section>

      {/* 4. The other side */}
      <section className="card pay-block" aria-labelledby="pay-side-h">
        <p className="eyebrow">{payer ? "Who receives the money?" : "Who is on the other side?"}</p>
        <h2 id="pay-side-h">The other side</h2>
        <OtherSide r={r} />
      </section>

      {/* 5. Every rule, with its receipts */}
      <section className="card pay-block" aria-labelledby="pay-reasons-h">
        <p className="eyebrow">Why</p>
        <h2 id="pay-reasons-h">Every reason</h2>
        <p className="small muted pay-sub">
          Each line is one of Undertow&apos;s written rules, PAY-1 to PAY-12. The ids after it are its receipts: the Coingecko (c), Jupiter (j) and Solana (r) calls it rests on.
        </p>
        <ul className="pay-reasons">
          {r.reasons.map((x, i) => (
            <li key={i} className={`pay-reason greason--${x.level}`}>
              <LevelIcon level={x.level} />
              <div className="pay-reason-body">
                <p>
                  <span className="tag">{x.rule}</span> <span className="sr-only">{LEVEL_NAME[x.level]}: </span>
                  {x.text}
                </p>
                {x.callIds.length > 0 && (
                  <p className="pay-receipts">
                    <span>Receipts</span>
                    {x.callIds.map((id) => (
                      <CallRef key={id} id={id} call={calls.get(id)} onShow={focusCall} />
                    ))}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
        <OwnNote>The PAY rules and the decision are Undertow&apos;s own, not Coingecko fields.</OwnNote>
      </section>

      {r.calls.length > 0 && (
        <details className="calls card" open={callsOpen} onToggle={(e) => setCallsOpen(e.currentTarget.open)}>
          <summary>
            <span className="calls-title">Every call behind this check</span>
            <span className="calls-sum">{count(r.calls.length)} calls</span>
            <IconChevron size={15} className="chev" />
          </summary>
          <CallTable calls={r.calls} />
        </details>
      )}

      <div className="pay-foot">
        <p className="small muted">
          {r.dataMode === "live"
            ? `Live data: checked at ${utcTime(r.checkedAt)}.`
            : `Recorded data from ${r.recordedAt ? utcDateTime(r.recordedAt) : "an earlier run"}. No Coingecko key is set on this server, so Jupiter and Solana were not called.`}{" "}
          {r.note}
        </p>
        <Attribution />
      </div>
    </div>
  );
}

/** A Solscan link; devnet addresses need Solscan's devnet cluster, or the page shows nothing. */
function SolAddr({ a, n = 4, kind = "account", devnet }: { a: string; n?: number; kind?: "account" | "token"; devnet: boolean }) {
  if (!devnet) return <Addr a={a} n={n} kind={kind} />;
  const href = `${kind === "token" ? solscanToken(a) : solscanAccount(a)}?cluster=devnet`;
  return (
    <a className="addr" href={href} target="_blank" rel="noreferrer" title={`${a} (devnet)`}>
      {short(a, n)}
    </a>
  );
}

function CallRef({ id, call, onShow }: { id: string; call: CallRecord | undefined; onShow: (id: string) => void }) {
  if (!call) return <span className="callref callref--na">{id}</span>;
  return (
    <button type="button" className="callref" onClick={() => onShow(id)} title={`${SERVICE_NAME[call.service]}: ${call.path}`} aria-label={`Call ${id}: show it in the call log`}>
      {id}
    </button>
  );
}

/** Is the token the one it claims to be: the issuer's mint, a look-alike, or not a known payment token. */
function RealMark({ r }: { r: PayResponse }) {
  const a = r.asset;
  if (a.lookalikeOf) return <CheckMark value={false} name={`Not the real ${a.lookalikeOf}: it only uses the name`} />;
  if (a.known && r.network === "devnet") return <CheckMark value={true} name={`Devnet ${a.known.symbol}, valued as ${a.known.symbol}`} />;
  if (a.known) return <CheckMark value={true} name={`The real ${a.known.symbol}`} />;
  return <span className="muted">Not a known payment token, and it does not use one&apos;s name. It is judged by its price, what it sells for and who trades it.</span>;
}

function ExitRow({ r, reason }: { r: PayResponse; reason: PayReason | undefined }) {
  const m = r.amount;
  if (m.exitUsd === null && !reason) return null;
  let text: string;
  if (m.exitUsd === null) text = "not checked";
  else if (m.exitUsd === 0) text = "$0: no route to USDC";
  else text = `${usd(m.exitUsd)}${m.haircut !== null && m.haircut > 0.01 ? `, ${pct(m.haircut, 1)} less` : ""}`;
  return (
    <div>
      <dt>Sells for (Jupiter quote, in USDC)</dt>
      <dd className={levelClass(reason?.level)}>{text}</dd>
    </div>
  );
}

function VolumeBody({ r }: { r: PayResponse }) {
  const v = r.volume;
  const a = r.asset;
  const marketRows = (
    <>
      <div>
        <dt>24 h volume (Coingecko)</dt>
        <dd>{usd(a.volume24hUsd)}</dd>
      </div>
      <div>
        <dt>Liquidity (Coingecko)</dt>
        <dd>{usd(a.liquidityUsd)}</dd>
      </div>
    </>
  );
  if (!v) {
    const failed = r.reasons.find((x) => x.rule === "PAY-9");
    const why = a.known
      ? r.network === "devnet"
        ? "A devnet token has no market of its own, so there is no trading to check."
        : `${a.known.symbol} is a known payment token, so who trades it is not checked here. Its mint, price and peg are checked instead.`
      : failed
        ? failed.text
        : "Coingecko has no data for this token, so who trades it could not be checked.";
    return (
      <>
        <p className="pay-answer muted">{why}</p>
        {(a.volume24hUsd !== null || a.liquidityUsd !== null) && <dl className="kv">{marketRows}</dl>}
      </>
    );
  }
  return (
    <>
      <div className="pay-answer pay-verdict">
        <VerdictChip level={v.verdict} label={v.verdictLabel} />
        <span>{v.trades ? `${pct(v.realShare)} of ${count(v.trades)} trades in the last 24 hours are real` : "No trades in the last 24 hours"}</span>
      </div>
      <dl className="kv">{marketRows}</dl>
      {v.topFindings.length > 0 && (
        <ul className="checked-findings">
          {v.topFindings.map((t) => (
            <li key={t}>
              <IconWarn size={14} />
              {t}
            </li>
          ))}
        </ul>
      )}
      <p className="pay-link">
        <Link className="btn btn--sm" href={v.reportUrl}>
          Full report on who trades {r.asset.symbol ?? "it"} <IconArrow />
        </Link>
      </p>
      <OwnNote>The verdict and the real share are Undertow&apos;s own rules, not Coingecko fields.</OwnNote>
    </>
  );
}

function tapeLabel(l: string) {
  const known = LABELS[l as WalletLabel];
  if (known) return { name: known.name, tone: known.tone, hint: known.hint };
  const name = l.replace(/-/g, " ");
  return { name: name.charAt(0).toUpperCase() + name.slice(1), tone: l === "bot" || l === "round-trip" ? "bots" : "muted", hint: "" };
}

function OtherSide({ r }: { r: PayResponse }) {
  const rec = r.recipient;
  const payer = r.role === "payer";
  if (!rec)
    return (
      <p className="pay-answer muted">
        {payer
          ? "No recipient address was given, so the other side was not checked. A real 402 names one in payTo."
          : "You are the one being paid, so there is no recipient to check. The money and the volume above are what you would receive."}
      </p>
    );
  const age = r.reasons.find((x) => x.rule === "PAY-10");
  const tape = r.reasons.find((x) => x.rule === "PAY-11");
  // Rows with no data are left out; the note under them says what was not read and why.
  const traced = rec.signaturesSeen !== null || rec.firstSeenAt !== null;
  const rows = traced || rec.holdingsUsd !== null || rec.realizedPnlUsd !== null || rec.unrealizedPnlUsd !== null || Boolean(tape);
  return (
    <>
      <p className="pay-answer">
        <SolAddr a={rec.address} n={6} devnet={r.network === "devnet"} />
        {!rec.checked ? <span className="muted"> Not checked.</span> : null}
      </p>
      {rec.checked && rows && (
        <dl className="kv">
          {traced && (
            <>
              <div>
                <dt>First seen on Solana</dt>
                <dd className={levelClass(age?.level)}>{rec.firstSeenAt ? ago(rec.firstSeenAt) : rec.signaturesSeen === 0 ? "never: no transactions" : "n/a"}</dd>
              </div>
              <div>
                <dt>Transactions</dt>
                <dd>{rec.moreThanLimit ? "more than 1,000" : count(rec.signaturesSeen)}</dd>
              </div>
              <div>
                <dt>First funded by</dt>
                <dd>{rec.funder ? <Addr a={rec.funder} /> : "n/a"}</dd>
              </div>
            </>
          )}
          {rec.holdingsUsd !== null && (
            <div>
              <dt>Holdings (Coingecko)</dt>
              <dd>{usd(rec.holdingsUsd)}</dd>
            </div>
          )}
          {rec.topHoldings.length > 0 && (
            <div>
              <dt>Largest holdings</dt>
              <dd className="pay-holdings">{rec.topHoldings.map((h) => `${h.symbol} ${usd(h.valueUsd)}`).join(" · ")}</dd>
            </div>
          )}
          {rec.realizedPnlUsd !== null && (
            <div>
              <dt>Realised profit and loss (Coingecko)</dt>
              <dd className={rec.realizedPnlUsd < 0 ? "neg" : ""}>{signedUsd(rec.realizedPnlUsd)}</dd>
            </div>
          )}
          {rec.unrealizedPnlUsd !== null && (
            <div>
              <dt>Unrealised profit and loss (Coingecko)</dt>
              <dd className={rec.unrealizedPnlUsd < 0 ? "neg" : ""}>{signedUsd(rec.unrealizedPnlUsd)}</dd>
            </div>
          )}
          {tape && (
            <div>
              <dt>In this token&apos;s trading</dt>
              <dd className={levelClass(tape.level)}>
                {rec.inTape.length ? (
                  <span className="pay-labels">
                    {rec.inTape.map((l) => {
                      const t = tapeLabel(l);
                      return (
                        <span key={l} className={`wlabel tone--${t.tone}`} title={t.hint || undefined}>
                          {t.name}
                        </span>
                      );
                    })}
                  </span>
                ) : (
                  "not named"
                )}
              </dd>
            </div>
          )}
        </dl>
      )}
      {rec.recentTx.length > 0 && (
        <div className="pay-tx">
          <p className="side-sub">Recent transactions</p>
          <ul>
            {rec.recentTx.map((t) => (
              <li key={t.signature}>
                <TxLink sig={t.signature} label={short(t.signature, 6)} />
                <span className="muted">{t.at ? ago(t.at) : "time n/a"}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {rec.note && <p className="small muted pay-note">{rec.note}</p>}
      {rec.checked && <Attribution />}
    </>
  );
}
