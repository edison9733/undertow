// Starts the Undertow MCP server over stdio, lists its tools and calls them, like an MCP client would.
//   npm run mcp:smoke -- [query]
// The payment check is called twice, on the long-tail example (recorded, so it replays without a key):
// once as a 402 body to pay, once as an asset and amount to be paid with. It exits 1 if that tool is missing or fails.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { LONG_TAIL_MINT, PAY_EXAMPLES } from "../src/engine/pay-check";

const query = process.argv[2] ?? "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN"; // TRUMP: in the recorded data, so it works without a key
const client = new Client({ name: "undertow-smoke", version: "0.1.0" });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["--import", "tsx", "src/mcp/server.ts"],
  env: { ...process.env } as Record<string, string>,
  stderr: "inherit",
});
await client.connect(transport);
const { tools } = await client.listTools();
console.log("tools:", tools.map((t) => t.name).join(", "));

const bodyOf = (res: Awaited<ReturnType<typeof client.callTool>>) => (res.content as Array<{ type: string; text?: string }>)[0]?.text ?? "";

let t0 = Date.now();
const res = await client.callTool({ name: "undertow_check_token", arguments: { query, depth: "quick" } });
const body = bodyOf(res);
let summary = body.slice(0, 300);
try {
  const j = JSON.parse(body);
  summary = `${j.token.symbol}: verdict ${j.verdict}, real ${Math.round(j.volumeSplit.realShare * 100)}%, ${j.findings.length} findings, data ${j.data}`;
} catch {
  /* error text */
}
console.log(`undertow_check_token (${Date.now() - t0} ms):`, res.isError ? `ERROR ${body}` : summary);

let failed = false;
if (!tools.some((t) => t.name === "undertow_check_payment")) {
  console.log("undertow_check_payment: MISSING from the tool list");
  failed = true;
} else {
  const ex = PAY_EXAMPLES.find((e) => e.input.asset === LONG_TAIL_MINT);
  if (!ex) throw new Error("PAY_EXAMPLES has no long-tail example");
  // An x402 v2 body, as a server would send it, for the same payment.
  const x402 = {
    x402Version: 2,
    resource: { url: "https://api.example.com/report", description: "One report" },
    accepts: [{ scheme: "exact", network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", amount: ex.input.amount, asset: ex.input.asset }],
  };
  const calls: Array<{ label: string; arguments: Record<string, unknown> }> = [
    { label: "as a 402, paying it", arguments: { x402, maxUsd: ex.input.maxUsd ?? undefined } },
    { label: "as asset and amount, being paid with it", arguments: { asset: ex.input.asset, amount: ex.input.amount, maxUsd: ex.input.maxUsd ?? undefined, role: ex.role } },
  ];
  for (const c of calls) {
    t0 = Date.now();
    const r = await client.callTool({ name: "undertow_check_payment", arguments: c.arguments });
    const b = bodyOf(r);
    let line = b.slice(0, 300);
    try {
      const j = JSON.parse(b);
      if (!["pay", "escrow", "block"].includes(j.decision) || !Array.isArray(j.reasons) || !j.attribution) throw new Error("no decision");
      const top = j.reasons.find((x: { level: string }) => x.level !== "ok") ?? j.reasons[0];
      line = `${j.value.asset.symbol ?? "?"} ${j.value.amount}: ${j.decision} (${j.reasons.length} reasons${top ? `, first ${top.rule} ${top.level}` : ""}), data ${j.data.slice(0, 40)}`;
    } catch {
      failed = true;
    }
    console.log(`undertow_check_payment ${c.label} (${Date.now() - t0} ms):`, r.isError ? `ERROR ${b}` : line);
    if (r.isError) failed = true;
  }
}
await client.close();
if (failed) process.exitCode = 1;
