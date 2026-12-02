// The fact check is what gets hashed, sold and judged, so its rules are tested the hard way:
// thousands of random splits, every malformed answer we can think of, and the recorded data end to end.
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeToken } from "../src/engine/analyze";
import { Coingecko } from "../src/engine/cg";
import { loadConfig, type EngineConfig } from "../src/engine/config";
import { Run } from "../src/engine/run";
import { summarizeTape } from "../src/engine/tape";
import {
  FACT_CHECK_ATTRIBUTION,
  FACT_CHECK_KIND,
  FactCheckTimeout,
  factCheck,
  factCheckHash,
  factCheckProblem,
  factCheckQueryProblem,
  shareBps,
  toFactCheck,
  withDeadline,
  type FactCheck,
} from "../src/engine/fact-check";

const config = loadConfig({ UNDERTOW_DATA: "replay", UNDERTOW_FIXTURES: path.join(process.cwd(), "fixtures", "recorded") } as unknown as NodeJS.ProcessEnv);
const CLAUDIA = "2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM";
const WALLET = "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN";
/** A well-formed (made-up) Solana signature: 87 base58 characters. */
const sig = (n: number) => `${"1".repeat(80)}${n}${"A".repeat(6)}`;
const receipt = (n: number, status = "match", side = "buy") => ({ tx: sig(n), wallet: WALLET, side, status });

/** A small seeded generator, so a failure can be reproduced. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe("shareBps: three shares that always add up", () => {
  it("adds up to exactly 10000 for 20,000 random splits, and never goes negative", () => {
    const r = rng(42);
    for (let i = 0; i < 20_000; i++) {
      const scale = 10 ** Math.floor(r() * 12 - 4);
      const parts: [number, number, number] = [r() * scale, r() < 0.2 ? 0 : r() * scale, r() < 0.2 ? 0 : r() * scale];
      const out = shareBps(...parts);
      const sum = out[0] + out[1] + out[2];
      const total = parts[0] + parts[1] + parts[2];
      expect(sum, `parts ${parts}`).toBe(total > 0 ? 10_000 : 0);
      const idx = [0, 1, 2] as const;
      for (const k of idx) {
        expect(Number.isInteger(out[k])).toBe(true);
        expect(out[k]).toBeGreaterThanOrEqual(0);
        // never more than one basis point away from the exact share
        if (total > 0) expect(Math.abs(out[k] - (parts[k] / total) * 10_000)).toBeLessThan(1);
      }
      // a larger part never gets a smaller share
      for (const a of idx) for (const b of idx) if (parts[a] > parts[b]) expect(out[a]).toBeGreaterThanOrEqual(out[b]);
    }
  });

  it("handles nothing, one part, ties, and values that are not numbers", () => {
    expect(shareBps(0, 0, 0)).toEqual([0, 0, 0]);
    expect(shareBps(5, 0, 0)).toEqual([10_000, 0, 0]);
    expect(shareBps(0, 0, 0.000001)).toEqual([0, 0, 10_000]);
    expect(shareBps(1, 1, 1)).toEqual([3334, 3333, 3333]);
    expect(shareBps(1, 1, 0)).toEqual([5000, 5000, 0]);
    expect(shareBps(NaN, 2, 2)).toEqual([0, 5000, 5000]);
    expect(shareBps(-3, 1, Infinity)).toEqual([0, 10_000, 0]);
    expect(shareBps(Number.MAX_VALUE, Number.MAX_VALUE, 0)).toEqual([5000, 5000, 0]); // a total that would overflow still splits correctly
    expect(shareBps(Number.MIN_VALUE, 0, 0)).toEqual([10_000, 0, 0]);
    expect(shareBps(1e-320, 1e300, 0)).toEqual([0, 10_000, 0]);
    expect(shareBps(1e300, 1e300, 1e300)).toEqual([3334, 3333, 3333]);
  });
});

describe("factCheckQueryProblem: what may be asked", () => {
  it("accepts mints, pool addresses and tickers", () => {
    for (const q of ["TRUMP", "$TRUMP", " trump ", "BRK.Bx", "a", "USDC-2", "pump_fun", CLAUDIA, "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN"]) {
      expect(factCheckQueryProblem(q), q).toBeUndefined();
    }
  });
  it("refuses everything that is not a token", () => {
    const bad: unknown[] = ["", "   ", "a b", "../etc/passwd", "a/b", "a?b=c", "a#b", "a%20b", "<script>", "💥", "$", "$$A", ".hidden", "-flag", "x".repeat(65), "a\nb", "a\u0000b", 5, null, undefined, {}, ["TRUMP"], true];
    for (const q of bad) expect(factCheckQueryProblem(q), JSON.stringify(q)).toBeTypeOf("string");
  });
});

describe("a fact check from the recorded Coingecko data", () => {
  for (const q of ["TRUMP", CLAUDIA]) {
    it(`${q}: is complete, consistent and passes its own validation`, async () => {
      const fc = await factCheck(q, { config });
      expect(factCheckProblem(fc, q)).toBeUndefined();
      expect(fc.kind).toBe(FACT_CHECK_KIND);
      expect(fc.query).toBe(q);
      expect(fc.sources.mode).toBe("replay");
      expect(fc.sources.recordedAt).toMatch(/^2026-/);
      expect(fc.sources.coingeckoCalls).toBeGreaterThan(5);
      expect(fc.sources.calls.length).toBe(fc.sources.coingeckoCalls + fc.sources.solanaRpcCalls);
      expect(fc.receipts).toEqual({ checked: 0, matched: 0, mismatched: 0, unavailable: 0, trades: [] }); // recorded data never claims a Solana check
      expect(Date.parse(fc.volume.from)).toBeLessThanOrEqual(Date.parse(fc.volume.to));
      expect(fc.volume.realBps + fc.volume.botBps + fc.volume.roundTripBps).toBe(10_000);
      expect(fc.volume.trades).toBeGreaterThan(0);
      expect(fc.findings.length).toBeGreaterThan(0);
      expect(fc.verdict.reasons.length).toBeGreaterThan(0);
      for (const reason of fc.verdict.reasons) expect(fc.findings.map((f) => f.title)).toContain(reason);
      expect(fc.attribution).toBe(FACT_CHECK_ATTRIBUTION);
      // every number is whole or text: nothing that could encode differently elsewhere
      JSON.stringify(fc, (_k, v) => {
        if (typeof v === "number") expect(Number.isSafeInteger(v), `${_k} = ${v}`).toBe(true);
        return v;
      });
      expect(JSON.stringify(fc)).not.toMatch(/CG-[A-Za-z0-9]{10,}|api[-_]key/i);
    });
  }

  it("hashes the same after a trip through JSON and with its keys in any order", async () => {
    const fc = await factCheck("TRUMP", { config });
    const h = await factCheckHash(fc);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(await factCheckHash(JSON.parse(JSON.stringify(fc)))).toBe(h);
    const reversed = Object.fromEntries(Object.entries(fc).reverse());
    expect(await factCheckHash(reversed)).toBe(h);
    // and any change to the answer changes the hash
    expect(await factCheckHash({ ...fc, verdict: { ...fc.verdict, level: "clear" } })).not.toBe(h);
    expect(await factCheckHash({ ...fc, volume: { ...fc.volume, realBps: fc.volume.realBps + 1 } })).not.toBe(h);
  });

  it("gives the same answer twice, apart from the time it was made", async () => {
    const a = await factCheck("TRUMP", { config });
    const b = await factCheck("TRUMP", { config });
    expect({ ...a, checkedAt: "" }).toEqual({ ...b, checkedAt: "" });
  });

  it("throws for a token it has no data for, and for a query that is not a token", async () => {
    await expect(factCheck("NotARecordedTokenXyz", { config })).rejects.toThrow(/recorded data|No Solana pools/i);
    await expect(factCheck("a b", { config })).rejects.toThrow(/letters, digits/);
    await expect(factCheck("", { config })).rejects.toThrow(/empty/);
  });

  it("refuses to state a number no fact stands behind", async () => {
    const report = await analyzeToken("TRUMP", { config, brief: false, trace: false, verify: false });
    expect(() => toFactCheck(report)).not.toThrow();
    const first = report.findings[0]!;
    const ungrounded = { ...report, findings: [{ ...first, title: "{made_up_number} of the volume is fine" }, ...report.findings.slice(1)] };
    expect(() => toFactCheck(ungrounded)).toThrow(/made_up_number.*never established/);
    const broken = { ...report, facts: { ...report.facts, real_share: { ...report.facts.real_share!, value: NaN } } };
    expect(() => toFactCheck(broken)).toThrow(/did not compute/);
    const proto = { ...report, brief: { ...report.brief, sentences: ["{constructor} traders"] } };
    expect(() => toFactCheck(proto)).toThrow(/never established/);
  });
});

describe("factCheckProblem: every way an answer can be wrong", () => {
  type Mutable = Record<string, any>;
  const cases: Array<[string, (f: Mutable) => unknown, RegExp]> = [
    ["not an object", () => "TRUMP is fine", /not an object/],
    ["an array", () => [], /not an object/],
    ["null", () => null, /not an object/],
    ["another kind", (f) => ({ ...f, kind: "something-else" }), /kind/],
    ["another version", (f) => ({ ...f, version: 2 }), /version/],
    ["a different query", (f) => ({ ...f, query: "BONK" }), /different query/],
    ["a query that is not a token", (f) => ({ ...f, query: "a b" }), /query/],
    ["no time", (f) => ({ ...f, checkedAt: "yesterday-ish" }), /checkedAt/],
    ["a mint that is not an address", (f) => ({ ...f, token: { ...f.token, mint: "0xabc" } }), /mint/],
    ["no symbol", (f) => ({ ...f, token: { ...f.token, symbol: undefined } }), /symbol/],
    ["an unknown verdict", (f) => ({ ...f, verdict: { ...f.verdict, level: "buy" } }), /verdict\.level/],
    ["a label that contradicts the level", (f) => ({ ...f, verdict: { ...f.verdict, label: "Clear" } }), /label/],
    ["reasons that are not text", (f) => ({ ...f, verdict: { ...f.verdict, reasons: [1, 2] } }), /reasons/],
    ["shares that add up to 9999", (f) => ({ ...f, volume: { ...f.volume, realBps: f.volume.realBps - 1 } }), /add up/],
    ["a fractional share", (f) => ({ ...f, volume: { ...f.volume, realBps: f.volume.realBps + 0.5, botBps: f.volume.botBps - 0.5 } }), /basis points/],
    ["a negative share", (f) => ({ ...f, volume: { ...f.volume, realBps: -1, botBps: f.volume.botBps + f.volume.realBps + 1 } }), /basis points/],
    ["a share over 100%", (f) => ({ ...f, volume: { ...f.volume, realBps: 10_001, botBps: 0, roundTripBps: 0 } }), /basis points/],
    ["a share as text", (f) => ({ ...f, volume: { ...f.volume, realBps: "2353" } }), /basis points/],
    ["volume with no trades", (f) => ({ ...f, volume: { ...f.volume, trades: 0 } }), /no trades/],
    ["more wallets than trades", (f) => ({ ...f, volume: { ...f.volume, wallets: f.volume.trades + 1 } }), /wallets/],
    ["volume but no shares", (f) => ({ ...f, volume: { ...f.volume, realBps: 0, botBps: 0, roundTripBps: 0 } }), /no share/],
    ["a trade count with a fraction", (f) => ({ ...f, volume: { ...f.volume, trades: 12.5 } }), /whole number/],
    ["an unknown coverage", (f) => ({ ...f, volume: { ...f.volume, coverage: "everything" } }), /coverage/],
    ["a price that is not a number", (f) => ({ ...f, market: { ...f.market, priceUsd: "cheap" } }), /price/],
    ["a negative price", (f) => ({ ...f, market: { ...f.market, priceUsd: "-1" } }), /price/],
    ["fractional dollars", (f) => ({ ...f, market: { ...f.market, liquidityUsd: 10.5 } }), /liquidityUsd/],
    ["a GT score over 100", (f) => ({ ...f, safety: { ...f.safety, gtScore: 101 } }), /gtScore/],
    ["a finding with no rule", (f) => ({ ...f, findings: [{ ...f.findings[0], rule: "" }, ...f.findings.slice(1)] }), /rule/],
    ["a finding with an unknown severity", (f) => ({ ...f, findings: [{ ...f.findings[0], severity: "scary" }] }), /severity/],
    ["a finding with an unfilled number", (f) => ({ ...f, findings: [{ ...f.findings[0], title: "{real_share} is real" }] }), /never filled in/],
    ["Clear next to a high-severity finding", (f) => ({ ...f, verdict: { ...f.verdict, level: "clear", label: "Clear" }, findings: [{ ...f.findings[0], severity: "high" }] }), /Clear while/],
    ["Avoid with nothing to explain it", (f) => ({ ...f, verdict: { ...f.verdict, level: "avoid", label: "Avoid" }, findings: [] }), /Avoid with no finding/],
    ["too many findings", (f) => ({ ...f, findings: Array.from({ length: 41 }, () => f.findings[0]) }), /findings|larger/],
    ["receipt counts that do not add up", (f) => ({ ...f, receipts: { checked: 5, matched: 5, mismatched: 1, unavailable: 0, trades: [] } }), /receipt counts/],
    ["receipts with no list", (f) => ({ ...f, receipts: { checked: 0, matched: 0, mismatched: 0, unavailable: 0 } }), /receipts\.trades/],
    [
      "recorded data claiming Solana receipts",
      (f) => ({ ...f, receipts: { checked: 5, matched: 5, mismatched: 0, unavailable: 0, trades: [1, 2, 3, 4, 5].map((n) => receipt(n)) } }),
      /recorded data cannot claim/,
    ],
    ["counts that do not match the receipts listed", (f) => ({ ...f, receipts: { checked: 1, matched: 1, mismatched: 0, unavailable: 0, trades: [receipt(1, "mismatch")] } }), /do not match the receipts/],
    ["a receipt that is not a signature", (f) => ({ ...f, receipts: { checked: 1, matched: 1, mismatched: 0, unavailable: 0, trades: [{ ...receipt(1), tx: "0xabc" }] } }), /receipt is malformed/],
    ["a receipt for a wallet that is not an address", (f) => ({ ...f, receipts: { checked: 1, matched: 1, mismatched: 0, unavailable: 0, trades: [{ ...receipt(1), wallet: "me" }] } }), /receipt is malformed/],
    ["a receipt with no side", (f) => ({ ...f, receipts: { checked: 1, matched: 1, mismatched: 0, unavailable: 0, trades: [receipt(1, "match", "hold")] } }), /no side/],
    ["a receipt with an unknown status", (f) => ({ ...f, receipts: { checked: 1, matched: 1, mismatched: 0, unavailable: 0, trades: [receipt(1, "fine")] } }), /unknown status/],
    ["a receipt status from the prototype", (f) => ({ ...f, receipts: { checked: 1, matched: 1, mismatched: 0, unavailable: 0, trades: [receipt(1, "toString")] } }), /unknown status/],
    ["a receipt listed twice", (f) => ({ ...f, receipts: { checked: 2, matched: 2, mismatched: 0, unavailable: 0, trades: [receipt(1), receipt(1)] } }), /listed twice/],
    ["too many receipts", (f) => ({ ...f, receipts: { checked: 21, matched: 21, mismatched: 0, unavailable: 0, trades: Array.from({ length: 21 }, (_, n) => receipt(n)) } }), /receipts\.trades/],
    ["no trades but a time window", (f) => ({ ...f, volume: { ...f.volume, realBps: 0, botBps: 0, roundTripBps: 0, trades: 0, wallets: 0, volumeUsd: 0, minutes: 0 } }), /time window/],
    ["a window that runs backwards", (f) => ({ ...f, volume: { ...f.volume, from: f.volume.to, to: "2020-01-01T00:00:00.000Z" } }), /not a time window/],
    ["a window that is not a time", (f) => ({ ...f, volume: { ...f.volume, from: "this morning" } }), /not a time window/],
    ["an Anthropic key in the summary", (f) => ({ ...f, summary: ["sk", "ant", "api03", "abcdefghijkl"].join("-") }), /API key/], // a made-up key shape, built at run time so scanners never see a key-like string
    ["recorded data with no date", (f) => ({ ...f, sources: { ...f.sources, recordedAt: null } }), /when it was recorded/],
    ["an unknown data mode", (f) => ({ ...f, sources: { ...f.sources, mode: "guess" } }), /mode/],
    ["no Coingecko call behind it", (f) => ({ ...f, sources: { ...f.sources, coingeckoCalls: 0 } }), /no Coingecko call/],
    ["a call to an unknown service", (f) => ({ ...f, sources: { ...f.sources, calls: [{ ...f.sources.calls[0], service: "my-memory" }] } }), /unknown service/],
    ["an API key in a call path", (f) => ({ ...f, sources: { ...f.sources, calls: [{ ...f.sources.calls[0], path: "/x?x_cg_pro_api_key=CG-abcdefghijklmnop" }] } }), /API key/],
    ["no attribution", (f) => ({ ...f, attribution: "data from somewhere" }), /attribution/],
    ["no note that the verdict is ours", (f) => ({ ...f, note: "" }), /note/],
    ["far too large", (f) => ({ ...f, summary: "x".repeat(70_000) }), /larger/],
    ["something JSON cannot carry", (f) => ({ ...f, extra: 10n }), /encoded/],
  ];

  it("accepts the real answer and names what is wrong with each of the others", async () => {
    const fc = (await factCheck("TRUMP", { config })) as FactCheck;
    expect(factCheckProblem(fc, "TRUMP")).toBeUndefined();
    expect(factCheckProblem(fc)).toBeUndefined();
    expect(factCheckProblem(fc, " TRUMP ")).toBeUndefined(); // the query is compared trimmed
    for (const [name, mutate, expected] of cases) {
      const bad = mutate(structuredClone(fc) as unknown as Mutable);
      const problem = factCheckProblem(bad, "TRUMP");
      expect(problem, name).toBeTypeOf("string");
      expect(problem, name).toMatch(expected);
    }
  });

  it("accepts an honest 'nothing traded' answer, and a cycle does not crash it", async () => {
    const fc = (await factCheck("TRUMP", { config })) as FactCheck;
    const quiet = { ...fc, volume: { ...fc.volume, realBps: 0, botBps: 0, roundTripBps: 0, trades: 0, wallets: 0, volumeUsd: 0, minutes: 0, from: "", to: "" } };
    expect(factCheckProblem(quiet, "TRUMP")).toBeUndefined();
    const loop: Record<string, unknown> = { ...fc };
    loop.self = loop;
    expect(factCheckProblem(loop, "TRUMP")).toMatch(/encoded/);
  });
});

describe("factCheckProblem: what an honest answer may contain", () => {
  it("accepts live data with its receipts listed, and a token whose name merely contains CG-", async () => {
    const fc = (await factCheck("TRUMP", { config })) as FactCheck;
    const live = {
      ...fc,
      sources: { ...fc.sources, mode: "live", recordedAt: null },
      receipts: { checked: 3, matched: 1, mismatched: 1, unavailable: 1, trades: [receipt(1, "match"), receipt(2, "mismatch", "sell"), receipt(3, "unavailable")] },
    };
    expect(factCheckProblem(live, "TRUMP")).toBeUndefined();
    const named = { ...fc, token: { ...fc.token, name: "MOON-CG-COMMUNITYTOKEN" } };
    expect(factCheckProblem(named, "TRUMP")).toBeUndefined();
  });
});

describe("an empty trade tape", () => {
  it("has no time window, never 1970", () => {
    const { summary } = summarizeTape([], { pagesRead: 1, reachedEnd: true, samples: [] });
    expect(summary.trades).toBe(0);
    expect(summary.from).toBe("");
    expect(summary.to).toBe("");
  });
});

/** A live config pointed at nowhere: every request goes through the fetch the test puts in place. */
const liveConfig: EngineConfig = { ...config, mode: "live", cgKey: "test-key-not-real", cgBase: "https://coingecko.invalid/api/v3", rpcUrl: "https://rpc.invalid" };

describe("stopping a check", () => {
  it("stops every request it started when the deadline passes, and starts none after", async () => {
    const real = globalThis.fetch;
    let started = 0;
    let open = 0;
    globalThis.fetch = ((_url: string, init?: RequestInit) => {
      started += 1;
      open += 1;
      return new Promise<Response>((_, reject) => {
        // a server that never answers: only an abort ends the request
        init?.signal?.addEventListener("abort", () => {
          open -= 1;
          reject(new DOMException("aborted", "AbortError"));
        });
      });
    }) as typeof fetch;
    try {
      const t0 = Date.now();
      await expect(factCheck("HANGING", { config: liveConfig, timeoutMs: 1000 })).rejects.toBeInstanceOf(FactCheckTimeout);
      const took = Date.now() - t0;
      expect(took).toBeGreaterThanOrEqual(1000);
      expect(took).toBeLessThan(4000);
      expect(started).toBeGreaterThan(0);
      expect(open).toBe(0); // nothing left running behind the refund
      const after = started;
      await new Promise((r) => setTimeout(r, 1500));
      expect(started).toBe(after); // and no retry started later
    } finally {
      globalThis.fetch = real;
    }
  });

  it("does not start at all when it was stopped before it began", async () => {
    const real = globalThis.fetch;
    let started = 0;
    globalThis.fetch = (() => {
      started += 1;
      return Promise.reject(new Error("should not be called"));
    }) as typeof fetch;
    try {
      const stop = new AbortController();
      stop.abort(new Error("gave up"));
      await expect(analyzeToken("TRUMP", { config: liveConfig, signal: stop.signal })).rejects.toThrow("gave up");
      expect(started).toBe(0);
    } finally {
      globalThis.fetch = real;
    }
  });
});

describe("the Coingecko client's connection limit", () => {
  it("never has more than 8 requests in flight, however requests arrive", async () => {
    const real = globalThis.fetch;
    let open = 0;
    let most = 0;
    const r = rng(7);
    globalThis.fetch = (() => {
      open += 1;
      most = Math.max(most, open);
      return new Promise<Response>((resolve) =>
        setTimeout(() => {
          open -= 1;
          resolve(new Response(JSON.stringify({ data: [] }), { status: 200 }));
        }, Math.floor(r() * 4)),
      );
    }) as typeof fetch;
    try {
      const cg = new Coingecko(liveConfig, new Run());
      const jobs: Promise<unknown>[] = [];
      for (let i = 0; i < 60; i++) {
        // some arrive together, some a moment later, so new requests land while slots change hands
        if (i % 7 === 0) await new Promise((res) => setTimeout(res, 0));
        jobs.push(cg.get(`/limit-test/${i}`));
      }
      await Promise.all(jobs);
      expect(most).toBeLessThanOrEqual(8);
      expect(most).toBeGreaterThan(1);
    } finally {
      globalThis.fetch = real;
    }
  });
});

describe("withDeadline", () => {
  it("returns work that finishes in time and leaves no timer behind", async () => {
    await expect(withDeadline(Promise.resolve(7), 1000)).resolves.toBe(7);
    await expect(withDeadline(Promise.reject(new Error("boom")), 1000)).rejects.toThrow("boom");
  });
  it("gives up on work that hangs, and is not upset when it fails later", async () => {
    let fail: (e: Error) => void = () => undefined;
    const hanging = new Promise<number>((_, reject) => {
      fail = reject;
    });
    const t0 = Date.now();
    await expect(withDeadline(hanging, 30)).rejects.toBeInstanceOf(FactCheckTimeout);
    expect(Date.now() - t0).toBeLessThan(1000);
    fail(new Error("late failure")); // must not surface as an unhandled rejection
    await new Promise((r) => setTimeout(r, 10));
  });
});
