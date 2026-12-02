"use client";

import { useState } from "react";
import { usd, utcTime } from "@/engine/format";
import type { Evidence, Finding, Report } from "@/engine/types";
import { Addr, Attribution, OwnNote, SectionHead, SevBadge, Side, TxLink } from "@/components/ui/bits";
import { CallRef, SlotText } from "./Fact";

const FIRST = 4;

export function Findings({ report }: { report: Report }) {
  const n = report.findings.length;
  return (
    <section className="block reveal" aria-labelledby="findings-h">
      <SectionHead id="findings-h" eyebrow="Findings" title={n === 1 ? "1 finding" : `${n} findings`}>
        Each finding states the rule that triggered it and shows its evidence: trades with Solana signatures, wallets and holders.
      </SectionHead>
      {n === 0 ? (
        <div className="card empty">No rule triggered for this token.</div>
      ) : (
        <div className="findings">
          {report.findings.map((f) => (
            <FindingCard key={f.id} f={f} />
          ))}
        </div>
      )}
      <div className="block-foot">
        <OwnNote>Findings and their severities are Undertow&apos;s own rules, not Coingecko fields.</OwnNote>
        <Attribution />
      </div>
    </section>
  );
}

function FindingCard({ f }: { f: Finding }) {
  const [all, setAll] = useState(false);
  const shown = all ? f.evidence : f.evidence.slice(0, FIRST);
  const listId = `ev-${f.id}`;
  return (
    <article id={`f-${f.id}`} className={`finding sev--${f.severity}`}>
      <div className="finding-top">
        <SevBadge severity={f.severity} />
        <h3>
          <SlotText text={f.title} />
        </h3>
      </div>
      <p className="finding-detail">
        <SlotText text={f.detail} />
      </p>
      {f.evidence.length > 0 && (
        <div className="evidence">
          <p className="evidence-h">Evidence</p>
          <ul className="ev-list" id={listId}>
            {shown.map((e, i) => (
              <EvidenceRow key={i} e={e} />
            ))}
          </ul>
          {f.evidence.length > FIRST && (
            <button type="button" className="linkbtn" aria-expanded={all} aria-controls={listId} onClick={() => setAll((x) => !x)}>
              {all ? "Show fewer" : `Show all ${f.evidence.length}`}
            </button>
          )}
        </div>
      )}
      <p className="rule">
        <b>Rule</b>
        {f.rule}
      </p>
    </article>
  );
}

function EvidenceRow({ e }: { e: Evidence }) {
  switch (e.kind) {
    case "trade": {
      const t = e.trade;
      return (
        <li className="ev">
          <Side side={t.side} />
          <span className="ev-usd">{usd(t.usd)}</span>
          <Addr a={t.wallet} />
          <span className="ev-time">{utcTime(t.at)}</span>
          <TxLink sig={t.tx} />
          {e.note && <span className="ev-note">{e.note}</span>}
        </li>
      );
    }
    case "wallet":
      return (
        <li className="ev">
          <span className="ev-kind">Wallet</span>
          <Addr a={e.address} />
          <span className="ev-note">{e.note}</span>
        </li>
      );
    case "holder":
      return (
        <li className="ev">
          <span className="ev-kind">Holder #{e.holder.rank}</span>
          <Addr a={e.holder.address} />
          <span className="ev-note">{e.note}</span>
        </li>
      );
    case "liquidity":
      return (
        <li className="ev">
          <Side side={e.event.kind} />
          <span className="ev-usd">{usd(e.event.usd)}</span>
          <Addr a={e.event.wallet} />
          <span className="ev-time">{utcTime(e.event.at)}</span>
          <TxLink sig={e.event.tx} />
        </li>
      );
    case "call":
      return (
        <li className="ev">
          <span className="ev-kind">Call</span>
          <CallRef id={e.callId} />
          <span className="ev-note">{e.note}</span>
        </li>
      );
  }
}
