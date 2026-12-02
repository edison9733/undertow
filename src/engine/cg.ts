// Coingecko API client. Server-side only: the key comes from the environment and is never put in
// a response, a log line or a call record. Adds a short shared cache, a concurrency limit, polite
// retries on 429/5xx, and a record/replay transport so the app runs (clearly labelled) without a key.

import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { EngineConfig } from "./config";
import type { CallRecord } from "./types";
import { pause, Run } from "./run";

export class CgError extends Error {
  constructor(
    message: string,
    public status: number,
    public path: string,
    public code?: number,
  ) {
    super(message);
    this.name = "CgError";
  }
}

type Params = Record<string, string | number | boolean | undefined | null>;

interface CacheEntry {
  at: number;
  body: unknown;
  status: number;
}

// Shared across runs in one process (one serverless instance, one CLI run).
const cache = new Map<string, CacheEntry>();
const MAX_CACHE = 600;

function ttlFor(p: string): number {
  if (p.includes("/trades")) return 15_000;
  if (p.includes("/wallets/") && p.includes("/pnl")) return 300_000;
  if (p.includes("/top_holders") || p.includes("/top_traders") || p.includes("/holders_chart")) return 60_000;
  if (p.includes("/info")) return 120_000;
  if (p.includes("trending_pools") || p.includes("new_pools") || p.includes("megafilter")) return 60_000;
  return 30_000;
}

// Hourly ceiling on live Coingecko calls from this process, so a busy public demo cannot drain the
// key's monthly credits. Cached and replayed responses do not count.
const callTimes: number[] = [];
function maxPerHour(): number {
  const v = parseInt(process.env.UNDERTOW_MAX_CALLS_PER_HOUR ?? "", 10);
  return Number.isFinite(v) && v > 0 ? v : 4000;
}
function takeBudget(): boolean {
  const now = Date.now();
  for (let oldest = callTimes[0]; oldest !== undefined && now - oldest > 3_600_000; oldest = callTimes[0]) callTimes.shift();
  if (callTimes.length >= maxPerHour()) return false;
  callTimes.push(now);
  return true;
}

let inFlight = 0;
const waiters: Array<() => void> = [];
const MAX_IN_FLIGHT = 8;
async function acquire() {
  if (inFlight < MAX_IN_FLIGHT) {
    inFlight++;
    return;
  }
  // release() hands its slot straight to the longest waiter, so inFlight already counts this one.
  await new Promise<void>((resolve) => waiters.push(resolve));
}
function release() {
  const next = waiters.shift();
  if (next) next();
  else inFlight--;
}

export function buildPath(p: string, params?: Params): string {
  if (!params) return p;
  const q = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");
  return q ? `${p}?${q}` : p;
}

export function fixtureName(fullPath: string): string {
  return createHash("sha256").update(fullPath).digest("hex").slice(0, 24) + ".json";
}

interface Fixture {
  path: string;
  recordedAt: string;
  status: number;
  body: unknown;
}

export class Coingecko {
  constructor(
    private cfg: EngineConfig,
    private run: Run,
  ) {}

  get mode() {
    return this.cfg.mode;
  }

  async get<T = any>(p: string, params?: Params): Promise<{ data: T; callId: string }> {
    const full = buildPath(p, params);
    const id = this.run.nextId("coingecko");
    if (this.cfg.mode === "replay") return this.replay<T>(full, id);
    // A run its caller gave up on starts no new request, and spends none of the hourly budget.
    this.run.checkStopped();

    const hit = cache.get(full);
    if (hit && Date.now() - hit.at < ttlFor(full)) {
      const call = this.run.addCall({ id, service: "coingecko", path: full, status: hit.status, ms: 0, source: "cache" });
      return { data: hit.body as T, callId: call.id };
    }

    if (!takeBudget()) {
      this.run.addCall({ id, service: "coingecko", path: full, status: 429, ms: 0, source: "live" });
      throw new CgError("Undertow's hourly Coingecko budget is used up. Try again later.", 429, full);
    }
    const stop = this.run.signal;
    let attempt = 0;
    for (;;) {
      attempt++;
      const t0 = Date.now();
      let status = 0;
      let body: any = null;
      await acquire();
      try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 25_000);
        // The run's own stop cancels the request in flight too.
        const cancel = () => ctl.abort();
        stop?.addEventListener("abort", cancel, { once: true });
        try {
          if (stop?.aborted) ctl.abort();
          const res = await fetch(this.cfg.cgBase + full, {
            headers: { accept: "application/json", [this.cfg.cgHeader]: this.cfg.cgKey ?? "" },
            signal: ctl.signal,
            cache: "no-store",
          });
          status = res.status;
          const text = await res.text();
          try {
            body = JSON.parse(text);
          } catch {
            body = { raw: text.slice(0, 300) };
          }
        } finally {
          clearTimeout(timer);
          stop?.removeEventListener("abort", cancel);
        }
      } catch (err) {
        status = 0;
        body = { error: (err as Error).name === "AbortError" ? "timeout" : "network error" };
      } finally {
        release();
      }
      const ms = Date.now() - t0;
      if (stop?.aborted) {
        this.run.addCall({ id, service: "coingecko", path: full, status: 0, ms, source: "live" });
        this.run.checkStopped();
      }
      const retryable = status === 429 || status === 0 || status >= 500;
      if (retryable && attempt < 3) {
        await pause(attempt === 1 ? 1200 : 3500, stop);
        continue;
      }
      const call = this.run.addCall({ id, service: "coingecko", path: full, status, ms, source: "live" });
      if (status !== 200) {
        const code = body?.status?.error_code ?? body?.error_code;
        const msg = body?.status?.error_message ?? body?.error ?? body?.errors?.[0]?.title ?? `HTTP ${status}`;
        throw new CgError(String(msg), status, full, typeof code === "number" ? code : undefined);
      }
      if (cache.size > MAX_CACHE) cache.clear();
      cache.set(full, { at: Date.now(), body, status });
      if (this.cfg.mode === "record") await this.writeFixture(full, body, status, call);
      return { data: body as T, callId: call.id };
    }
  }

  private async replay<T>(full: string, id: string): Promise<{ data: T; callId: string }> {
    const file = path.join(this.cfg.fixturesDir, fixtureName(full));
    let fx: Fixture | null = null;
    try {
      fx = JSON.parse(await fs.readFile(file, "utf8")) as Fixture;
    } catch {
      fx = null;
    }
    if (!fx) {
      this.run.addCall({ id, service: "coingecko", path: full, status: 404, ms: 0, source: "replay" });
      throw new CgError("Not in the recorded data. Set COINGECKO_API_KEY for live data.", 404, full, undefined);
    }
    this.run.noteRecordedAt(fx.recordedAt);
    const call = this.run.addCall({ id, service: "coingecko", path: full, status: fx.status, ms: 0, source: "replay", at: fx.recordedAt });
    if (fx.status !== 200) throw new CgError(`HTTP ${fx.status} (recorded)`, fx.status, full);
    return { data: fx.body as T, callId: call.id };
  }

  private async writeFixture(full: string, body: unknown, status: number, call: CallRecord) {
    await fs.mkdir(this.cfg.fixturesDir, { recursive: true });
    const fx: Fixture = { path: full, recordedAt: call.at, status, body };
    await fs.writeFile(path.join(this.cfg.fixturesDir, fixtureName(full)), JSON.stringify(fx));
  }
}
