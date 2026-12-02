// Records real Coingecko responses for the payment check's examples (PAY_EXAMPLES in
// src/engine/pay-check.ts), so the pay page, the CLI and the tests replay them without a key.
//   npm run record:pay
// Needs COINGECKO_API_KEY. Unlike `npm run record`, this only adds fixtures: it never deletes any.
// Run it again after `npm run record`, which clears the folder.

import { promises as fs } from "node:fs";
import path from "node:path";
import { loadDotEnv } from "../src/lib/dotenv";

loadDotEnv();
process.env.UNDERTOW_DATA = "record";
const { loadConfig } = await import("../src/engine/config");
const { checkPayment, EXAMPLE_RECIPIENT, PAY_EXAMPLES } = await import("../src/engine/pay-check");
const { short, usd } = await import("../src/engine/format");

const cfg = loadConfig();
if (cfg.mode !== "record") {
  console.error("Set COINGECKO_API_KEY in .env first. Nothing was recorded.");
  process.exit(1);
}
if (!EXAMPLE_RECIPIENT) console.warn("EXAMPLE_RECIPIENT in src/engine/pay-check.ts is not set, so example 1 is recorded without a recipient.");
await fs.mkdir(cfg.fixturesDir, { recursive: true });
const before = new Set((await fs.readdir(cfg.fixturesDir)).filter((f) => f.endsWith(".json")));
// The examples share some requests with the full checks `npm run record` made (TRUMP's token, its
// trades). Keep those earlier recordings as they are, so a full report never mixes two moments.
const earlier = new Map<string, string>();
for (const f of before) earlier.set(f, await fs.readFile(path.join(cfg.fixturesDir, f), "utf8"));

const startedAt = new Date().toISOString();
const lines: string[] = [];
for (const ex of PAY_EXAMPLES) {
  const r = await checkPayment({ ...ex.input, role: ex.role, config: cfg });
  const flagged = r.reasons.filter((x) => x.level !== "ok").map((x) => `${x.rule} ${x.level}`);
  lines.push(
    `- ${ex.label}: ${r.asset.symbol ?? "?"} \`${ex.input.asset}\`, ${ex.role}, ${usd(r.amount.paperUsd)}${ex.input.payTo ? ` to \`${short(ex.input.payTo)}\`` : ""}: ${r.decision}${flagged.length ? ` (${flagged.join(", ")})` : ""}`,
  );
  console.log(`${ex.id}: ${r.decision}, ${r.calls.length} calls`);
}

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
  `## Payment-check examples recorded ${startedAt}`,
  "",
  `Recorded with \`npm run record:pay\`, which adds responses and never deletes or replaces any (${added} new, ${after.length} in all; ${restored} shared with an earlier recording were kept as recorded then). Run it again after \`npm run record\`, which clears this folder.`,
  "Jupiter exit quotes for these exact amounts are recorded too (files whose path starts with `jupiter:`). Solana RPC is not recorded: replays say the recipient's age and recent transactions were not checked.",
  "",
  ...lines,
  "",
].join("\n");

// Replace this section if it is there already, and keep everything else in the README as it is.
const readme = path.join(cfg.fixturesDir, "README.md");
const old = await fs.readFile(readme, "utf8").catch(() => "# Recorded Coingecko responses\n");
const kept = old.replace(/\n*## Payment-check examples recorded[\s\S]*?(?=\n## |$)/, "").trimEnd();
await fs.writeFile(readme, `${kept}\n\n${section}`);
console.log(`saved ${added} new responses to ${cfg.fixturesDir}`);
