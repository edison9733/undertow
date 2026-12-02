"use client";

// The evidence half of the report: wallets, holders, receipts on Solana, the call log and notes.

import { useState } from "react";
import { count, pct100, short, usd } from "@/engine/format";
import type { CallRecord, ReceiptCheck, Report, WalletProfile } from "@/engine/types";
import { amount, plural, SERVICE_NAME, signedUsd, utcClock } from "@/lib/ui";
import { Addr, Attribution, CheckMark, LabelChip, OwnNote, SectionHead, Side, TxLink } from "@/components/ui/bits";
import { IconCheck, IconChevron, IconCross, IconInfo, IconWarn } from "@/components/ui/icons";
import { CallRef, FactValue, SlotText, useFacts } from "./Fact";

const tone = (n: number | null | undefined) => (n === null || n === undefined || n === 0 ? "" : n > 0 ? "pos" : "neg");

/* ---------------------------------------------------------------- wallets */

export function Wallets({ report }: { report: Report }) {
  if (!report.wallets.length) return null;
  return (
    <section className="block reveal" aria-labelledby="wallets-h">
      <SectionHead id="wallets-h" eyebrow="Wallets" title="The biggest and most one-sided wallets">
        The largest wallets in the tape plus the biggest net buyers and sellers, each looked up in Coingecko wallet PnL.
      </SectionHead>
      <div className="table-wrap">
        <table className="tbl tbl--wallets">
          <thead>
            <tr className="tbl-groups">
              <th scope="col" rowSpan={2}>
                Wallet
              </th>
              <th scope="colgroup" colSpan={3} className="grp">
                In the tape <span>from Coingecko trades</span>
              </th>
              <th scope="colgroup" colSpan={2} className="grp">
                All time <span>Coingecko wallet PnL</span>
              </th>
              <th scope="col" rowSpan={2}>
                <span className="sr-only">Trades in the tape</span>
              </th>
            </tr>
            <tr>
              <th scope="col" className="num">
                Trades
              </th>
              <th scope="col" className="num">
                Traded
              </th>
              <th scope="col" className="num">
                Net
              </th>
              <th scope="col" className="num">
                Realised PnL
              </th>
              <th scope="col" className="num">
                Tokens traded
              </th>
            </tr>
          </thead>
          {report.wallets.map((w, i) => (
            <WalletRows key={w.address} w={w} i={i} />
          ))}
        </table>
      </div>
      <div className="block-foot">
        <OwnNote>Labels are Undertow&apos;s own rules, not Coingecko fields.</OwnNote>
        <Attribution />
      </div>
    </section>
  );
}

function WalletRows({ w, i }: { w: WalletProfile; i: number }) {
  const [open, setOpen] = useState(false);
  const id = `wt-${i}`;
  const h = w.history;
  const refs = w.tape.tradeRefs ?? [];
  return (
    <tbody className={open ? "is-open" : undefined}>
      <tr>
        <td className="w-cell">
          <div className="w-top">
            <Addr a={w.address} n={5} />
            {w.labels.map((l) => (
              <LabelChip key={l} label={l} />
            ))}
          </div>
          {w.summary && (
            <p className="w-sum">
              <SlotText text={w.summary} />
            </p>
          )}
          {w.trace?.funder && (
            <p className="w-trace">
              First funded by <Addr a={w.trace.funder} />
            </p>
          )}
        </td>
        <td className="num" data-label="Trades">
          {count(w.tape.trades)}
        </td>
        <td className="num" data-label="Traded">
          {usd(w.tape.grossUsd)}
        </td>
        <td className={`num ${tone(w.tape.netUsd)}`} data-label="Net">
          {signedUsd(w.tape.netUsd)}
        </td>
        <td className={`num ${tone(h?.realizedPnlUsd)}`} title={h?.error} data-label="All-time PnL">
          {h && h.realizedPnlUsd !== null ? signedUsd(h.realizedPnlUsd) : "n/a"}
        </td>
        <td className="num" data-label="Tokens ever">
          {h ? count(h.tokensTraded) : "n/a"}
        </td>
        <td className="w-x">
          {refs.length > 0 && (
            <button type="button" className="btn btn--sm btn--ghost" aria-expanded={open} aria-controls={id} onClick={() => setOpen((x) => !x)}>
              Trades
              <IconChevron size={13} className="chev" />
            </button>
          )}
        </td>
      </tr>
      <tr className="w-trades" id={id} hidden={!open}>
        <td colSpan={7}>
          {open && (
            <div className="inner-wrap">
              <table className="tbl tbl--inner">
                <thead>
                  <tr>
                    <th scope="col">Side</th>
                    <th scope="col" className="num">
                      USD
                    </th>
                    <th scope="col" className="num">
                      Tokens
                    </th>
                    <th scope="col">Time</th>
                    <th scope="col">DEX</th>
                    <th scope="col">Receipt</th>
                  </tr>
                </thead>
                <tbody>
                  {refs.map((t, j) => (
                    <tr key={`${t.tx}-${j}`}>
                      <td>
                        <Side side={t.side} />
                      </td>
                      <td className="num">{usd(t.usd)}</td>
                      <td className="num">{amount(t.tokenAmount)}</td>
                      <td className="mono">{utcClock(t.ts)}</td>
                      <td>{t.dex ?? "n/a"}</td>
                      <td>
                        <TxLink sig={t.tx} label={short(t.tx, 4)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {w.tape.trades > refs.length && (
                <p className="small muted inner-note">
                  The newest {refs.length} of {plural(w.tape.trades, "trade")} by this wallet.
                </p>
              )}
            </div>
          )}
        </td>
      </tr>
    </tbody>
  );
}

/* ---------------------------------------------------------------- holders */

export function Holders({ report }: { report: Report }) {
  const h = report.holders;
  const { facts } = useFacts();
  const never = new Set(h.gotWithoutBuying.map((x) => x.address));
  const rows = h.rows.slice(0, 10);
  const max = Math.max(0.0001, ...rows.map((r) => r.pct));
  const stats: Array<[string, string]> = [
    ["Top 10 share", "top10"],
    ["Holders", "holders_count"],
    ["Change, 7 days", "holders_7d"],
    ["Developer holding", "dev_pct"],
  ];
  if (facts.gwb_pct) stats.push(["Never bought, together", "gwb_pct"]);
  return (
    <section className="block reveal" aria-labelledby="holders-h">
      <SectionHead id="holders-h" eyebrow="Holders" title="Who holds it">
        The top holders from Coingecko. Wallets that hold supply but never bought it on a DEX are marked.
      </SectionHead>
      <dl className="stats stats--holders">
        {stats.map(([label, id]) => (
          <div className="stat" key={id}>
            <dt>{label}</dt>
            <dd>
              <FactValue id={id} variant="plain" />
            </dd>
          </div>
        ))}
      </dl>
      {h.available && rows.length > 0 ? (
        <div className="table-wrap">
          <table className="tbl tbl--holders">
            <thead>
              <tr>
                <th scope="col" className="num">
                  Rank
                </th>
                <th scope="col">Address</th>
                <th scope="col">Share of supply</th>
                <th scope="col" className="num">
                  Buys
                </th>
                <th scope="col" className="num">
                  Sells
                </th>
                <th scope="col" className="num">
                  Value
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const flagged = never.has(r.address);
                return (
                  <tr key={r.address} className={flagged ? "row-flag" : undefined}>
                    <td className="num">{r.rank}</td>
                    <td>
                      <span className="h-addr">
                        <Addr a={r.address} n={5} />
                        {r.label && <span className="tag">{r.label}</span>}
                        {flagged && <LabelChip label="got-without-buying" />}
                      </span>
                    </td>
                    <td>
                      <span className="share">
                        <span className="share-bar" aria-hidden="true">
                          <i style={{ width: `${Math.max(2, (r.pct / max) * 100)}%` }} />
                        </span>
                        <span className="num">{pct100(r.pct, 2)}</span>
                      </span>
                    </td>
                    <td className="num">{count(r.buyCount)}</td>
                    <td className="num">{count(r.sellCount)}</td>
                    <td className="num">{usd(r.valueUsd)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="card empty">
          {h.available ? "Coingecko returned no top holders for this token." : `Top holders were unavailable${h.error ? `: ${h.error}` : "."}`}
        </div>
      )}
      <div className="block-foot">
        {never.size > 0 && <OwnNote>&ldquo;Never bought&rdquo; is Undertow&apos;s own rule, not a Coingecko field.</OwnNote>}
        <Attribution />
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- receipts */

const CHECKS: Array<[keyof ReceiptCheck["checks"], string]> = [
  ["found", "Found"],
  ["succeeded", "Succeeded"],
  ["signer", "Signer"],
  ["time", "Time"],
  ["amount", "Amount"],
];

export function Receipts({ report }: { report: Report }) {
  const list = report.receipts;
  const { facts } = useFacts();
  const unavailable = list.filter((r) => r.status === "unavailable").length;
  const replayNote = report.notes.find((n) => /receipt/i.test(n));
  return (
    <section className="block reveal" aria-labelledby="receipts-h">
      <SectionHead
        id="receipts-h"
        eyebrow="Receipts on Solana"
        title={
          list.length === 0 ? (
            "No receipts checked"
          ) : facts.receipts_total ? (
            <>
              <FactValue id="receipts_ok" variant="plain" /> of <FactValue id="receipts_total" variant="plain" /> receipts match
            </>
          ) : (
            "Receipts could not be read"
          )
        }
      >
        Undertow re-read these trades from Solana mainnet and compared them with Coingecko&apos;s rows.
        {unavailable > 0 ? ` ${plural(unavailable, "transaction")} could not be read from the RPC node.` : ""}
      </SectionHead>
      {list.length > 0 ? (
        <div className="card receipts">
          {list.map((r) => (
            <ReceiptRow key={`${r.tx}-${r.wallet}`} r={r} />
          ))}
        </div>
      ) : (
        <div className="card empty">{replayNote ?? "This run did not check receipts on Solana."}</div>
      )}
      {list.length > 0 && <Attribution />}
    </section>
  );
}

function ReceiptRow({ r }: { r: ReceiptCheck }) {
  const label = r.status === "match" ? "Match" : r.status === "mismatch" ? "Mismatch" : "Unavailable";
  return (
    <div className={`receipt receipt--${r.status}`}>
      <div className="rc-status">
        {r.status === "match" ? <IconCheck size={15} /> : r.status === "mismatch" ? <IconCross size={15} /> : <IconWarn size={15} />}
        <span>{label}</span>
      </div>
      <div className="rc-body">
        <div className="rc-line">
          <Side side={r.side} />
          <TxLink sig={r.tx} label={short(r.tx, 6)} />
          <span className="muted">signed by</span>
          <Addr a={r.wallet} />
          {r.callId && <CallRef id={r.callId} />}
        </div>
        <div className="checks">
          {CHECKS.map(([k, name]) => (
            <CheckMark key={k} value={r.checks[k]} name={name} />
          ))}
        </div>
        <dl className="rc-amounts">
          <div>
            <dt>Coingecko row</dt>
            <dd>{amount(r.expectedTokenDelta, { signed: true })} tokens</dd>
          </div>
          <div>
            <dt>Solana balance change</dt>
            <dd>{r.chainTokenDelta === null ? "n/a" : `${amount(r.chainTokenDelta, { signed: true })} tokens`}</dd>
          </div>
          <div>
            <dt>Block time</dt>
            <dd>{utcClock(r.chainBlockTime)}</dd>
          </div>
        </dl>
        {r.note && <p className="rc-note">{r.note}</p>}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- calls */

export function CallLog({ report, open, setOpen }: { report: Report; open: boolean; setOpen: (v: boolean) => void }) {
  const calls = report.calls;
  const by = (s: CallRecord["service"]) => calls.filter((c) => c.service === s).length;
  const cached = calls.filter((c) => c.source === "cache").length;
  const parts = [`${by("coingecko")} Coingecko`, `${by("solana-rpc")} Solana RPC`];
  if (by("jupiter")) parts.push(`${by("jupiter")} Jupiter`);
  return (
    <section className="block reveal" aria-label="Every call this run made">
      <details className="calls card" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>
          <span className="calls-title">Every call this run made</span>
          <span className="calls-sum">
            {parts.join(" · ")}
            {cached ? ` · ${cached} from cache` : ""}
          </span>
          <IconChevron size={15} className="chev" />
        </summary>
        <CallTable calls={calls} />
        <p className="small muted calls-note">Paths never contain keys: the Coingecko key stays on the server.</p>
      </details>
    </section>
  );
}

export function CallTable({ calls }: { calls: CallRecord[] }) {
  return (
    <div className="table-wrap table-wrap--flush">
      <table className="tbl tbl--calls">
        <thead>
          <tr>
            <th scope="col">Call</th>
            <th scope="col">Service</th>
            <th scope="col">Path</th>
            <th scope="col" className="num">
              Status
            </th>
            <th scope="col" className="num">
              Time
            </th>
            <th scope="col">Source</th>
          </tr>
        </thead>
        <tbody>
          {calls.map((c) => (
            <tr key={c.id} id={`call-${c.id}`}>
              <td className="mono">{c.id}</td>
              <td>{SERVICE_NAME[c.service]}</td>
              <td className="path">{c.path}</td>
              <td className={`num ${c.status === 200 ? "ok" : c.status === 0 ? "" : "bad"}`}>{c.status || "n/a"}</td>
              <td className="num">{c.ms} ms</td>
              <td>{c.source}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------------------------------------------------------------- notes */

export function Notes({ report }: { report: Report }) {
  if (!report.notes.length) return null;
  return (
    <section className="block reveal" aria-labelledby="notes-h">
      <SectionHead id="notes-h" eyebrow="Notes" title="What was skipped or unavailable" />
      <ul className="notes">
        {report.notes.map((n) => (
          <li key={n}>
            <IconInfo size={14} />
            <span>{n}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
