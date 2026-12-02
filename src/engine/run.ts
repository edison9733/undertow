import type { CallRecord, Fact, RunEvent, StepStatus } from "./types";

/** State for one agent run: the call log, the facts, and the progress events. */
export class Run {
  calls: CallRecord[] = [];
  facts: Record<string, Fact> = {};
  notes: string[] = [];
  recordedAt: string | null = null;
  private counters: Record<string, number> = { coingecko: 0, "solana-rpc": 0, jupiter: 0 };

  constructor(private onEvent?: (e: RunEvent) => void) {}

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
