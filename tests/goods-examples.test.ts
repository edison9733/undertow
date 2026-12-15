// The live examples on the Fact check page: what visitors get when a live refresh fails. The fact check
// itself is stubbed for live data (no network); the recorded one is the real replay.
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadConfig, type EngineConfig } from "../src/engine/config";
import type { FactCheck } from "../src/engine/fact-check";
import { checkGoods, getGoodsExamples, goodsExamplesSettled, goodsExamplesStandIn, LIVE_EXAMPLES_MS, LIVE_EXAMPLES_STALE_MS } from "../src/engine/goods-check";

const stub = vi.hoisted(() => ({ live: [] as FactCheck[], asked: 0 }));
vi.mock("../src/engine/fact-check", async (original) => {
  const real = await original<typeof import("../src/engine/fact-check")>();
  return {
    ...real,
    factCheck: async (token: string, opts: Parameters<typeof real.factCheck>[1]) => {
      if (opts?.config?.mode !== "live") return real.factCheck(token, opts);
      stub.asked++;
      const next = stub.live.shift();
      if (!next) throw new Error("offline");
      return next;
    },
  };
});

const fixturesDir = path.join(process.cwd(), "fixtures", "recorded");
const replay: EngineConfig = { ...loadConfig({} as NodeJS.ProcessEnv), mode: "replay", fixturesDir };
// Each test gets its own key, so what one keeps is not seen by the next.
const liveWith = (tail: string): EngineConfig => ({ ...replay, mode: "live", cgKey: "test-key-not-real", fixturesDir: `${fixturesDir}${path.sep}${tail}` });

let now = Date.now();
beforeEach(() => {
  stub.live = [];
  stub.asked = 0;
  vi.spyOn(Date, "now").mockImplementation(() => now);
});
afterEach(() => vi.restoreAllMocks());

const modeOf = (list: Array<{ deliverable: unknown }>) => (list[0]!.deliverable as FactCheck).sources.mode;
async function aLiveOne(): Promise<FactCheck> {
  const fc = structuredClone((await getGoodsExamples(replay))[0]!.deliverable as FactCheck);
  fc.sources.mode = "live";
  fc.sources.recordedAt = null;
  return fc;
}

describe("the live examples when a refresh fails", () => {
  it("keeps the last live ones, and tries live data again a minute later", async () => {
    const cfg = liveWith("./");
    stub.live = [await aLiveOne()];
    expect(modeOf(await getGoodsExamples(cfg))).toBe("live");
    expect(goodsExamplesStandIn(cfg)).toBe(false);
    expect(stub.asked).toBe(1);

    now += LIVE_EXAMPLES_MS + 1_000; // old enough to refresh in the background, and the refresh fails
    expect(modeOf(await getGoodsExamples(cfg))).toBe("live");
    await goodsExamplesSettled();
    expect(stub.asked).toBe(2);
    const after = await getGoodsExamples(cfg);
    expect(modeOf(after)).toBe("live");
    expect(after[0]!.note).toBeNull();
    expect(goodsExamplesStandIn(cfg)).toBe(false);

    now += LIVE_EXAMPLES_STALE_MS + 1_000; // past the stale limit, with live data still down
    expect(modeOf(await getGoodsExamples(cfg))).toBe("live");
    expect(goodsExamplesStandIn(cfg)).toBe(false);

    now += 61_000;
    stub.live = [await aLiveOne()];
    await getGoodsExamples(cfg);
    await goodsExamplesSettled();
    expect(stub.live).toHaveLength(0); // live data was asked again
  });

  it("with nothing live to keep, the recording stands in and says so, with its date", async () => {
    const cfg = liveWith("././");
    const list = await getGoodsExamples(cfg);
    expect(modeOf(list)).toBe("replay");
    expect(goodsExamplesStandIn(cfg)).toBe(true);
    expect(list[0]!.note).toMatch(/^Live data did not answer just now, so this one was recorded on 2 Dec 2026\.$/);
    expect(list[1]!.note).toMatch(/^We changed two numbers .* recorded on 2 Dec 2026\.$/);
    expect(list[2]!.note).toBeNull();
  });

  it("with no key, the recording is what was asked for: no such note, and nothing is standing in", async () => {
    const list = await getGoodsExamples(replay);
    expect(modeOf(list)).toBe("replay");
    expect(list[0]!.note).toBeNull();
    expect(goodsExamplesStandIn(replay)).toBe(false);
  });
});

describe("a check of recorded data", () => {
  it("gives the recording's date, and never says now or how long ago", async () => {
    const [example] = await getGoodsExamples(replay);
    const r = await checkGoods(example!.deliverable, { config: replay, sku: "token-check" });
    expect(r.verdict).toBe("holds");
    const text = r.claims.map((c) => c.text).join(" ");
    expect(text).toMatch(/Coingecko's price for TRUMP when recorded \(2 Dec 2026\) was/);
    expect(text).toMatch(/The goods were made on 2 Dec 2026\./);
    expect(text).toMatch(/re-read the recorded trades \(2 Dec 2026\)/);
    expect(text).not.toMatch(/\bnow\b|\bago\b/);
  });
});
