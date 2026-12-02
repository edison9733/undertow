import { describe, expect, it } from "vitest";
import { validateSentences } from "../src/engine/brief";
import { renderSlots, slotParts, usd, pct } from "../src/engine/format";

const facts = { real_share: { display: "41%" }, volume: { display: "$43K" }, window: { display: "20 min" } };

describe("grounding check for the brief", () => {
  it("accepts sentences whose every value is a fact slot", () => {
    const v = validateSentences(["Of {volume} traded in the last {window}, {real_share} came from real traders."], facts);
    expect(v.ok).toBe(true);
  });

  it("rejects a number the writer typed itself", () => {
    const v = validateSentences(["Real traders made 41 percent of {volume}."], facts);
    expect(v).toEqual({ ok: false, why: "a number was written outside a fact slot" });
  });

  it("rejects $ and % outside slots", () => {
    expect(validateSentences(["Volume was huge, in $ terms {volume}."], facts).ok).toBe(false);
    expect(validateSentences(["{real_share}% is real."], facts).ok).toBe(false);
  });

  it("rejects slots that name no fact", () => {
    expect(validateSentences(["Bots made {bot_share} of it."], facts)).toEqual({ ok: false, why: "unknown fact {bot_share}" });
  });

  it("rejects empty, too many or malformed sentences", () => {
    expect(validateSentences([], facts).ok).toBe(false);
    expect(validateSentences(["a", "b", "c", "d", "e"], facts).ok).toBe(false);
    expect(validateSentences(["Broken {slot"], facts).ok).toBe(false);
    expect(validateSentences("not an array", facts).ok).toBe(false);
  });
});

describe("rendering facts", () => {
  it("fills slots with the fact's display text", () => {
    expect(renderSlots("Of {volume}, {real_share} was real.", facts)).toBe("Of $43K, 41% was real.");
    expect(renderSlots("{missing}", facts)).toBe("n/a");
  });

  it("splits text into plain and fact parts", () => {
    expect(slotParts("A {volume} B")).toEqual([{ text: "A " }, { fact: "volume" }, { text: " B" }]);
  });

  it("formats money and shares consistently", () => {
    expect(usd(43070)).toBe("$43.1K");
    expect(usd(-1500)).toBe("-$1.5K");
    expect(usd(0.004)).toBe("<$0.01");
    expect(usd(12_400_000)).toBe("$12.4M");
    expect(pct(0.413)).toBe("41%");
    expect(pct(0.004)).toBe("<1%");
  });
});
