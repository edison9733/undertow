"use client";

import { useEffect, useState } from "react";
import type { StepStatus } from "@/engine/types";
import { IconCheck, IconCross, IconDash, IconWarn, Spinner } from "@/components/ui/icons";

export interface StepRow {
  step: string;
  label: string;
  status: StepStatus;
  detail?: string;
  t0: number; // performance.now() when the step started (or first appeared)
  t1: number | null; // when it finished
}

const STATUS_TEXT: Record<StepStatus, string> = { start: "running", done: "done", warn: "done with a warning", skip: "skipped" };

/**
 * The agent's steps as they stream in: spinner while running, then a mark, the detail and the time
 * taken. `finished` marks leftover running steps done; `failed` marks them as where the run stopped.
 */
export function Timeline({ steps, finished = false, failed = false }: { steps: StepRow[]; finished?: boolean; failed?: boolean }) {
  return (
    <ol className="timeline">
      {steps.map((s) => {
        const stopped = failed && s.status === "start";
        const status: StepStatus = finished && s.status === "start" ? "done" : s.status;
        return (
          <li key={s.step} className={`tl-step ${stopped ? "tl--fail" : `tl--${status}`}`}>
            <span className="tl-icon">
              {stopped ? (
                <IconCross size={14} />
              ) : status === "start" ? (
                <Spinner size={15} />
              ) : status === "done" ? (
                <IconCheck size={14} />
              ) : status === "warn" ? (
                <IconWarn size={14} />
              ) : (
                <IconDash size={14} />
              )}
            </span>
            <div className="tl-body">
              <div className="tl-label">
                {s.label}
                <span className="sr-only">, {stopped ? "stopped here" : STATUS_TEXT[status]}</span>
              </div>
              {s.detail && <div className="tl-detail">{s.detail}</div>}
            </div>
            <span className="tl-time">{s.t1 !== null ? `${Math.max(0, (s.t1 - s.t0) / 1000).toFixed(1)} s` : ""}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Seconds since `start` (a performance.now() value), ticking while mounted. */
export function Elapsed({ start }: { start: number }) {
  const [now, setNow] = useState(() => (typeof performance !== "undefined" ? performance.now() : 0));
  useEffect(() => {
    const id = window.setInterval(() => setNow(performance.now()), 100);
    return () => window.clearInterval(id);
  }, []);
  const s = start > 0 ? Math.max(0, (now - start) / 1000) : 0;
  return <span className="elapsed">{s.toFixed(1)} s</span>;
}
