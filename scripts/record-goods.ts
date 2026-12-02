// Records real Coingecko responses for one trader check (a seller or buyer, src/engine/trader-check.ts)
// and writes down how the goods examples (GOODS_EXAMPLES in src/engine/goods-check.ts) come out on the
// recording they replay from, so the fact-check page, the server and the tests work without a key.
//   npm run record:goods
// Needs COINGECKO_API_KEY. Like `npm run record:pay`, this only adds fixtures: it never deletes or
// replaces any. Run it again after `npm run record`, which clears the folder.

import { promises as fs } from "node:fs";
import path from "node:path";
import { loadDotEnv } from "../src/lib/dotenv";

loadDotEnv();
process.env.UNDERTOW_DATA = "record";
const { loadConfig } = await import("../src/engine/config");
const { checkGoods, getGoodsExamples } = await import("../src/engine/goods-check");
const { checkTrader } = await import("../src/engine/trader-check");
const { short, usd } = await import("../src/engine/format");

/** A public wallet Undertow's recorded TRUMP report already shows (a proven trader). */
const TRADER_WALLET = "5g1mPDQMYUc7ic4DwaSGHkvgdykbFZsjiswR8eKfdn8E";

const cfg = loadConfig();
if (cfg.mode !== "record") {
  console.error("Set COINGECKO_API_KEY in .env first. Nothing was recorded.");
  process.exit(1);
}
await fs.mkdir(cfg.fixturesDir, { recursive: true });
const before = new Set((await fs.readdir(cfg.fixturesDir)).filter((f) => f.endsWith(".json")));
// The checks share requests with the full checks `npm run record` made (TRUMP's token, its trades).
// Keep those earlier recordings as they are, so a full report never mixes two moments.
const earlier = new Map<string, string>();
for (const f of before) earlier.set(f, await fs.readFile(path.join(cfg.fixturesDir, f), "utf8"));

const startedAt = new Date().toISOString();
const lines: string[] = [];
// The goods examples are made from the recorded TRUMP fact check, and checking them needs only the
// responses that fact check was made from (the token and its trades), so they are checked on the
// recording, not live: a delivery recorded days ago, checked against live prices, would drift.
const replay = { ...cfg, mode: "replay" as const };
const examples = (await getGoodsExamples(replay)).filter((x) => x.id === "as-delivered" || x.id === "two-changed");
if (examples.length < 2) console.warn("The recorded data has no TRUMP fact check, so the goods examples cannot replay. Run `npm run record` first.");
for (const ex of examples) {
  const r = await checkGoods(ex.deliverable, { sku: ex.sku, input: ex.input, config: replay });
  const off = r.claims.filter((c) => c.status !== "confirmed" && c.status !== "not-checked").map((c) => `${c.kind} ${c.status}`);
  lines.push(`- ${ex.label}: ${r.verdict}${off.length ? ` (${off.join(", ")})` : ""}`);
  console.log(`${ex.id}: ${r.verdict}, ${r.calls.length} calls`);
}
const t = await checkTrader(TRADER_WALLET, { party: "seller", config: cfg });
lines.push(`- Trader check of \`${short(TRADER_WALLET)}\`: ${t.found ? `holds ${usd(t.holdingsUsd)}, ${t.longTail.length} long-tail holdings checked` : "no mainnet history"}`);
console.log(`trader: ${t.found ? "found" : "not found"}, ${t.calls.length} calls`);

let restored = 0;
for (const [f, text] of earlier) {
  const p = path.join(cfg.fixturesDir, f);
  if ((await fs.readFile(p, "utf8").catch(() => null)) !== text) {
    await fs.writeFile(p, text);
    restored++;
  }
}
const after = (await fs.readdir(cfg.fixturesDir)).filter((f) => f.endsWith(".json"));
const added = after.filter((f) => !before.has(f)).length;
const section = [
  `## Goods and trader examples recorded ${startedAt}`,
  "",
  `Recorded with \`npm run record:goods\`, which adds responses and never deletes or replaces any (${added} new, ${after.length} in all; ${restored} shared with an earlier recording were kept as recorded then). Run it again after \`npm run record\`, which clears this folder.`,
  "The goods examples are built from the recorded TRUMP fact check and replay with the data it was made from; their verdicts on that recording are below. The trader check is recorded live. Solana RPC is not recorded: replays say transactions and the wallet's age were not checked.",
  "",
  ...lines,
  "",
].join("\n");

// Replace this section if it is there already, and keep everything else in the README as it is.
const readme = path.join(cfg.fixturesDir, "README.md");
const old = await fs.readFile(readme, "utf8").catch(() => "# Recorded Coingecko responses\n");
const kept = old.replace(/\n*## Goods and trader examples recorded[\s\S]*?(?=\n## |$)/, "").trimEnd();
await fs.writeFile(readme, `${kept}\n\n${section}`);
console.log(`saved ${added} new responses to ${cfg.fixturesDir}`);
