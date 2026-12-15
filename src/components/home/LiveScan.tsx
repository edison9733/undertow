"use client";

// The home page's live scan: one request to /api/scan, shared by the example chips under the search
// box and the scan list further down. The server caches the scan for a few minutes.

import Link from "next/link";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { ago, usd } from "@/engine/format";
import type { ScanResult, ScanRow } from "@/engine/scan";
import { FALLBACK_EXAMPLES, plural } from "@/lib/ui";
import { Attribution, DataBadge, OwnNote, SectionHead, SplitBar, SplitLegend, VerdictChip } from "@/components/ui/bits";
import { Spinner } from "@/components/ui/icons";

type ScanData = ScanResult & { cachedForSec?: number };
type ScanState = { status: "loading" | "ready" | "error"; data: ScanData | null; error: string | null };

const ScanCtx = createContext<{ state: ScanState; reload: () => void }>({
  state: { status: "loading", data: null, error: null },
  reload: () => {},
});

export function ScanProvider({ children }: { children: ReactNode }) {
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState<ScanState>({ status: "loading", data: null, error: null });

  useEffect(() => {
    const ctl = new AbortController();
    // Deferred a tick so a dev-mode double mount sends one request, not two.
    const timer = window.setTimeout(() => {
      setState((s) => ({ ...s, status: "loading", error: null }));
      fetch("/api/scan", { signal: ctl.signal, headers: { accept: "application/json" } })
        .then(async (res) => {
          const body = (await res.json().catch(() => null)) as (ScanData & { error?: string }) | null;
          if (!res.ok || !body || typeof body.error === "string" || !Array.isArray(body.rows)) {
            setState({ status: "error", data: null, error: body?.error ?? `The scan failed (HTTP ${res.status}).` });
            return;
          }
          setState({ status: "ready", data: body, error: null });
        })
        .catch(() => {
          if (!ctl.signal.aborted) setState({ status: "error", data: null, error: "Could not reach the Undertow server." });
        });
    }, 0);
    return () => {
      window.clearTimeout(timer);
      ctl.abort();
    };
  }, [nonce]);

  const value = useMemo(() => ({ state, reload: () => setNonce((n) => n + 1) }), [state]);
  return <ScanCtx.Provider value={value}>{children}</ScanCtx.Provider>;
}

export function ExampleChips() {
  const { state } = useContext(ScanCtx);
  const live = (state.data?.rows ?? []).filter((r) => r.verdict !== "error").slice(0, 3);
  return (
    <div className="examples">
      <span className="examples-label">{live.length ? (state.data?.dataMode === "replay" ? "From the recorded scan" : "From the live scan") : "Try"}</span>
      {live.length
        ? live.map((r) => (
            <Link key={r.mint} href={`/t/${r.mint}`} className="example" title={`${r.name}: ${r.verdictLabel}`}>
              <i className={`vdot vdot--${r.verdict}`} aria-hidden="true" />
              {r.symbol}
            </Link>
          ))
        : FALLBACK_EXAMPLES.map((x) => (
            <Link key={x.mint} href={`/t/${x.mint}`} className="example">
              {x.symbol}
            </Link>
          ))}
    </div>
  );
}

export function ScanList() {
  const { state, reload } = useContext(ScanCtx);
  const d = state.data;
  return (
    <>
      <SectionHead
        id="scan-h"
        eyebrow="Question 1, on trending pools"
        title="How much of the trending pools' volume is real"
        aside={d ? <DataBadge mode={d.dataMode} recordedAt={d.recordedAt} at={d.scannedAt} /> : null}
      >
        Undertow checks trending and new Solana pools on its own and puts the worst at the top. Each row reads the latest trades plus samples from across the day; open
        one for the full report, with wallet histories and the trades behind every finding.
      </SectionHead>

      {state.status === "loading" && <ScanSkeleton />}

      {state.status === "error" && (
        <div className="card empty">
          <p>{state.error}</p>
          <button type="button" className="btn btn--sm" onClick={reload}>
            Try again
          </button>
        </div>
      )}

      {state.status === "ready" && d && (d.rows.length ? <ScanTable rows={d.rows} /> : <div className="card empty">No trending or new pool passed the scan&apos;s filter right now.</div>)}

      {state.status === "ready" && d && (
        <p className="scan-meta">
          {d.dataMode === "replay" ? "Recorded scan" : `Scanned ${ago(d.scannedAt)}`} · {plural(d.rows.length, "token")} checked
          {d.skipped ? `, ${plural(d.skipped, "more candidate")} not checked` : ""}
          {d.dataMode !== "replay" && typeof d.cachedForSec === "number" && d.cachedForSec > 0 ? ` · next scan in ${Math.max(1, Math.ceil(d.cachedForSec / 60))} min` : ""}
        </p>
      )}
      <div className="scan-foot">
        <Attribution />
        <OwnNote>Verdicts and the volume split are Undertow&apos;s own rules, not Coingecko fields.</OwnNote>
      </div>
    </>
  );
}

function ScanTable({ rows }: { rows: ScanRow[] }) {
  return (
    <div className="scan">
      <div className="scan-head" aria-hidden="true">
        <span>Token</span>
        <span>Verdict</span>
        <span>Who is trading</span>
        <span className="r">Pool volume, 24 h</span>
        <span className="r">Pool liquidity</span>
        <span>Source</span>
      </div>
      <ul className="scan-list">
        {rows.map((r) => (
          <li key={r.mint}>
            <Link href={`/t/${r.mint}`} className="scan-row">
              <span className="scan-tok">
                <b>{r.symbol}</b>
                <span>{r.name}</span>
              </span>
              <span className="scan-verdict">
                <VerdictChip level={r.verdict} label={r.verdictLabel} size="sm" />
              </span>
              <span className="scan-split">
                {r.realShare !== null && r.botShare !== null && r.churnShare !== null ? (
                  <>
                    <SplitBar real={r.realShare} bots={r.botShare} churn={r.churnShare} />
                    <SplitLegend real={r.realShare} bots={r.botShare} churn={r.churnShare} />
                  </>
                ) : (
                  <span className="muted small">{r.error ?? "No trades read"}</span>
                )}
              </span>
              <span className="scan-num">
                <em>Pool volume, 24 h</em>
                {usd(r.volume24hUsd)}
              </span>
              <span className="scan-num">
                <em>Pool liquidity</em>
                {usd(r.reserveUsd)}
              </span>
              <span className="scan-src">
                {r.source === "new" ? <>New pool{r.poolCreatedAt ? <span className="muted">, {ago(r.poolCreatedAt)}</span> : null}</> : "Trending"}
              </span>
              {r.topFinding && <span className="scan-finding">{r.topFinding}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ScanSkeleton() {
  return (
    <div className="scan" aria-busy="true">
      <div className="scan-loading" role="status">
        <Spinner size={16} />
        <div>
          <strong>Scanning trending and new pools</strong>
          <span>The first scan after the server starts takes 20 to 40 s. After that it is cached for a few minutes.</span>
        </div>
      </div>
      <ul className="scan-list" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <li key={i} className="scan-row scan-row--skel">
            <span className="skel" style={{ width: "70%", height: 14 }} />
            <span className="skel" style={{ width: 64, height: 20, borderRadius: 999 }} />
            <span className="skel" style={{ width: "100%", height: 8 }} />
            <span className="skel" style={{ width: 56, height: 14, justifySelf: "end" }} />
            <span className="skel" style={{ width: 56, height: 14, justifySelf: "end" }} />
            <span className="skel" style={{ width: 60, height: 14 }} />
          </li>
        ))}
      </ul>
    </div>
  );
}
