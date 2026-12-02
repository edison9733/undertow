#!/usr/bin/env node
// Undertow as an MCP server (stdio), so any MCP client (Claude Code, Claude Desktop, Cursor, an agent
// framework) can ask "who is really trading this token?", "should I make this swap?" or "should I
// make this payment?" before acting.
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
import { checkPayment, parseX402, type PaymentCheck, type PaymentCheckInput } from "../engine/pay-check";
import { pct } from "../engine/format";
import { payAmount } from "../cli/render-pay";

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

const round = (x: number | null, places = 4) => (x === null ? null : Math.round(x * 10 ** places) / 10 ** places);

/** The compact view an agent reads: the decision first, then each reason with its rule and the calls behind it. */
function paymentView(c: PaymentCheck, x402: { options: number; index: number; notes: string[] } | null) {
  const cited = new Set(c.reasons.flatMap((r) => r.callIds));
  const a = c.asset;
  const r = c.recipient;
  return {
    decision: c.decision,
    advice: c.advice,
    decisionNote:
      "pay: no rule warns or blocks. escrow: a rule warns, so pay only through an escrow that releases the money on delivery (Tessera does this on Solana). block: a rule blocks. The rules (PAY-1 to PAY-12) are Undertow's own, not Coingecko fields. Not financial advice.",
    role: c.role,
    network: c.network,
    reasons: c.reasons.map((x) => ({ rule: x.rule, level: x.level, text: x.text, receipts: x.callIds })),
    value: {
      asset: { mint: a.mint, symbol: a.symbol, name: a.name, decimals: a.decimals, knownAs: a.known?.symbol ?? null, lookalikeOf: a.lookalikeOf },
      amount: c.amount.whole,
      atomic: c.amount.atomic,
      priceUsd: a.priceUsd,
      marketPriceUsd: a.marketPriceUsd,
      dexPriceUsd: a.dexPriceUsd,
      priceGap: round(a.priceGap),
      pegDeviation: round(a.pegDeviation),
      paperUsd: c.amount.paperUsd,
      exitUsd: c.amount.exitUsd,
      haircut: round(c.amount.haircut),
      maxUsd: c.amount.maxUsd,
      liquidityUsd: a.liquidityUsd,
      volume24hUsd: a.volume24hUsd,
      honeypot: a.honeypot,
      mintAuthority: a.mintAuthority,
      freezeAuthority: a.freezeAuthority,
    },
    volume: c.volume
      ? {
          verdict: c.volume.verdictLabel,
          realShare: round(c.volume.realShare, 3),
          trades: c.volume.trades,
          topFindings: c.volume.topFindings,
          fullReport: `Call undertow_check_token with ${a.mint} for the full report.`,
        }
      : null,
    recipient: r
      ? {
          address: r.address,
          checked: r.checked,
          firstSeenAt: r.firstSeenAt,
          transactions: r.moreThanLimit ? "more than 1,000" : r.signaturesSeen,
          funder: r.funder,
          recentTx: r.recentTx.map((t) => ({ at: t.at, link: t.url })),
          holdingsUsd: r.holdingsUsd,
          topHoldings: r.topHoldings,
          realizedPnlUsd: r.realizedPnlUsd,
          unrealizedPnlUsd: r.unrealizedPnlUsd,
          inThisTokensTrading: r.inTape,
          note: r.note,
        }
      : null,
    resource: c.resource,
    ...(x402 ? { x402 } : {}),
    receipts: c.calls.filter((x) => cited.has(x.id)).map((x) => ({ id: x.id, service: x.service, call: x.path, status: x.status, source: x.source })),
    data:
      c.dataMode === "replay"
        ? `Recorded Coingecko responses from ${c.recordedAt ?? "an earlier run"}. Jupiter and Solana are not called in replay mode, and a token missing from the recording reads as unknown.`
        : "Live",
    moves: c.moves,
    note: c.note,
    attribution: c.attribution,
  };
}

server.registerTool(
  "undertow_check_payment",
  {
    title: "Check a payment before paying or accepting it",
    description:
      "Call this before you pay an x402 402 Payment Required offer on Solana, and before you accept a token as payment (role payee). It checks that the asset is what it says (a token that calls itself USDC, USDT, PYUSD or SOL on another mint is blocked), values the amount in USD from Coingecko's aggregated price and the on-chain DEX price, checks a stablecoin's peg and your own limit (maxUsd), asks Jupiter what the amount sells for in USDC, checks who really trades a long-tail token, and looks at the recipient wallet (age, recent transactions, holdings, profit and loss). Returns pay, escrow or block with advice, and every reason with its rule (PAY-1 to PAY-12) and the call ids behind it. Pass the 402 body as x402, or asset with amount. It never holds keys, signs or pays. Takes a few seconds; up to 20 for a long-tail token.",
    inputSchema: {
      x402: z
        .union([z.string().max(200_000), z.record(z.string(), z.unknown())])
        .optional()
        .describe("The 402 response body (or one of its payment requirements), as a JSON object or string. Its Solana option gives the asset, amount, recipient and network"),
      index: z.number().int().min(0).max(49).optional().describe("Which Solana option of the 402 to check, counting from 0 (default 0)"),
      asset: z.string().max(64).optional().describe("Without x402: the mint the payment is in, or USDC, USDT, PYUSD or SOL for the issuer's own mint"),
      amount: z.string().max(40).optional().describe("Without x402: the amount in atomic units, as a 402 states it (400000 is 0.40 USDC)"),
      amountWhole: z.union([z.string().max(40), z.number().positive()]).optional().describe("Without x402: the amount in whole units (0.4 is 0.40 USDC). Only for USDC, USDT, PYUSD and SOL; other tokens need amount"),
      payTo: z.string().max(64).optional().describe("Without x402: the recipient wallet (payer: who you pay; payee: your own wallet, usually left out)"),
      network: z.string().max(64).optional().describe('Without x402: "solana", "solana-devnet" or a CAIP-2 id such as solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp'),
      maxUsd: z.number().min(0).optional().describe("Your own limit for this one payment, in USD. A payment worth more is blocked"),
      role: z.enum(["payer", "payee"]).optional().describe("payer (default): should I pay this? payee: should I accept this token as payment?"),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  async (args, extra) => {
    try {
      let input: PaymentCheckInput;
      let x402: { options: number; index: number; notes: string[] } | null = null;
      if (args.x402 !== undefined) {
        if (args.asset || args.amount || args.amountWhole !== undefined || args.payTo || args.network) {
          return fail("Give either x402, or asset with amount, not both: with x402 the asset, amount, recipient and network come from the 402.");
        }
        const parsed = parseX402(args.x402);
        if (parsed.error) return fail(parsed.error);
        const index = args.index ?? 0;
        const option = parsed.inputs[index];
        const n = parsed.inputs.length;
        if (!option) return fail(n === 1 ? "index must be 0: this 402 has one Solana payment option." : `index is from 0 to ${n - 1}: this 402 has ${n} Solana payment options.`);
        input = option;
        x402 = { options: parsed.inputs.length, index, notes: parsed.notes ?? [] };
      } else {
        if (!args.asset) return fail("Give the 402 body as x402, or the asset and its amount.");
        if (args.index !== undefined) return fail("index picks an option of a 402: use it with x402.");
        const resolved = payAmount(args.asset, { atomic: args.amount, whole: args.amountWhole });
        input = { ...resolved, payTo: args.payTo ?? null, network: args.network ?? null };
      }
      const c = await checkPayment({ ...input, maxUsd: args.maxUsd ?? null, role: args.role ?? "payer", signal: extra.signal });
      return text(paymentView(c, x402));
    } catch (e) {
      return fail(`Undertow could not check the payment: ${(e as Error).message}`);
    }
  },
);

await server.connect(new StdioServerTransport());
