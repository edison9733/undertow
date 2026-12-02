// A token fact check: the compact answer Undertow gives to other agents, and the thing a merchant
// agent sells through x402 escrow (see tessera/apps/agents/src/factcheck.ts).
//
// It is built to be hashed. Every number in it is a whole number (basis points, whole US dollars,
// counts) or is carried as text, so its canonical JSON encoding, and therefore its sha256, comes out
// the same for the merchant that commits the hash on Solana and for the buyer that checks it, in any
// language. `factCheckProblem` is the one definition of "a valid answer": the seller runs it before it
// delivers, the buyer can run it on what it received, and an arbiter runs it when a delivery is disputed.

import { analyzeToken } from "./analyze";
import { loadConfig, type EngineConfig } from "./config";
import { renderSlots } from "./format";
import { isAddress, isSignature } from "./solana";
import type { Report, Severity, VerdictLevel } from "./types";

export const FACT_CHECK_KIND = "undertow.token-fact-check";
export const FACT_CHECK_VERSION = 1;
export const FACT_CHECK_ATTRIBUTION = "On-chain data powered by Coingecko API (https://www.coingecko.com/en/api/)";
export const FACT_CHECK_NOTE =
  "The verdict, the labels and the volume split are Undertow's own rules, not Coingecko fields. Not financial advice.";

/** The longest query a fact check takes: a Solana address is at most 44 characters, a ticker far fewer. */
export const MAX_QUERY_CHARS = 64;
const MAX_FINDINGS = 40;
const MAX_CALLS = 80;
const MAX_TEXT = 600;
/** A full check re-reads RULES.receipts (5) sample trades on Solana; this is the ceiling the validator allows. */
const MAX_RECEIPTS = 20;
/** How long a check that is over its deadline gets to stop what it started before the caller hears back. */
const STOP_GRACE_MS = 10_000;
/** The whole answer, encoded, stays under this, so it fits in a delivery record and an HTTP reply. */
export const MAX_FACT_CHECK_BYTES = 64 * 1024;

const VERDICT_LABEL: Record<VerdictLevel, string> = { clear: "Clear", caution: "Caution", avoid: "Avoid" };
const SEVERITIES: readonly Severity[] = ["high", "medium", "low", "good", "info"];
const COVERAGE = ["latest", "sampled", "whole-day"] as const;
const SERVICES = ["coingecko", "solana-rpc", "jupiter"] as const;
const RECEIPT_STATUSES = ["match", "mismatch", "unavailable"] as const;
/** Shapes of the secrets this engine can hold: a Coingecko key (CG- and 24 more), its header name, an Anthropic key. */
const KEY_SHAPES = [/CG-[A-Za-z0-9]{20,}/, /x[-_]cg[-_](pro|demo)[-_]api[-_]key/i, /sk-ant-[A-Za-z0-9_-]{8,}/];

export interface FactCheck {
  kind: typeof FACT_CHECK_KIND;
  version: typeof FACT_CHECK_VERSION;
  /** What was asked, trimmed: a mint, a pool address or a ticker. */
  query: string;
  checkedAt: string;
  token: { mint: string; symbol: string; name: string };
  verdict: { level: VerdictLevel; label: string; reasons: string[] };
  /** One short paragraph. Every number in it was filled in from a fact, never typed by a writer. */
  summary: string;
  volume: {
    /** Share of the volume read, in basis points (10000 = all of it). The three add up to 10000, or are all 0 when no volume was read. */
    realBps: number;
    botBps: number;
    roundTripBps: number;
    trades: number;
    wallets: number;
    /** Whole US dollars. */
    volumeUsd: number;
    coverage: (typeof COVERAGE)[number];
    /** The first and last trade read, as ISO times. Both empty when no trades were read. */
    from: string;
    to: string;
    minutes: number;
  };
  market: {
    /** Text, because a price is not a whole number. */
    priceUsd: string | null;
    liquidityUsd: number | null;
    volume24hUsd: number | null;
    fdvUsd: number | null;
  };
  safety: { mintAuthority: string | null; freezeAuthority: string | null; honeypot: string | null; gtScore: number | null };
  findings: { id: string; severity: Severity; title: string; detail: string; rule: string }[];
  /**
   * Sample trades re-read from Solana mainnet and compared with Coingecko's rows: the counts, and each trade
   * with its signature, so anyone can re-read it on Solana without a key. All 0 and empty when not checked.
   */
  receipts: {
    checked: number;
    matched: number;
    mismatched: number;
    unavailable: number;
    trades: { tx: string; wallet: string; side: "buy" | "sell"; status: (typeof RECEIPT_STATUSES)[number] }[];
  };
  sources: {
    mode: "live" | "replay";
    /** When the Coingecko responses were recorded, for replayed data. */
    recordedAt: string | null;
    coingeckoCalls: number;
    solanaRpcCalls: number;
    /** Every call behind this answer. Paths only: a key is never part of one. */
    calls: { id: string; service: (typeof SERVICES)[number]; path: string; status: number }[];
  };
  attribution: string;
  note: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isText = (v: unknown, max = MAX_TEXT): v is string => typeof v === "string" && v.length <= max;
const cut = (s: unknown, max = MAX_TEXT): string => String(s ?? "").slice(0, max);
/** A whole number, or null when the source had none. Never NaN, never a fraction. */
const whole = (v: number | null | undefined): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null);
const count = (v: number | null | undefined): number => Math.max(0, whole(v) ?? 0);

/**
 * Why a query cannot be checked, or undefined when it can. A ticker may carry a leading `$` and the
 * few punctuation marks real tickers use; anything else (spaces, slashes, control characters) is not a
 * token, and is refused before it reaches a URL.
 */
export function factCheckQueryProblem(query: unknown): string | undefined {
  if (typeof query !== "string") return "token must be a string: a Solana token mint, a pool address or a ticker";
  const q = query.trim();
  if (!q) return "token is empty: give a Solana token mint, a pool address or a ticker";
  if (q.length > MAX_QUERY_CHARS) return `token is longer than ${MAX_QUERY_CHARS} characters`;
  if (!/^\$?[A-Za-z0-9][A-Za-z0-9._-]*$/.test(q)) return "token may only contain letters, digits, dots, dashes and underscores";
  return undefined;
}

/**
 * Three shares as basis points that add up to exactly 10000 (largest remainder), so rounding can
 * never produce 9999 or 10001. All 0 when there is nothing to share out.
 */
export function shareBps(a: number, b: number, c: number): [number, number, number] {
  const raw = [a, b, c].map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  const max = Math.max(...raw);
  if (!(max > 0)) return [0, 0, 0];
  // Scaled by the largest part first, so even enormous values cannot overflow the total.
  const parts = raw.map((x) => x / max);
  const total = parts.reduce((s, x) => s + x, 0);
  const exact = parts.map((x) => (x / total) * 10_000);
  const out = exact.map((x) => Math.min(10_000, Math.max(0, Math.floor(x))));
  let left = 10_000 - out.reduce((s, x) => s + x, 0);
  const order = exact.map((x, i) => ({ i, frac: x - Math.floor(x) })).sort((p, q) => q.frac - p.frac || p.i - q.i);
  // What flooring left over goes to the largest remainders, one point at a time, among parts that have any volume.
  for (let k = 0; left > 0 && k < 30_000; k += 1) {
    const { i } = order[k % order.length]!;
    if ((raw[i] ?? 0) > 0) {
      out[i] = (out[i] ?? 0) + 1;
      left -= 1;
    }
  }
  return [out[0] ?? 0, out[1] ?? 0, out[2] ?? 0];
}

const SLOT = /\{([a-z0-9_.]+)\}/g;

/**
 * The fact check for a finished report. Pure: the same report always gives the same answer.
 * Throws if any sentence cites a fact that was never established, or a fact failed to compute: a
 * number with nothing behind it is not sold as a fact.
 */
export function toFactCheck(r: Report): FactCheck {
  for (const [id, fact] of Object.entries(r.facts)) {
    if (typeof fact.value === "number" && !Number.isFinite(fact.value)) throw new Error(`the fact {${id}} did not compute`);
  }
  const fill = (t: string, where: string): string => {
    for (const m of t.matchAll(SLOT)) {
      const id = m[1] ?? "";
      if (!Object.hasOwn(r.facts, id)) throw new Error(`${where} cites {${id}}, a fact that was never established`);
    }
    return cut(renderSlots(t, r.facts));
  };
  const titleOf = new Map(r.findings.map((f) => [f.id, fill(f.title, `finding ${f.id}`)]));
  const [realBps, botBps, roundTripBps] = shareBps(r.tape.realUsd, r.tape.botUsd, r.tape.churnUsd);
  const calls = r.calls.slice(0, MAX_CALLS).map((c) => ({ id: cut(c.id, 12), service: c.service, path: cut(c.path), status: count(c.status) }));
  const receipts = r.receipts.slice(0, MAX_RECEIPTS);
  const traded = count(r.tape.trades) > 0;
  const out: FactCheck = {
    kind: FACT_CHECK_KIND,
    version: FACT_CHECK_VERSION,
    query: r.query.trim(),
    checkedAt: r.generatedAt,
    token: { mint: r.token.mint, symbol: cut(r.token.symbol, 60), name: cut(r.token.name, 120) },
    verdict: {
      level: r.verdict.level,
      label: VERDICT_LABEL[r.verdict.level],
      reasons: r.verdict.reasons.map((id) => titleOf.get(id)).filter((t): t is string => typeof t === "string"),
    },
    summary: r.brief.sentences
      .map((s) => fill(s, "the summary"))
      .join(" ")
      .slice(0, 1200),
    volume: {
      realBps,
      botBps,
      roundTripBps,
      trades: count(r.tape.trades),
      wallets: count(r.tape.wallets),
      volumeUsd: count(r.tape.volumeUsd),
      coverage: r.tape.coverage,
      from: traded ? cut(r.tape.from, 40) : "",
      to: traded ? cut(r.tape.to, 40) : "",
      minutes: count(r.tape.minutes),
    },
    market: {
      priceUsd: typeof r.token.priceUsd === "number" && Number.isFinite(r.token.priceUsd) ? String(r.token.priceUsd) : null,
      liquidityUsd: whole(r.token.reserveUsd),
      volume24hUsd: whole(r.token.volume24hUsd),
      fdvUsd: whole(r.token.fdvUsd),
    },
    safety: {
      mintAuthority: r.safety.mintAuthority === null ? null : cut(r.safety.mintAuthority, 60),
      freezeAuthority: r.safety.freezeAuthority === null ? null : cut(r.safety.freezeAuthority, 60),
      honeypot: r.safety.honeypot === null ? null : cut(r.safety.honeypot, 20),
      gtScore: whole(r.safety.gtScore) === null ? null : Math.min(100, Math.max(0, whole(r.safety.gtScore) ?? 0)),
    },
    findings: r.findings.slice(0, MAX_FINDINGS).map((f) => ({
      id: cut(f.id, 60),
      severity: f.severity,
      title: titleOf.get(f.id) ?? "",
      detail: fill(f.detail, `finding ${f.id}`),
      rule: cut(f.rule),
    })),
    receipts: {
      checked: receipts.length,
      matched: receipts.filter((x) => x.status === "match").length,
      mismatched: receipts.filter((x) => x.status === "mismatch").length,
      unavailable: receipts.filter((x) => x.status === "unavailable").length,
      trades: receipts.map((x) => ({ tx: x.tx, wallet: x.wallet, side: x.side, status: x.status })),
    },
    sources: {
      mode: r.data.mode,
      recordedAt: r.data.recordedAt,
      coingeckoCalls: r.calls.filter((c) => c.service === "coingecko").length,
      solanaRpcCalls: r.calls.filter((c) => c.service === "solana-rpc").length,
      calls,
    },
    attribution: FACT_CHECK_ATTRIBUTION,
    note: FACT_CHECK_NOTE,
  };
  // What is hashed is what is sent: one pass through JSON drops anything JSON cannot carry.
  return JSON.parse(JSON.stringify(out)) as FactCheck;
}

/**
 * Why `output` is not a valid fact check (for `query`, when one is given), or undefined when it is.
 * Checks the shape, the ranges and the answer's own consistency. It does not, and cannot, re-run the
 * check: the calls listed in `sources` are there so a reader can.
 */
export function factCheckProblem(output: unknown, query?: string): string | undefined {
  if (!isRecord(output)) return "not an object";
  if (output.kind !== FACT_CHECK_KIND) return `kind is not ${FACT_CHECK_KIND}`;
  if (output.version !== FACT_CHECK_VERSION) return `version is not ${FACT_CHECK_VERSION}`;
  let encoded: string;
  try {
    encoded = JSON.stringify(output);
  } catch {
    return "cannot be encoded as JSON";
  }
  if (encoded.length > MAX_FACT_CHECK_BYTES) return "larger than a fact check may be";
  // A key, or the header that carries one, has no business in an answer.
  if (KEY_SHAPES.some((k) => k.test(encoded))) return "contains what looks like an API key";

  if (!isText(output.query, MAX_QUERY_CHARS) || factCheckQueryProblem(output.query)) return "query is missing or malformed";
  if (query !== undefined && output.query !== query.trim()) return "answers a different query than the one asked";
  if (!isText(output.checkedAt, 40) || Number.isNaN(Date.parse(output.checkedAt))) return "checkedAt is not a time";

  const token = output.token;
  if (!isRecord(token) || typeof token.mint !== "string" || !isAddress(token.mint)) return "token.mint is not a Solana address";
  if (!isText(token.symbol, 60) || !isText(token.name, 120)) return "token.symbol or token.name is missing";

  const verdict = output.verdict;
  if (!isRecord(verdict)) return "verdict is missing";
  const level = verdict.level;
  if (level !== "clear" && level !== "caution" && level !== "avoid") return "verdict.level is not clear, caution or avoid";
  if (verdict.label !== VERDICT_LABEL[level]) return "verdict.label does not match verdict.level";
  if (!Array.isArray(verdict.reasons) || verdict.reasons.length > MAX_FINDINGS || !verdict.reasons.every((x) => isText(x))) return "verdict.reasons is malformed";
  if (!isText(output.summary, 1200)) return "summary is missing";

  const v = output.volume;
  if (!isRecord(v)) return "volume is missing";
  const bps = [v.realBps, v.botBps, v.roundTripBps];
  if (!bps.every((x): x is number => isCount(x) && x <= 10_000)) return "a volume share is not a whole number of basis points from 0 to 10000";
  const sum = bps.reduce((s, x) => s + x, 0);
  if (sum !== 0 && sum !== 10_000) return "the volume shares do not add up to 10000 basis points";
  if (!isCount(v.trades) || !isCount(v.wallets) || !isCount(v.volumeUsd) || !isCount(v.minutes)) return "a volume count is not a whole number";
  if (v.trades === 0 && (sum !== 0 || v.wallets !== 0 || v.volumeUsd !== 0)) return "no trades were read, yet volume or wallets are reported";
  if (v.wallets > v.trades) return "more wallets than trades";
  if (v.volumeUsd > 0 && sum === 0) return "volume was read, yet no share of it is reported";
  if (!COVERAGE.includes(v.coverage as (typeof COVERAGE)[number])) return "volume.coverage is unknown";
  if (!isText(v.from, 40) || !isText(v.to, 40)) return "volume.from or volume.to is missing";
  if (v.trades === 0) {
    if (v.from !== "" || v.to !== "" || v.minutes !== 0) return "no trades were read, yet a time window is reported";
  } else {
    const a = Date.parse(v.from);
    const b = Date.parse(v.to);
    if (Number.isNaN(a) || Number.isNaN(b) || a > b) return "volume.from and volume.to are not a time window";
  }

  const m = output.market;
  if (!isRecord(m)) return "market is missing";
  if (m.priceUsd !== null && !(isText(m.priceUsd, 40) && Number.isFinite(Number(m.priceUsd)) && Number(m.priceUsd) >= 0)) return "market.priceUsd is not a price";
  for (const k of ["liquidityUsd", "volume24hUsd", "fdvUsd"] as const) {
    if (m[k] !== null && !isCount(m[k])) return `market.${k} is not a whole number of dollars`;
  }
  const s = output.safety;
  if (!isRecord(s)) return "safety is missing";
  for (const k of ["mintAuthority", "freezeAuthority", "honeypot"] as const) {
    if (s[k] !== null && !isText(s[k], 60)) return `safety.${k} is malformed`;
  }
  if (s.gtScore !== null && !(isCount(s.gtScore) && s.gtScore <= 100)) return "safety.gtScore is not from 0 to 100";

  const findings = output.findings;
  if (!Array.isArray(findings) || findings.length > MAX_FINDINGS) return "findings is malformed";
  let high = 0;
  for (const f of findings) {
    if (!isRecord(f) || !isText(f.id, 60) || !f.id) return "a finding has no id";
    if (!SEVERITIES.includes(f.severity as Severity)) return `finding ${f.id} has an unknown severity`;
    if (!isText(f.title) || !f.title || !isText(f.detail)) return `finding ${f.id} has no title`;
    // A finding without its rule is an opinion: every one states the threshold that triggered it.
    if (!isText(f.rule) || f.rule.length < 10) return `finding ${f.id} does not state its rule`;
    if (/\{[a-z0-9_.]+\}/.test(`${f.title} ${f.detail}`)) return `finding ${f.id} has a number that was never filled in`;
    if (f.severity === "high") high += 1;
  }
  // The answer must agree with itself: a serious warning and "Clear" cannot both be true.
  if (level === "clear" && high > 0) return "the verdict is Clear while a high-severity finding is listed";
  if (level === "avoid" && findings.length === 0) return "the verdict is Avoid with no finding to explain it";

  const rc = output.receipts;
  if (!isRecord(rc) || ![rc.checked, rc.matched, rc.mismatched, rc.unavailable].every(isCount)) return "receipts is malformed";
  if ((rc.matched as number) + (rc.mismatched as number) + (rc.unavailable as number) !== rc.checked) return "the receipt counts do not add up";
  if (!Array.isArray(rc.trades) || rc.trades.length > MAX_RECEIPTS) return "receipts.trades is malformed";
  const tally = { match: 0, mismatch: 0, unavailable: 0 };
  const seen = new Set<string>();
  for (const t of rc.trades) {
    if (!isRecord(t) || typeof t.tx !== "string" || !isSignature(t.tx) || typeof t.wallet !== "string" || !isAddress(t.wallet)) return "a receipt is malformed";
    if (t.side !== "buy" && t.side !== "sell") return "a receipt has no side";
    const status = RECEIPT_STATUSES.find((x) => x === t.status);
    if (!status) return "a receipt has an unknown status";
    if (seen.has(`${t.tx}|${t.wallet}`)) return "a receipt is listed twice";
    seen.add(`${t.tx}|${t.wallet}`);
    tally[status] += 1;
  }
  if (rc.trades.length !== rc.checked || tally.match !== rc.matched || tally.mismatch !== rc.mismatched || tally.unavailable !== rc.unavailable)
    return "the receipt counts do not match the receipts listed";

  const src = output.sources;
  if (!isRecord(src)) return "sources is missing";
  if (src.mode !== "live" && src.mode !== "replay") return "sources.mode is not live or replay";
  if (src.recordedAt !== null && !isText(src.recordedAt, 40)) return "sources.recordedAt is malformed";
  if (src.mode === "replay" && !src.recordedAt) return "recorded data must say when it was recorded";
  if (!isCount(src.coingeckoCalls) || !isCount(src.solanaRpcCalls)) return "a source count is not a whole number";
  // No answer without a source: a fact check that read nothing from Coingecko checked nothing.
  if (src.coingeckoCalls < 1) return "no Coingecko call is behind this answer";
  if (!Array.isArray(src.calls) || src.calls.length > MAX_CALLS) return "sources.calls is malformed";
  for (const c of src.calls) {
    if (!isRecord(c) || !isText(c.id, 12) || !isText(c.path) || !isCount(c.status)) return "a source call is malformed";
    if (!SERVICES.includes(c.service as (typeof SERVICES)[number])) return "a source call names an unknown service";
  }
  if (rc.checked > 0 && src.mode === "replay") return "recorded data cannot claim receipts checked on Solana";

  if (output.attribution !== FACT_CHECK_ATTRIBUTION) return "the Coingecko attribution is missing";
  if (output.note !== FACT_CHECK_NOTE) return "the note that the verdict is Undertow's own is missing";
  return undefined;
}

export interface FactCheckOptions {
  config?: EngineConfig;
  /** Give up after this long, in milliseconds (1 to 120 seconds; default 45). */
  timeoutMs?: number;
  /** Re-read sample trades from Solana mainnet. Default: yes for live data, never for recorded data. */
  verify?: boolean;
}

export class FactCheckTimeout extends Error {
  constructor(ms: number) {
    super(`the fact check did not finish within ${Math.round(ms / 1000)} s`);
    this.name = "FactCheckTimeout";
  }
}

/**
 * `work`'s result, or a FactCheckTimeout once `ms` has passed. The timer never outlives the race, and
 * work that finishes (or fails) after the deadline is let go quietly: there is nobody left to tell.
 */
export async function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new FactCheckTimeout(ms)), ms);
  });
  try {
    return await Promise.race([work, expired]);
  } catch (e) {
    work.catch(() => undefined);
    throw e;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Check one token and return the fact check, or throw. It throws rather than return a partial
 * answer: a caller that paid for a check gets a complete, valid one or its money back.
 */
export async function factCheck(query: string, opts: FactCheckOptions = {}): Promise<FactCheck> {
  const refused = factCheckQueryProblem(query);
  if (refused) throw new Error(refused);
  const q = query.trim();
  const base = opts.config ?? loadConfig();
  // A fact check only reads: it never writes recorded responses, whatever UNDERTOW_DATA says.
  const cfg: EngineConfig = base.mode === "record" ? { ...base, mode: "live" } : base;
  const raw = opts.timeoutMs ?? 45_000;
  const timeoutMs = Number.isFinite(raw) ? Math.min(120_000, Math.max(1_000, Math.round(raw))) : 45_000;
  const stop = new AbortController();
  const work = analyzeToken(q, {
    depth: "full",
    // The fixed template writes the summary: no model call, so the same data gives the same words.
    brief: false,
    trace: false,
    verify: cfg.mode === "replay" ? false : (opts.verify ?? true),
    config: cfg,
    signal: stop.signal,
  });
  let report: Report;
  try {
    report = await withDeadline(work, timeoutMs);
  } catch (e) {
    // Stop everything the check started, and hear back only once it has stopped (or after a short grace),
    // so a caller that runs a few checks at a time can count on this one being over.
    stop.abort(e);
    await withDeadline(
      work.then(
        () => undefined,
        () => undefined,
      ),
      STOP_GRACE_MS,
    ).catch(() => undefined);
    throw e;
  }
  const out = toFactCheck(report);
  const problem = factCheckProblem(out, q);
  if (problem) throw new Error(`the fact check failed its own validation (${problem}); nothing is delivered`);
  // The keys this engine holds never leave in an answer, whatever shape they have.
  const encoded = JSON.stringify(out);
  for (const key of [cfg.cgKey, cfg.anthropicKey]) {
    if (key && key.length >= 8 && encoded.includes(key)) throw new Error("the fact check would have carried an API key; nothing is delivered");
  }
  return out;
}

/** sha256 of the canonical JSON encoding (object keys sorted at every level), as hex. The same bytes a Tessera order commits. */
export async function factCheckHash(fc: unknown): Promise<string> {
  const canonical = JSON.stringify(fc, (_k, x) =>
    isRecord(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x,
  );
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
