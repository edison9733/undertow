// End-to-end over recorded Coingecko responses: no network, same answer every time.
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeToken } from "../src/engine/analyze";
import { loadConfig } from "../src/engine/config";
import { scanPools } from "../src/engine/scan";
import { isSignature } from "../src/engine/solana";
import type { Report } from "../src/engine/types";

const config = loadConfig({ UNDERTOW_DATA: "replay", UNDERTOW_FIXTURES: path.join(process.cwd(), "fixtures", "recorded") } as unknown as NodeJS.ProcessEnv);
const SLOT = /\{([a-z0-9_.]+)\}/g;

function slotsIn(r: Report): string[] {
  const texts = [
    ...r.findings.flatMap((f) => [f.title, f.detail]),
    ...r.wallets.map((w) => w.summary),
    ...r.brief.sentences,
  ];
  return texts.flatMap((t) => [...t.matchAll(SLOT)].map((m) => m[1] ?? ""));
}

describe("replay of recorded Coingecko data", () => {
  for (const q of ["TRUMP", "2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM"]) {
    it(`checks ${q} end to end and every number in the text is a known fact`, async () => {
      const r = await analyzeToken(q, { config });
      expect(r.data.mode).toBe("replay");
      expect(r.data.recordedAt).toMatch(/^2026-/);
      expect(r.tape.trades).toBeGreaterThan(0);
      expect(r.tape.realShare + r.tape.botShare + r.tape.churnShare).toBeCloseTo(1, 6);
      expect(["Clear", "Caution", "Avoid"]).toContain(r.verdict.label);
      // grounding: every slot resolves, and no fact renders as NaN or undefined
      for (const id of slotsIn(r)) expect(r.facts, `missing fact {${id}}`).toHaveProperty(id);
      for (const f of Object.values(r.facts)) expect(f.display).not.toMatch(/NaN|undefined|Infinity/);
      // every finding states its rule, and trade evidence carries a real Solana signature
      for (const f of r.findings) {
        expect(f.rule.length).toBeGreaterThan(10);
        for (const e of f.evidence) if (e.kind === "trade") expect(isSignature(e.trade.tx)).toBe(true);
      }
      // the call log never contains a key
      expect(JSON.stringify(r.calls)).not.toMatch(/x-cg-pro-api-key|x_cg_pro_api_key|CG-[A-Za-z0-9]{10,}/);
      // replay never claims Solana checks it did not do
      expect(r.receipts).toEqual([]);
      expect(r.notes.join(" ")).toMatch(/recorded/i);
    });
  }

  it("gives the same verdict twice", async () => {
    const a = await analyzeToken("TRUMP", { config });
    const b = await analyzeToken("TRUMP", { config });
    expect(a.verdict).toEqual(b.verdict);
    expect(a.tape).toEqual(b.tape);
  });

  it("replays the home-page scan", async () => {
    const s = await scanPools({ limit: 8, config });
    expect(s.dataMode).toBe("replay");
    expect(s.rows.length).toBeGreaterThanOrEqual(5);
    for (const row of s.rows) expect(row.verdict).not.toBe("error");
  });

  it("says clearly when something is not in the recording", async () => {
    await expect(analyzeToken("NotARecordedTokenXyz", { config })).rejects.toThrow(/recorded data|No Solana pools/i);
  });
});
