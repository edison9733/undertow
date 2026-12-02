"use client";

// The token report page: calls /api/check, shows the agent's steps as they stream in, then the
// report as one story: who the token is, the verdict, real volume, the brief, then the evidence.

import Link from "next/link";
import { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import { short } from "@/engine/format";
import type { Candidate } from "@/engine/resolve";
import type { Report, RunEvent, StepStatus } from "@/engine/types";
import { readNdjson } from "@/lib/ndjson";
import { isAddressLike, plural } from "@/lib/ui";
import { ReplayBanner } from "@/components/ui/bits";
import { CodeLine, CopyButton } from "@/components/ui/CopyButton";
import { IconArrow, IconCheck, IconChevron, IconWarn, Spinner } from "@/components/ui/icons";
import { SearchBox } from "@/components/home/SearchBox";
import { FactProvider, type FactCtxValue } from "./Fact";
import { Findings } from "./Findings";
import { TokenHeader } from "./Header";
import { BriefCard, RealVolume, VerdictCard } from "./Story";
import { CallLog, Holders, Notes, Receipts, Wallets } from "./Tables";
import { Elapsed, Timeline, type StepRow } from "./Timeline";

type StreamEvent = RunEvent | { type: "error"; message: string; candidates?: Candidate[] };

interface Failure {
  kind: "ratelimit" | "error" | "network" | "cut";
  message: string;
  candidates: Candidate[];
  retryAfter: number | null;
}

interface State {
  phase: "running" | "done" | "failed";
  steps: StepRow[];
  startedAt: number;
  endedAt: number | null;
  report: Report | null;
  failure: Failure | null;
}

type Action =
  | { type: "start"; at: number }
  | { type: "step"; step: string; label: string; status: StepStatus; detail?: string; at: number }
  | { type: "report"; report: Report; at: number }
  | { type: "fail"; failure: Failure; at: number };

const INITIAL: State = { phase: "running", steps: [], startedAt: 0, endedAt: null, report: null, failure: null };

function reducer(s: State, a: Action): State {
  switch (a.type) {
    case "start":
      return { ...INITIAL, startedAt: a.at };
    case "step": {
      const i = s.steps.findIndex((x) => x.step === a.step);
      const prev = s.steps[i]; // undefined when the step is new (i is -1)
      const t1 = a.status === "start" ? null : a.at;
      if (!prev) return { ...s, steps: [...s.steps, { step: a.step, label: a.label, status: a.status, detail: a.detail, t0: a.at, t1 }] };
      const steps = s.steps.slice();
      steps[i] = { ...prev, label: a.label, status: a.status, detail: a.detail ?? prev.detail, t1 };
      return { ...s, steps };
    }
    case "report":
      return { ...s, phase: "done", report: a.report, endedAt: a.at };
    case "fail":
      return { ...s, phase: "failed", failure: a.failure, endedAt: a.at };
  }
}

export function TokenReport({ query }: { query: string }) {
  const [nonce, setNonce] = useState(0);
  const [s, dispatch] = useReducer(reducer, INITIAL);
  const [callsOpen, setCallsOpen] = useState(false);

  useEffect(() => {
    const ctl = new AbortController();
    let live = true;
    const now = () => performance.now();
    const fail = (kind: Failure["kind"], message: string, extra: { candidates?: Candidate[]; retryAfter?: number | null } = {}) =>
      dispatch({ type: "fail", at: now(), failure: { kind, message, candidates: extra.candidates ?? [], retryAfter: extra.retryAfter ?? null } });

    async function run() {
      try {
        const res = await fetch(`/api/check?q=${encodeURIComponent(query)}&depth=full`, { signal: ctl.signal, cache: "no-store" });
        if (!res.ok || !res.body) {
          const body = (await res.json().catch(() => null)) as { error?: string } | null;
          const ra = Number(res.headers.get("retry-after"));
          if (!live) return;
          fail(res.status === 429 ? "ratelimit" : "error", body?.error ?? `The check failed (HTTP ${res.status}).`, {
            retryAfter: Number.isFinite(ra) && ra > 0 ? ra : null,
          });
          return;
        }
        let finished = false;
        await readNdjson(res.body, (raw) => {
          if (!live || !raw || typeof raw !== "object") return;
          const e = raw as StreamEvent;
          if (e.type === "step") dispatch({ type: "step", step: e.step, label: e.label, status: e.status, detail: e.detail, at: now() });
          else if (e.type === "report") {
            finished = true;
            dispatch({ type: "report", report: e.report, at: now() });
          } else if (e.type === "error") {
            finished = true;
            fail("error", e.message, { candidates: "candidates" in e && Array.isArray(e.candidates) ? e.candidates : [] });
          }
        });
        if (!finished && live) fail("cut", "The check stopped before it finished. The server may have run out of time; try again.");
      } catch {
        if (!live || ctl.signal.aborted) return;
        fail("network", "Could not reach the Undertow server.");
      }
    }

    // Deferred a moment so a dev-mode double mount starts one check, not two.
    const timer = window.setTimeout(() => {
      dispatch({ type: "start", at: now() });
      void run();
    }, 40);
    return () => {
      live = false;
      window.clearTimeout(timer);
      ctl.abort();
    };
  }, [query, nonce]);

  const report = s.report;
  useEffect(() => {
    if (report) document.title = `Undertow: who is really trading ${report.token.symbol}`;
  }, [report]);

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

  const ctx = useMemo<FactCtxValue | null>(
    () => (report ? { facts: report.facts, calls: new Map(report.calls.map((c) => [c.id, c])), focusCall } : null),
    [report, focusCall],
  );

  const rerun = () => {
    setCallsOpen(false);
    setNonce((n) => n + 1);
  };

  return (
    <div className="container report">
      {s.phase === "running" && <RunCard query={query} steps={s.steps} startedAt={s.startedAt} />}
      {s.phase === "failed" && s.failure && <FailCard query={query} failure={s.failure} steps={s.steps} onRetry={rerun} />}
      {s.phase === "done" && report && ctx && (
        <FactProvider value={ctx}>
          <article className="story" aria-label={`Undertow report for ${report.token.symbol}`}>
            {report.data.mode === "replay" && <ReplayBanner recordedAt={report.data.recordedAt} what="this report" />}
            <RunSummary report={report} steps={s.steps} seconds={s.endedAt !== null ? (s.endedAt - s.startedAt) / 1000 : null} />
            <TokenHeader report={report} />
            <div className="story-top">
              <VerdictCard report={report} />
              <RealVolume report={report} />
            </div>
            <BriefCard report={report} />
            <Findings report={report} />
            <Wallets report={report} />
            <Holders report={report} />
            <Receipts report={report} />
            <CallLog report={report} open={callsOpen} setOpen={setCallsOpen} />
            <Notes report={report} />
            <ReportActions report={report} onRerun={rerun} />
          </article>
        </FactProvider>
      )}
    </div>
  );
}

function RunCard({ query, steps, startedAt }: { query: string; steps: StepRow[]; startedAt: number }) {
  const label = isAddressLike(query) ? short(query, 6) : query;
  return (
    <section className="card run-card" aria-labelledby="run-h" aria-busy="true">
      <div className="run-head">
        <span className="run-spin">
          <Spinner size={18} />
        </span>
        <div className="run-title">
          <h1 id="run-h">
            Undertow is checking <span className="mono">{label}</span>
          </h1>
          <p>Reading Coingecko&apos;s on-chain data, sorting wallets, looking up their histories and checking receipts on Solana.</p>
        </div>
        <Elapsed start={startedAt} />
      </div>
      <div role="log" aria-live="polite" aria-label="Agent steps">
        {steps.length > 0 ? <Timeline steps={steps} /> : <p className="run-wait">Connecting to the agent</p>}
      </div>
      <p className="run-foot">A full check takes about 10 to 20 seconds. Every step is a real call, listed at the end of the report.</p>
    </section>
  );
}

function RunSummary({ report, steps, seconds }: { report: Report; steps: StepRow[]; seconds: number | null }) {
  const [open, setOpen] = useState(false);
  const cg = report.calls.filter((c) => c.service === "coingecko").length;
  const rpc = report.calls.filter((c) => c.service === "solana-rpc").length;
  const warned = steps.some((x) => x.status === "warn");
  return (
    <div className="run-sum reveal">
      <div className="run-sum-row">
        <span className={`run-sum-icon ${warned ? "is-warn" : ""}`}>{warned ? <IconWarn size={14} /> : <IconCheck size={14} />}</span>
        <p>
          <strong>Agent run</strong>
          <span>
            {steps.length ? `${plural(steps.length, "step")}` : "done"}
            {seconds !== null ? ` in ${seconds.toFixed(1)} s` : ""} · {plural(cg, "Coingecko call")} · {plural(rpc, "Solana RPC call")}
          </span>
        </p>
        {steps.length > 0 && (
          <button type="button" className="linkbtn" aria-expanded={open} onClick={() => setOpen((x) => !x)}>
            {open ? "Hide steps" : "Show steps"}
            <IconChevron size={13} className={open ? "chev is-up" : "chev"} />
          </button>
        )}
      </div>
      {open && (
        <div className="run-sum-steps">
          <Timeline steps={steps} finished />
        </div>
      )}
    </div>
  );
}

function FailCard({ query, failure, steps, onRetry }: { query: string; failure: Failure; steps: StepRow[]; onRetry: () => void }) {
  const [wait, setWait] = useState(failure.retryAfter ?? 0);
  useEffect(() => {
    if (wait <= 0) return;
    const id = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(id);
  }, [wait]);
  const title =
    failure.kind === "ratelimit"
      ? "Too many checks from this connection"
      : failure.kind === "network"
        ? "Undertow could not be reached"
        : failure.kind === "cut"
          ? "The check did not finish"
          : `Undertow could not check ${isAddressLike(query) ? short(query, 6) : `“${query}”`}`;
  return (
    <section className="card fail-card" aria-labelledby="fail-h" role="alert">
      <h1 id="fail-h">{title}</h1>
      <p className="fail-msg">{failure.message}</p>
      {failure.candidates.length > 0 && (
        <div className="candidates">
          <p className="eyebrow">Did you mean</p>
          <ul>
            {failure.candidates.map((c) => (
              <li key={c.mint}>
                <Link href={`/t/${c.mint}`}>
                  <b>{c.symbol}</b> <span>{c.name}</span> <span className="mono muted">{short(c.mint)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {failure.kind === "error" ? (
        <div className="fail-search">
          <p className="muted">Try a token mint, a pool address or a ticker.</p>
          <SearchBox compact />
        </div>
      ) : (
        <button type="button" className="btn btn--primary" onClick={onRetry} disabled={wait > 0}>
          {wait > 0 ? `Try again in ${wait} s` : "Try again"}
        </button>
      )}
      {steps.length > 0 && (
        <div className="fail-steps">
          <p className="eyebrow">Steps that ran</p>
          <Timeline steps={steps} failed />
        </div>
      )}
    </section>
  );
}

function ReportActions({ report, onRerun }: { report: Report; onRerun: () => void }) {
  const t = report.token;
  const [url, setUrl] = useState("");
  useEffect(() => setUrl(window.location.href), []);
  return (
    <section className="actions reveal" aria-label="Next steps">
      <div className="actions-row">
        <button type="button" className="btn" onClick={onRerun}>
          Check again
        </button>
        {url && <CopyButton value={url} label="Copy link to this report" text="Copy link" />}
        <Link className="btn" href={`/guard?out=${encodeURIComponent(t.mint)}`}>
          Check a swap into {t.symbol} <IconArrow />
        </Link>
      </div>
      <div className="actions-cli">
        <p className="eyebrow">The same check in the terminal</p>
        <CodeLine code={`npm run cli -- check ${t.mint}`} label="terminal command" />
      </div>
    </section>
  );
}
