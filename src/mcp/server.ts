#!/usr/bin/env node
// Undertow as an MCP server (stdio), so any MCP client (Claude Code, Claude Desktop, Cursor, an agent
// framework) can ask "who is really trading this token?" or "should I make this swap?" before acting.
//
//   claude mcp add undertow -- npm run -s --prefix /absolute/path/to/undertow mcp
//
// Nothing here writes to stdout except the MCP protocol itself.

import path from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { loadDotEnv } from "../lib/dotenv";
import { analyzeToken, NotFound } from "../engine/analyze";
import { agentView } from "../engine/agent-view";
import { guardSwap } from "../engine/guard";
import { scanPools } from "../engine/scan";
import { checkWallet } from "../engine/portfolio";
import { pct } from "../engine/format";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
loadDotEnv(root);
if (!process.env.UNDERTOW_FIXTURES) process.env.UNDERTOW_FIXTURES = path.join(root, "fixtures", "recorded");

const server = new McpServer({ name: "undertow", version: "0.1.0" });

const text = (obj: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(obj, null, 2) }] });
const fail = (msg: string) => ({ content: [{ type: "text" as const, text: msg }], isError: true });

server.registerTool(
  "undertow_check_token",
  {
    title: "Who is really trading this Solana token?",
    description:
      "Reads a Solana token's recent trades from the Coingecko on-chain API, sorts the wallets behind the volume (bots, round trips, real traders, proven traders, brand-new wallets), checks holders and sample receipts on Solana, and returns a verdict (Clear, Caution, Avoid) with the evidence. Use it before buying or recommending a long-tail Solana token. Accepts a mint address, a pool address or a ticker. Takes 10 to 20 seconds in full depth.",
    inputSchema: {
      query: z.string().min(1).max(64).describe("Token mint, pool address or ticker, e.g. a pump.fun mint"),
      depth: z.enum(["full", "quick"]).optional().describe("full (default): wallet histories and Solana receipt checks; quick: tape and holders only"),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  async ({ query, depth }) => {
    try {
      const r = await analyzeToken(query, { depth: depth ?? "full" });
      return text(agentView(r));
    } catch (e) {
      if (e instanceof NotFound) return fail(`${e.message}${e.candidates.length ? ` Candidates: ${e.candidates.map((c) => `${c.symbol} ${c.mint}`).join("; ")}` : ""}`);
      return fail(`Undertow could not check the token: ${(e as Error).message}`);
    }
  },
);

server.registerTool(
  "undertow_guard_swap",
  {
    title: "Check a swap before signing it",
    description:
      "Before an agent swaps on Solana, compare Jupiter's quote with Coingecko's on-chain prices and check who is trading the long-tail token. Returns allow, warn or block with reasons. It never builds, signs or sends a transaction.",
    inputSchema: {
      inputMint: z.string().describe("Mint of the token being sold, e.g. So11111111111111111111111111111111111111112 for SOL"),
      outputMint: z.string().describe("Mint of the token being bought"),
      amount: z.number().positive().describe("Amount of the input token, in whole units (0.5 means 0.5 SOL)"),
      slippageBps: z.number().int().min(1).max(5000).optional().describe("Slippage tolerance in basis points, default 100"),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  async (args) => {
    try {
      const g = await guardSwap(args);
      return text({
        decision: g.decision,
        reasons: g.reasons,
        quote: g.quote,
        coingeckoPrices: { [g.input.symbol]: g.input.priceUsd, [g.output.symbol]: g.output.priceUsd },
        fairOutAmount: g.fairOutAmount,
        deviation: g.deviation,
        checkedToken: g.checkedToken,
        note: g.note,
        attribution: "Prices: Coingecko API (on-chain). Quote: Jupiter. Decision rules are Undertow's own.",
      });
    } catch (e) {
      return fail(`Undertow could not check the swap: ${(e as Error).message}`);
    }
  },
);

server.registerTool(
  "undertow_scan",
  {
    title: "Scan trending and new Solana pools",
    description: "Checks the busiest trending and newly created Solana pools on Coingecko and returns each token's verdict and volume split, worst first.",
    inputSchema: { limit: z.number().int().min(1).max(12).optional().describe("How many tokens to check, default 6") },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  async ({ limit }) => {
    try {
      const s = await scanPools({ limit: limit ?? 6 });
      return text({
        scannedAt: s.scannedAt,
        tokens: s.rows.map((r) => ({ symbol: r.symbol, mint: r.mint, verdict: r.verdictLabel, realVolume: pct(r.realShare), bots: pct(r.botShare), roundTrips: pct(r.churnShare), volume24hUsd: Math.round(r.volume24hUsd), source: r.source, topFinding: r.topFinding })),
        attribution: "On-chain data powered by Coingecko API. Verdicts are Undertow's own.",
      });
    } catch (e) {
      return fail(`Scan failed: ${(e as Error).message}`);
    }
  },
);

server.registerTool(
  "undertow_wallet",
  {
    title: "Check a wallet's long-tail tokens",
    description: "Reads a Solana wallet's holdings from Coingecko and checks each long-tail token it holds.",
    inputSchema: { address: z.string().describe("Solana wallet address") },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  async ({ address }) => {
    try {
      const w = await checkWallet(address, { maxChecks: 6 });
      return text({ ...w, attribution: "Holdings and trades: Coingecko API (on-chain). Verdicts are Undertow's own." });
    } catch (e) {
      return fail(`Wallet check failed: ${(e as Error).message}`);
    }
  },
);

await server.connect(new StdioServerTransport());
