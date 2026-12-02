// Starts the Undertow MCP server over stdio, lists its tools and calls one, like an MCP client would.
//   npm run mcp:smoke -- [query]
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const query = process.argv[2] ?? "So11111111111111111111111111111111111111112";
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
const t0 = Date.now();
const res = await client.callTool({ name: "undertow_check_token", arguments: { query, depth: "quick" } });
const first = (res.content as Array<{ type: string; text?: string }>)[0];
const body = first?.text ?? "";
let summary = body.slice(0, 300);
try {
  const j = JSON.parse(body);
  summary = `${j.token.symbol}: verdict ${j.verdict}, real ${Math.round(j.volumeSplit.realShare * 100)}%, ${j.findings.length} findings, data ${j.data}`;
} catch {
  /* error text */
}
console.log(`undertow_check_token (${Date.now() - t0} ms):`, res.isError ? `ERROR ${body}` : summary);
await client.close();
