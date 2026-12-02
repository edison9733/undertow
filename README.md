# Undertow

**Volume lies. Wallets don't.**

Undertow is an AI agent that shows who is really trading a Solana token: bots, wallets buying and selling back, brand-new wallets, market makers or real traders. Every number comes with a receipt, a Solana transaction you can open, and Undertow re-reads sample trades from Solana itself to confirm them.

Built for **Long Tail: a Coingecko API Hackathon on Solana** (AI Agents track), 1 to 15 December 2026.

- Live app: _link added after deploy_
- Demo video (2:04): [`docs/demo/undertow-demo.mp4`](docs/demo/undertow-demo.mp4), with [captions](docs/demo/undertow-demo.srt) and the [narration script](docs/demo/undertow-demo-narration.txt). _Hosted link added after upload._
- Three ways in: the **website**, the **terminal**, and an **MCP server** that other AI agents call before they trade.

![The live scan: trending and new Solana pools, worst first, with how much of each token's volume is real](docs/screenshots/home.png)

![A token report: the verdict and the real-volume split, read from trades sampled across the day](docs/screenshots/report.png)

![The grounded brief, and findings that state their rule and show their receipts](docs/screenshots/evidence.png)

![Receipts on Solana: each sample trade re-read from mainnet and compared with Coingecko's row](docs/screenshots/receipts.png)

_Screenshots from the live app on 2 Dec 2026. On-chain data powered by Coingecko API._

---

## Why

A long-tail token's 24-hour volume is the first number everyone looks at, and the easiest one to fake. Bots trade with themselves, wallets buy and sell back in the same block, dust trades pad the trade count, and a handful of fresh wallets can make a token look busy. Screeners rank by that volume. AI trading agents read it too.

Undertow reads the trades behind the volume, wallet by wallet, and tells you how much of it is real.

## What it does

For any Solana token (mint, pool address or ticker), the agent runs these steps and shows each one as it works:

1. **Reads the trade tape** from the Coingecko on-chain API: the latest 300 swaps, plus three 30-minute samples from 6, 12 and 18 hours earlier, so a busy token is judged across the day and not on its last few minutes. That is up to 1,200 swaps, each with wallet, side, USD value, time, block and transaction signature. A quiet token's whole day fits in one read.
2. **Sorts every wallet** by how it trades in that window:
   - **Bot:** 10+ trades a median of 6 s apart or less, or 5+ trades under $1.
   - **Round trips:** bought and sold in the same block, or bought and sold back with net flow under 20% of what it traded.
   - **Real trader:** everyone else. It picked a side.

   The result is the headline number, **real volume**: the share of volume from real traders.
3. **Looks up each big wallet's history** with Coingecko's wallet PnL. This separates **proven traders** (profitable over 20 to 499 tokens), **brand-new wallets** (3 tokens or fewer, ever) and **market makers** (500+ tokens, or 50M USD+ realised).
4. **Checks the holders**: top-10 share, the developer's share, holders that **never bought on a DEX** (team, insider or sniper bundles), the 7-day holder trend, and liquidity pulled in the last 24 hours.
5. **Traces new wallets on Solana**: when each first appeared, and **which wallet funded it**. Several "different" buyers funded by one wallet are one trader.
6. **Checks receipts on Solana**: re-reads sample trades from Solana mainnet and confirms the signer, the block time and the token balance change match Coingecko's rows.
7. **Decides and writes a brief**: a verdict (Clear, Caution or Avoid), findings that each state their rule and carry their evidence, and a 3 or 4 sentence brief.

It also runs **on its own**:

- **Scan** checks the trending and newly created Solana pools.
- **Watch** repeats the scan on a timer, keeps state between runs, and only speaks (in the terminal or to a Discord or Slack webhook) when a verdict changes or a new token appears.
- **Guard** lets another agent ask "should I make this swap?" before signing. It compares a Jupiter quote with Coingecko's on-chain prices, runs a check on the long-tail token, and answers allow, warn or block. **It never builds, signs or sends a transaction.**

## Grounded by construction

The AI Agents track asks whether an agent's answers are grounded in data. Undertow's answer is that the writer never types a number:

- Every number the app shows is a **fact** with an origin (a Coingecko call, a Solana RPC call or a formula) and its basis. Click any number in the brief to see where it came from.
- The brief is written with **slots** like `{real_share}`, never digits. Code fills each slot from the facts.
- A validator rejects any draft that contains a digit, a `$` or a `%` outside a slot, or a slot that names no fact. The fixed template is used instead.
- With `ANTHROPIC_API_KEY` set, Claude (`claude-opus-5-5`, low effort, with server-side fallback on refusals) writes the brief under those rules. Without a key, the same facts go into a fixed template. Every other part of the analysis is deterministic code.
- Every finding states its **rule and threshold**, and lists its **receipts**: trades with Solana signatures, wallets and holders, each linked to Solscan.
- Labels, scores and verdicts are Undertow's own, not Coingecko fields, and the app says so next to them.

## Quick start

Requirements: **Node.js 20.9 or newer** and npm.

```bash
git clone https://github.com/edison9733/undertow.git
cd undertow
npm install
cp .env.example .env      # then put your Coingecko API key in .env
npm run dev               # http://localhost:3000
```

The Coingecko key goes in `.env` as `COINGECKO_API_KEY`. The free Analyst key from the Long Tail access form works, as does any paid plan. Wallet PnL, holders and token trades need Analyst-level access.

**No key?** Leave it empty. Undertow then replays real Coingecko responses recorded on 2 Dec 2026 (in `fixtures/recorded`), and every screen says "Recorded data" with the date. Try the TRUMP and CLAUDIA pages and the home-page scan. Solana receipt checks and wallet tracing need live data, so they are skipped in replay.

### Terminal

```bash
npm run cli -- check TRUMP                       # or a mint, or a pool address
npm run cli -- check <mint> --json               # full report as JSON
npm run cli -- scan --limit 8                    # trending and new pools, worst first
npm run cli -- watch --every 15                  # runs on its own; prints only changes
npm run cli -- guard --in So11111111111111111111111111111111111111112 --out <mint> --amount 0.5
npm run cli -- wallet <address>                  # check the long-tail tokens a wallet holds
```

### MCP server (for Claude Code, Claude Desktop, Cursor, any MCP client)

```bash
claude mcp add undertow -- npm run -s --prefix /absolute/path/to/undertow mcp
```

Claude Desktop (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "undertow": { "command": "npm", "args": ["run", "-s", "--prefix", "/absolute/path/to/undertow", "mcp"] }
  }
}
```

Tools: `undertow_check_token`, `undertow_guard_swap`, `undertow_scan`, `undertow_wallet`. All are read-only. Try `npm run mcp:smoke -- TRUMP` to start the server and call it as a client would.

### Other commands

```bash
npm test          # unit tests plus an end-to-end replay of the recorded data (no network)
npm run typecheck
npm run build     # production build of the website
npm run record    # re-record fixtures (needs a key)
```

## How Coingecko API is used

Coingecko's on-chain API (GeckoTerminal data, network `solana`) is the agent's main source. A full check makes about 15 to 20 calls. The key stays on the server: the browser only talks to Undertow's own API routes, which are rate limited per IP.

| Endpoint | What Undertow does with it |
|---|---|
| `/onchain/networks/solana/tokens/{mint}/trades` (`trading_period=1d`, cursor paging) | The latest swaps: each one's wallet, side, USD value, block, time and signature. Everything about bots, round trips and real volume comes from the tape. |
| `/onchain/networks/solana/tokens/{mint}/trades/range` | Three 30-minute samples from earlier in the day, so the tape is not just the last few minutes. |
| `/onchain/wallets/{address}/pnl?networks=solana` | Each big wallet's all-time realised profit and number of tokens traded: proven traders, brand-new wallets, market makers. (Solana wallet endpoints went live on 1 Dec 2026.) |
| `/onchain/wallets/{address}/balances?networks=solana` | "Check my wallet": the holdings whose long-tail tokens get checked. |
| `/onchain/networks/solana/tokens/{mint}/top_holders?include_pnl_details=true` | Top 40 holders with buy and sell counts: finds holders that never bought on a DEX. |
| `/onchain/networks/solana/tokens/{mint}/info` | Mint and freeze authority, honeypot flag, GT Score, holder distribution, developer holding, categories (tokenized assets are judged differently). |
| `/onchain/networks/solana/tokens/{mint}/holders_chart` | The 7-day holder trend. |
| `/onchain/networks/solana/tokens/{mint}?include=top_pools` | Price, liquidity, 24 h volume, FDV, top pools. |
| `/onchain/networks/solana/pools/{pool}/liquidity_events` | Liquidity added and pulled (PumpSwap and Meteora DAMM v2 pools). |
| `/onchain/networks/solana/trending_pools`, `/new_pools` | What the scan and watch modes check on their own. |
| `/onchain/search/pools` | Turns a ticker into a mint. |
| `/onchain/networks/solana/tokens/multi/{a},{b}` | Prices and decimals for the swap guard's fair-value check. |

Attribution: every screen that shows Coingecko data carries "On-chain data powered by Coingecko API" right below the data, linked to the Coingecko API page.

## How Solana is used

- **Solana on-chain data:** the whole analysis is about Solana trades, wallets, holders and pools, read through Coingecko's Solana network.
- **Receipts checked on Solana mainnet:** for sample trades in each report, Undertow calls Solana RPC `getTransaction`. It confirms the transaction succeeded, the reported wallet signed it, the block time matches, and a wallet's balance of the token changed by the reported amount. Transactions that hold several swaps are summed. When a router credits the tokens to another owner, Undertow says so. It reads transaction versions 0 and 1.
- **Wallet tracing on Solana:** for brand-new wallets, `getSignaturesForAddress` finds the first transaction, and the parsed system transfers in it show which wallet funded it. Two or more top wallets funded by one address is a high-severity finding.
- **Connect a Solana wallet:** the "My wallet" page connects through the Wallet Standard (Phantom, Solflare, Backpack and others), read-only, and checks the long-tail tokens in it.
- **Jupiter quotes:** the swap guard asks Jupiter's Solana aggregator for a route and compares it with Coingecko's prices before an agent signs.

## Architecture

```
 website (Next.js)    terminal (npm run cli)    MCP server (stdio)
        │                     │                        │
        └──────────┬──────────┴────────────────────────┘
                   ▼
            src/engine  (one engine, three ways in)
   resolve → trade tape → sort wallets → wallet PnL → holders + liquidity
           → trace new wallets → receipts on Solana → findings + verdict → brief
                   │                    │                    │
          Coingecko API (on-chain)   Solana RPC         Jupiter quote (guard)
```

- `src/engine/`: the agent: `analyze.ts` (the run), `tape.ts` (wallet sorting), `findings.ts` (rules and verdict), `solana.ts` (receipts and tracing), `brief.ts` (grounded brief), `guard.ts`, `scan.ts`, `portfolio.ts`, `cg.ts` (client with cache, concurrency limit, retries, record and replay).
- `src/app/`: website and API routes (`/api/check` streams the agent's steps as NDJSON).
- `src/cli/`, `src/mcp/`: the terminal and MCP ways in.
- `tests/`: unit tests and the end-to-end replay test.

## Built during the hackathon

Everything in this repository was written from 2 December 2026, during the Long Tail build window. It is a new project, not an extension of an earlier one, and it shares no code with the Builder Kit recipes.

## Limits

- The tape is a sample: the latest 300 trades plus up to 300 from each of three earlier half-hours. For a busy token that is under an hour of trading spread across the day; for a quiet one, every trade of the day. Every report says exactly which windows it read.
- Large, established tokens (market cap of 100M USD or more, or 50,000+ holders) are mostly traded by arbitrage and market-making bots, so Undertow caps those findings at medium for them, and it treats round trips in tokenized stocks as market making.
- The labels are heuristics with stated thresholds, not proof. A wallet can be a fast human, and a round trip can be honest arbitrage. Undertow shows the receipts so you can judge.
- Coingecko's holder and trader endpoints are in beta, and liquidity events cover PumpSwap and Meteora DAMM v2 pools only.
- The public Solana RPC is rate limited; set `SOLANA_RPC_URL` to your own endpoint for heavy use.
- Not financial advice. Undertow never trades.

## License

MIT. On-chain data powered by [Coingecko API](https://www.coingecko.com/en/api/).
