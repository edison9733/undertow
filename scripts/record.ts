// Records real Coingecko responses into fixtures/recorded, so Undertow can run (clearly labelled as
// recorded data) for anyone without an API key, and so the tests are repeatable.
//   npm run record
// Needs COINGECKO_API_KEY. Records: the home-page scan (8 tokens, quick) and full checks of the
// tokens named below (default: TRUMP and CLAUDIA).

import { promises as fs } from "node:fs";
import path from "node:path";
import { loadDotEnv } from "../src/lib/dotenv";

loadDotEnv();
process.env.UNDERTOW_DATA = "record";
const { loadConfig } = await import("../src/engine/config");
const { scanPools } = await import("../src/engine/scan");
const { analyzeToken } = await import("../src/engine/analyze");

const cfg = loadConfig();
if (cfg.mode !== "record") {
  console.error("Set COINGECKO_API_KEY in .env first.");
  process.exit(1);
}
const queries = process.argv.slice(2).length ? process.argv.slice(2) : ["TRUMP", "2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM"];
await fs.rm(cfg.fixturesDir, { recursive: true, force: true });
await fs.mkdir(cfg.fixturesDir, { recursive: true });

const startedAt = new Date().toISOString();
const scan = await scanPools({ limit: 8, config: cfg });
console.log(`scan: ${scan.rows.map((r) => `${r.symbol} ${r.verdictLabel}`).join(", ")}`);
const checked: string[] = [];
for (const q of queries) {
  const r = await analyzeToken(q, { depth: "full", config: cfg, trace: false, verify: false, brief: false });
  checked.push(`- \`${q}\`: ${r.token.name} (${r.token.symbol}), mint \`${r.token.mint}\`, verdict ${r.verdict.label}, ${r.tape.trades} trades`);
  console.log(`check ${q}: ${r.token.symbol} ${r.verdict.label}`);
}
const files = (await fs.readdir(cfg.fixturesDir)).filter((f) => f.endsWith(".json"));
await fs.writeFile(
  path.join(cfg.fixturesDir, "README.md"),
  [
    "# Recorded Coingecko responses",
    "",
    `Recorded ${startedAt} with \`npm run record\`. ${files.length} responses from the Coingecko API (on-chain endpoints for Solana).`,
    "",
    "Undertow replays these when no `COINGECKO_API_KEY` is set, and the app and CLI label every screen as recorded data with this date.",
    "They are kept small and only so a judge can run the project without a key. On-chain data powered by Coingecko API: https://www.coingecko.com/en/api/",
    "",
    "Full checks recorded:",
    ...checked,
    "",
    `Home-page scan recorded: ${scan.rows.map((r) => `${r.symbol} (\`${r.mint}\`)`).join(", ")}.`,
    "",
  ].join("\n"),
);
console.log(`saved ${files.length} responses to ${cfg.fixturesDir}`);
