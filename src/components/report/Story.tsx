"use client";

// The top of the story: the verdict, who really trades the token, and the brief.

import Link from "next/link";
import { Fragment, useMemo } from "react";
import { count, slotParts } from "@/engine/format";
import type { Fact, Report } from "@/engine/types";
import { hhmm, ORIGIN_SHORT, VERDICT_LINE } from "@/lib/ui";
import { Attribution, OwnNote, SevIcon, SplitBar } from "@/components/ui/bits";
import { IconInfo } from "@/components/ui/icons";
import { FactValue, PlainSlots, SlotText, useFacts } from "./Fact";

export function VerdictCard({ report }: { report: Report }) {
  const v = report.verdict;
  const byId = new Map(report.findings.map((f) => [f.id, f]));
  const reasons = v.reasons.map((id) => byId.get(id)).filter((f): f is NonNullable<typeof f> => Boolean(f));
  return (
    <section className={`card verdict verdict--${v.level} reveal`} aria-labelledby="verdict-h">
      <p className="eyebrow" id="verdict-h">
        Verdict
      </p>
      <p className="verdict-label">
        <span className="verdict-ring" aria-hidden="true" />
        {v.label}
      </p>
      <p className="verdict-line">{VERDICT_LINE[v.level]}</p>
      {reasons.length > 0 ? (
        <>
          <p className="verdict-why">{v.level === "clear" ? "Still worth knowing" : "Why"}</p>
          <ul className="reasons">
            {reasons.map((f) => (
              <li key={f.id}>
                <SevIcon severity={f.severity} />
                <a href={`#f-${f.id}`}>
                  <PlainSlots text={f.title} />
                </a>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="verdict-none">No warning findings. The findings below show what was checked.</p>
      )}
      <div className="verdict-foot">
        <OwnNote>Undertow&apos;s own rules, not a Coingecko field</OwnNote>
        <Link href="/methods#verdict" className="small">
          How the verdict works
        </Link>
      </div>
    </section>
  );
}

const SPLIT = [
  { key: "real", name: "Real", share: "real_share", usd: "real_usd", wallets: "real_wallets" },
  { key: "bots", name: "Bots", share: "bot_share", usd: "bot_usd", wallets: "bot_wallets" },
  { key: "churn", name: "Round trips", share: "churn_share", usd: "churn_usd", wallets: "churn_wallets" },
] as const;

export function RealVolume({ report }: { report: Report }) {
  const t = report.tape;
  const { facts } = useFacts();
  if (!t.trades)
    return (
      <section className="card realvol reveal" aria-labelledby="rv-h">
        <p className="eyebrow" id="rv-h">
          Real volume
        </p>
        <p className="rv-empty">No trades in the last 24 hours</p>
        <p className="muted">Coingecko returned no trades for this token, so there is no tape to split.</p>
        <Attribution />
      </section>
    );
  const sampled = t.coverage === "sampled" && Array.isArray(t.samples) && t.samples.length > 1;
  return (
    <section className="card realvol reveal" aria-labelledby="rv-h">
      <p className="eyebrow" id="rv-h">
        Real volume
      </p>
      <div className="rv-big">
        <span className="rv-num">
          <FactValue id="real_share" variant="plain" />
        </span>
        <span className="rv-cap">of the volume came from real traders</span>
      </div>
      <SplitBar real={t.realShare} bots={t.botShare} churn={t.churnShare} size="lg" />
      <ul className="legend">
        {SPLIT.map((r) => (
          <li key={r.key}>
            <i className={`sw sw--${r.key}`} aria-hidden="true" />
            <span className="legend-name">{r.name}</span>
            <span className="legend-pct">
              <FactValue id={r.share} />
            </span>
            <span className="legend-rest">
              <FactValue id={r.usd} /> · <FactValue id={r.wallets} /> wallets
            </span>
          </li>
        ))}
      </ul>
      <p className="rv-window">
        <FactValue id="trades" /> trades across <FactValue id="window" />
        {facts.covered ? (
          <>
            {" "}
            (<FactValue id="covered" /> in all)
          </>
        ) : null}{" "}
        · <FactValue id="wallets" /> wallets · <FactValue id="volume" />
      </p>
      {sampled ? (
        <ul className="samples" aria-label="Samples read">
          {t.samples.map((s) => (
            <li key={`${s.label}-${s.from}`}>
              <span className="sample-label">{s.label}</span>
              <span className="mono">
                {hhmm(s.from)} to {hhmm(s.to)} UTC
              </span>
              <span className="mono muted">{count(s.trades)} trades</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rv-range mono">
          {hhmm(t.from)} to {hhmm(t.to)} UTC
        </p>
      )}
      <p className="rv-net">
        Net buying by real traders: <FactValue id="real_net" />
      </p>
      <OwnNote>The split is Undertow&apos;s own rules, not a Coingecko field</OwnNote>
      <Attribution />
    </section>
  );
}

export function BriefCard({ report }: { report: Report }) {
  const b = report.brief;
  const { facts } = useFacts();
  const origins = useMemo(() => {
    const set = new Set<Fact["origin"]>();
    for (const s of b.sentences)
      for (const p of slotParts(s)) {
        const f = "fact" in p ? facts[p.fact] : undefined;
        if (f) set.add(f.origin);
      }
    return [...set];
  }, [b.sentences, facts]);
  if (!b.sentences.length) return null;
  const model = b.writer !== "template";
  return (
    <section className="card brief reveal" aria-labelledby="brief-h">
      <div className="brief-top">
        <p className="eyebrow" id="brief-h">
          Brief
        </p>
        <p className="brief-writer">
          {model ? (
            <>
              Written by <code>{b.writer}</code>, numbers filled in by code
            </>
          ) : (
            "Fixed template"
          )}
        </p>
      </div>
      <p className="brief-text">
        {b.sentences.map((s, i) => (
          <Fragment key={i}>
            {i > 0 ? " " : null}
            <SlotText text={s} variant="chip" />
          </Fragment>
        ))}
      </p>
      {b.note && (
        <p className="brief-note">
          <IconInfo size={14} />
          <span>{b.note}</span>
        </p>
      )}
      <div className="brief-foot">
        <p>
          The {model ? "model" : "template"} never types a number. It writes slots like <code>{"{real_share}"}</code> and code fills each one from a checked fact. Hover or tap a
          number to see its source.
        </p>
        {origins.length > 0 && (
          <ul className="origin-legend" aria-label="Where the numbers come from">
            {origins.map((o) => (
              <li key={o} className={`origin--${o}`}>
                <i className="odot" aria-hidden="true" />
                {ORIGIN_SHORT[o]}
              </li>
            ))}
          </ul>
        )}
      </div>
      <Attribution />
    </section>
  );
}
