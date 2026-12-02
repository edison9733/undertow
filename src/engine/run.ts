import type { CallRecord, Fact, RunEvent, StepStatus } from "./types";

/**
 * Wait `ms`, or less if `signal` aborts first (it never rejects: the caller checks the signal after).
 * Used between retries, so a run its caller gave up on does not sit out a back-off.
 */
export function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
  });
}

/** State for one agent run: the call log, the facts, and the progress events. */
export class Run {
  calls: CallRecord[] = [];
  facts: Record<string, Fact> = {};
  notes: string[] = [];
  recordedAt: string | null = null;
  private counters: Record<string, number> = { coingecko: 0, "solana-rpc": 0, jupiter: 0 };

  /**
   * `signal`, when given, ends the run early: once it aborts, no new Coingecko or Solana request starts,
   * requests in flight are cancelled, and the run stops at its next step with the abort reason.
   */
  constructor(
    private onEvent?: (e: RunEvent) => void,
    readonly signal?: AbortSignal,
  ) {}

  /** Throws the abort reason once the run's caller has given up. */
  checkStopped(): void {
    this.signal?.throwIfAborted();
  }

  /** Reserve the next id for a service when a request starts, so ids follow request order, not arrival order. */
  nextId(service: CallRecord["service"]): string {
    const prefix = service === "coingecko" ? "c" : service === "solana-rpc" ? "r" : "j";
    this.counters[service] = (this.counters[service] ?? 0) + 1;
    return `${prefix}${this.counters[service]}`;
  }

  addCall(c: Omit<CallRecord, "id" | "at"> & { at?: string; id?: string }): CallRecord {
    const rec: CallRecord = { ...c, id: c.id ?? this.nextId(c.service), at: c.at ?? new Date().toISOString() };
    this.calls.push(rec);
    this.calls.sort((a, b) => a.service.localeCompare(b.service) || Number(a.id.slice(1)) - Number(b.id.slice(1)));
    return rec;
  }

  noteRecordedAt(at: string) {
    if (!this.recordedAt || at < this.recordedAt) this.recordedAt = at;
  }

  fact(f: Fact): string {
    this.facts[f.id] = f;
    return f.id;
  }

  note(msg: string) {
    if (!this.notes.includes(msg)) this.notes.push(msg);
  }

  step(step: string, label: string, status: StepStatus, detail?: string) {
    this.onEvent?.({ type: "step", step, label, status, detail });
  }

  emit(e: RunEvent) {
    this.onEvent?.(e);
  }
}
