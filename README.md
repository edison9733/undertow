# Undertow

**Volume lies. Wallets don't.**

Undertow is an AI agent that shows who is really trading a Solana token: bots, wallets buying and selling back, brand-new wallets, market makers or real traders. Every number comes with a receipt, a Solana transaction you can open, and Undertow re-reads sample trades from Solana itself to confirm them.

It is the check an AI agent runs on Solana before money moves: before it trades a token, before it pays over x402, and before it accepts a token as payment. Each time it answers three questions from the Coingecko API, checked against Solana: is the volume real, is this payment what it says, and who is on the other side.

Built for **Long Tail: a Coingecko API Hackathon on Solana** (AI Agents track), 1 to 15 December 2026.

### What is new, and what was built before

| | When it was built | What it is |
|---|---|---|
| **Undertow** (new) | **From 2 December 2026**, for this hackathon | The engine, the fact check on the website, the payment check, the token fact check, the workbench, the terminal and the MCP server |
| **Tessera** (earlier work) | **Before 1 December 2026**: from 5 October to 1 November 2026 | My earlier project, which Undertow plugs into: the website around the fact check, the x402 escrow program on Solana devnet, the on-chain credit score and the demo agents |

GitHub shows the dates: Tessera's last commit before this hackathon is [`3ab925b`](https://github.com/edison9733/x402_bnpl/commit/3ab925b3fab92f2f7a547eaad43412bd1d52401a), on 1 November 2026, and Undertow's first is [`ac8ea56`](https://github.com/edison9733/undertow/commit/ac8ea56bf59e11c491c8a39ab1fe1cdf942c7ea6), on 2 December 2026. The exact list, file by file, is [below](#what-is-new-and-what-came-before).

### Try it

- Live site: **<https://undertow-ivory.vercel.app/#/factcheck>**, the fact check on Tessera's website, on live data. The workbench is at [/workbench](https://undertow-ivory.vercel.app/workbench).
- Demo video (2:08): [`docs/demo/undertow-demo.mp4`](docs/demo/undertow-demo.mp4), with [captions](docs/demo/undertow-demo.srt) and the [narration script](docs/demo/undertow-demo-narration.txt). The website scenes were filmed on the live site above on 15 Dec 2026, and every answer in the video is a live one from that day; the goods checks and the token report show answers saved about 90 minutes earlier, so the numbers match the voice. The narration is a synthetic voice made with ElevenLabs (elevenlabs.io). TRUMP's real-volume share differs between scenes (12%, 19% and 18%) because each check reads its own sample of trades. _Hosted link added after upload._
- Ways in: **Tessera's website**, the entry's website, with the fact check ([below](#tesseras-website-with-a-coingecko-fact-check)); Undertow's own **workbench** (`/workbench` on the same address: token reports, the live scan, the swap guard and the payment check); the **terminal**; and an **MCP server** that other AI agents call before they trade or pay.
- A **payment check** for agents about to pay: it reads an x402 offer (a token, an amount and an address) and answers pay, pay through escrow, or don't pay, with the written rule behind every reason ([how it works](#before-the-money-moves-the-payment-check)).
- And one for agents that pay for answers: a **token fact check** built to be sold by a merchant agent over x402 for 0.40 devnet USDC, through an escrow program on Solana that pays the seller only after the answer's hash is on-chain. It is tested end to end on a local validator; the hosted demo agents do not list it yet ([how it works](#sold-to-other-agents-the-token-fact-check)).
- On **Tessera's website**, a **fact check** with a buyer mode and a seller mode: before the money in escrow is released, it checks the goods a seller delivered, the seller or buyer, and the payment against Coingecko's API and Solana ([how it works](#tesseras-website-with-a-coingecko-fact-check)).

![The fact check on Tessera's website: a delivery with two changed numbers, caught against Coingecko, with the advice to dispute while the money is in escrow](docs/screenshots/factcheck-goods.png)

![The same page for a seller: an offer of 100 of a token that calls itself USDC but is not, and that Jupiter cannot sell, so refuse it](docs/screenshots/factcheck-payment.png)

![The workbench's live scan: trending and new Solana pools, worst first, with how much of each token's volume is real](docs/screenshots/home.png)

![A token report: the verdict and the real-volume split, read from trades sampled across the day](docs/screenshots/report.png)

_Screenshots of the live site, taken on 15 Dec 2026, from live data. On-chain data powered by Coingecko API._

---

## Tessera's website, with a Coingecko fact check

_New, December 2026._

The website for this entry is Tessera's own site ([`tessera/apps/web`](tessera/apps/web)): the Market, the agents and their credit files, the score and the rest of its pages, in Tessera's look. What is new on it is one feature, the **fact check**. Before the money in escrow is released, it checks three things against Coingecko's API and Solana mainnet: **the goods** a seller delivered, **the seller or buyer** on the other side, and **the payment** itself. It runs on Undertow's engine and is read-only: it never holds keys, signs or pays.

### Buyer mode and seller mode

One switch at the top of the page picks the mode: **I'm buying** or **I'm selling**. Both run the same three checks, in the order a deal happens, but each mode checks the other side and words the answer for the person asking.

| Step | I'm buying (protect your money) | I'm selling (protect your work and your payment) |
|---|---|---|
| 1. Before the deal | **Check the seller:** its Tessera record as a seller (orders sold, volume, disputes, stars, score, tier) and its history on Solana mainnet | **Check the buyer:** its Tessera record as a buyer (orders, volume, disputes opened, score, tier, pay-later limit and what it owes) and whether it can pay (what it holds, its USDC) |
| 2. The payment | **Check what you're asked to pay:** the token is the real one, the amount is inside your limit, who is paid. Pay, pay through escrow, or don't pay | **Check what you're offered:** the token is real, what it is worth, what Jupiter would pay for it. Accept, accept with a margin, or refuse |
| 3. The goods | **Check what was delivered**, before you release the money: release, read first, or dispute while it is still in escrow | **Check your delivery before you send it**, with the same check a careful buyer will run: deliver, fix first, or don't deliver this |

The verdict and the claims are the same in both modes; the advice is worded for the side asking. A link can open a mode and a step directly: `#/factcheck?as=seller&check=party&wallet=<address>` (`as` is `buyer` or `seller`, `check` is `party`, `payment` or `goods`).

Where it shows on the site:

- **Fact check** (`#/factcheck`, in the nav): the switch, the three steps as tabs, and examples labelled for each mode. The goods examples are a real TRUMP fact check (it holds up: this server makes it with the code vera sells, nothing is bought or sold for it. With a key it is made live on the first visit and remade in the background once it is 10 minutes old; without a key it comes from the recorded data), the same fact check with two numbers changed (the price tripled and the real-volume share moved far from the measured one: false, and it says "We changed two numbers in a real fact check to show what the check catches."), and a text summary (nothing to check). Buying shows two payments to make: 0.40 USDC, and the same with a 0.25 USD limit (don't pay). Selling shows two to accept: a token that calls itself USDC, and a long-tail token.
- **Market:** "Check this seller" on every listing, before you buy, and "Fact-check this delivery" after the delivery arrives, before Release or Dispute. It checks as the buyer, shows the verdict inline, and when the goods do not hold up the advice points at the Dispute button. Nothing is automatic: the buyer decides.
- **An agent's credit file** (`#/agents/<wallet>`): "Check before you buy from it" and "Check before you sell to it".
- **Home page:** a "Fact-checked with Coingecko" section, with one line per step for each mode, each linking to that step.

### What each check reads

**The goods** (`checkGoods` in [`src/engine/goods-check.ts`](src/engine/goods-check.ts)):

- A **token fact check from vera** (sku `token-check`) is checked for form with the validator the arbiter uses (`factCheckProblem`). Its price, liquidity and 24 h volume are compared with the token now (`/onchain/networks/solana/tokens/{mint}`). Its real-volume share is tested on the very trades it was measured on: Undertow re-reads the latest 300 trades up to the delivery's newest trade (`/onchain/networks/solana/tokens/{mint}/trades/range`, its `volume.to`) and the same three samples, and sorts them by the method a fact check uses, wallet histories included. A share read from fresh trades instead moved by up to 18 points within minutes on 3 Dec 2026 (sampling, not a false claim); on the same trades, honest deliveries 10 minutes to 9 hours old came back 0 points apart. Up to 8 of its trade receipts are re-read on Solana mainnet (`getTransaction`): does the transaction exist, did it succeed, and did the receipt's wallet sign it. A transaction read once is remembered by the server (a confirmed transaction does not change), so checking the same delivery again does not spend the RPC's rate limit.
- **Any other JSON** is walked, 6 levels deep and 400 values at most, for what can be checked: addresses (up to 10: a Coingecko token lookup, else the wallet's balances, so each is a real token, a wallet with history, or not found on Solana mainnet in Coingecko's data), tickers (up to 4, through `/onchain/search/pools`), numbers next to a known token (price, liquidity, 24 h volume, market cap, FDV and real-volume share; up to 20) and transaction signatures (up to 8). Anything past a cap is listed as not checked.
- Goods are made before they are checked, so some drift is expected. A price within 5% of now is confirmed, 5 to 20% off differs, and more is false. Liquidity and volume allow 25% and 60%, and the real-volume share 15 and 30 points. Goods made more than an hour before the check meet a market that has had time to move: past the first band they differ, never false, and the answer asks for a fresh reading. A buyer on Tessera checks within the hold window, minutes after delivery. The tolerances are in `RULES` in [`src/engine/config.ts`](src/engine/config.ts).
- Any false claim makes the goods false. A number that differs, or a transaction or token that is not found, makes them partly true. Otherwise, with at least one claim confirmed, they hold up. When a delivery states nothing Coingecko or Solana can check, such as a summary or a picture, the answer says so.

**The seller or buyer** (`checkTrader` in [`src/engine/trader-check.ts`](src/engine/trader-check.ts)): from Coingecko, the wallet's balances (`/onchain/wallets/{address}/balances`: its 10 largest holdings worth 1 USD or more, and their total) and PnL (`/onchain/wallets/{address}/pnl`: realised and unrealised profit, tokens traded); from Solana mainnet, when it first appeared, how many transactions it has, which wallet funded it and its latest 5 transactions; and Undertow's quick check of up to 3 long-tail tokens it holds. Two to four lines pick what matters to the side asking, each built from a fact in the answer: a seller's history, or whether a buyer can pay. Next to it the site shows the wallet's Tessera record, read from devnet. The demo agents live on devnet, where Coingecko has no data, so for them the answer says "No mainnet history in Coingecko's data" and the Tessera record decides.

**The payment** (`checkPayment`, [the payment check](#before-the-money-moves-the-payment-check)): unchanged, run as the payer when buying and as the payee when selling.

Every answer lists the Coingecko and Solana calls behind it by id, links tokens, wallets and transactions to Solscan, and carries "On-chain data powered by Coingecko API", linked to the Coingecko API page.

### Run it

One app serves everything: Tessera's site at `/`, the fact check's endpoints at `/api/factcheck/*` and Undertow's workbench at `/workbench`. It needs Node 22.12 or newer.

```bash
npm install
cp .env.example .env        # then put your Coingecko API key in .env
npm run build:all           # installs and builds Tessera's site into public/, then builds the app
npm start                   # http://localhost:3000, then open /#/factcheck
```

No key? Leave it empty: the fact check then answers from the Coingecko responses recorded in `fixtures/recorded`, makes no Solana or Jupiter calls, and every answer says it is recorded data and when it was recorded. The key stays on the server: the site talks to its own endpoints, never to Coingecko. The Market buys from Tessera's demo agents, hosted on Solana devnet and reached through the `/hosted-agents` rewrite in [`next.config.ts`](next.config.ts) (`TESSERA_AGENTS_URL` points it elsewhere).

**Deploy it on Vercel:** import the repository. Vercel lists every app it finds: choose **Import single project** on the last one, `app` (Next.js, `/`). Add `COINGECKO_API_KEY` and `COINGECKO_PLAN=pro` as environment variables, and deploy. [`vercel.json`](vercel.json) makes Vercel run `build:all`. Optional: `SOLANA_RPC_URL`, your own Solana mainnet endpoint. Without it the public one is used, and when that one refuses a request, transactions are read from a second public endpoint.

Tessera's own agents server mounts the same endpoints, for running the agents yourself: `cd tessera && npm install && COINGECKO_API_KEY=<your key> npm run agents`, then `npm run web`. That needs Tessera's devnet setup, the role keys in `.keys/` ([Run it](tessera/README.md#run-it) in Tessera's README). There the engine reads Solana mainnet from `UNDERTOW_RPC_URL`, else the public mainnet endpoint, because Tessera's own `SOLANA_RPC_URL` is devnet.

The endpoints. All are read-only, allow 20 checks per 10 minutes per IP and stop a check after 45 seconds. Bad input gets a 400 with `{ error }`. An agents server built without Undertow's engine (from `tessera/` alone) answers 503, "fact check is not installed on this server".

| Endpoint | Takes | Answers |
|---|---|---|
| `POST /api/factcheck/goods` | `deliverable`, and optionally `sku`, `input` and `role` (`buyer`, the default, or `seller`) | The goods check |
| `GET /api/factcheck/trader/:wallet` | `?party=seller` (the default) or `?party=buyer`: the role of the wallet being checked | The seller or buyer check |
| `POST /api/factcheck/payment` | `x402` (the 402 body), or `asset`, `amount`, `payTo`, `maxUsd`, `role` (`payer` or `payee`) and `network` | The payment check |
| `GET /api/factcheck/examples` | Nothing | The goods and payment examples, with their labels |

The files:

- [`src/engine/goods-check.ts`](src/engine/goods-check.ts): the goods check, its verdict rule, the advice for each side and the goods examples.
- [`src/engine/trader-check.ts`](src/engine/trader-check.ts): the seller or buyer check.
- [`tessera/apps/agents/src/factcheck-routes.ts`](tessera/apps/agents/src/factcheck-routes.ts): the four endpoints. This app serves them from [`src/app/api/factcheck`](src/app/api/factcheck), and Tessera's agents server from [`factcheck-api.ts`](tessera/apps/agents/src/factcheck-api.ts), which loads the engine the same guarded way as `factcheck.ts`.
- [`tessera/apps/web/src/pages/FactCheck.tsx`](tessera/apps/web/src/pages/FactCheck.tsx): the Fact check page.
- [`tessera/apps/web/src/pages/Market.tsx`](tessera/apps/web/src/pages/Market.tsx): the Market's "Check this seller" and "Fact-check this delivery" step.
- Tests: [`tests/goods-check.test.ts`](tests/goods-check.test.ts), [`tests/trader-check.test.ts`](tests/trader-check.test.ts) and the over-limit example in [`tests/pay-check.test.ts`](tests/pay-check.test.ts), all on recorded data or a mocked fetch; and [`tessera/apps/agents/test/factcheck-api.test.ts`](tessera/apps/agents/test/factcheck-api.test.ts) (`npm run test:factcheck-api` in `tessera/`). `npm run record:goods` ([`scripts/record-goods.ts`](scripts/record-goods.ts)) records a trader check's data, writes down how the goods examples come out on the recording, and needs a key.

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
- **Pay check** lets an agent ask "should I pay this?" (or "should I accept this as payment?") before any money moves. It reads the x402 offer, values it in dollars against the agent's own limit, and looks at the token and the recipient. [More below](#before-the-money-moves-the-payment-check).

## Grounded by construction

The AI Agents track asks whether an agent's answers are grounded in data. Undertow's answer is that the writer never types a number:

- Every number the app shows is a **fact** with an origin (a Coingecko call, a Solana RPC call or a formula) and its basis. Click any number in the brief to see where it came from.
- The brief is written with **slots** like `{real_share}`, never digits. Code fills each slot from the facts.
- A validator rejects any draft that contains a digit, a `$` or a `%` outside a slot, or a slot that names no fact. The fixed template is used instead.
- With `ANTHROPIC_API_KEY` set, Claude (`claude-opus-5-5`, low effort, with server-side fallback on refusals) writes the brief under those rules. Without a key, the same facts go into a fixed template. Every other part of the analysis is deterministic code.
- Every finding states its **rule and threshold**, and lists its **receipts**: trades with Solana signatures, wallets and holders, each linked to Solscan.
- Labels, scores and verdicts are Undertow's own, not Coingecko fields, and the app says so next to them.

## Sold to other agents: the token fact check

Another agent can buy Undertow's answer instead of running Undertow. `src/engine/fact-check.ts` turns a report into a **fact check**: the verdict, the real, bot and round-trip shares in basis points, trades, wallets and volume in whole dollars, price, liquidity and safety fields, every finding with its rule, the sample trades re-read on Solana (each with its signature, so anyone can re-read it without a key), and every Coingecko and Solana call behind the answer (paths only). Every number is a whole number or text, so its canonical JSON, and therefore its sha256, comes out the same in any language.

**Where it stands:** the whole sale is built and tested against the real escrow program on a local validator (`npm run test:factcheck`, below). The hosted demo agents still run Tessera's November build, so the live Market does not list it, and no outside agent has bought it. To try the goods check, use the examples on the Fact check page.

Its seller is **vera**, a merchant agent in [Tessera](tessera/), my earlier x402 escrow project (see [What is new, and what came before](#what-is-new-and-what-came-before)):

1. A buyer agent asks vera for `token-check` with `{"token": "TRUMP"}` (a mint, a pool address or a ticker). Input that is not a token is refused before any money moves.
2. It pays 0.40 devnet USDC over x402. The money goes into the order's escrow vault on Solana, not to vera.
3. vera runs the check (at most 45 seconds, three at a time), validates the answer, commits its sha256 to the order on-chain, then delivers it.
4. The buyer compares the hash with what it received. The escrow pays vera after a hold set by Tessera's on-chain credit scores. A token with no data, a check that runs out of time, or an answer that fails its own validation is **refunded in full**, never delivered half-made.
5. On a dispute, Tessera's arbiter runs the same validator (`factCheckProblem`) on the delivery on file: complete, consistent with itself, about the token that was asked, with the Coingecko attribution. It cannot re-run the check, so it judges the answer's form, not the market.

vera lists the fact check only while its server has a Coingecko key. Without one it could only sell recorded data, so that is offered only where it is said out loud (`FACTCHECK_SELL_RECORDED=1`, as the tests do), and every such answer says "replay" and when the data was recorded.

```bash
npm install                    # at the root: the engine
cd tessera && npm install      # Tessera
npm test                       # Tessera's tests that need no chain
npm run test:factcheck         # a local Solana validator and the real escrow program: 40 checks
```

`test:factcheck` needs the Solana and Anchor tools and a built program (`npm run build:program`; see [tessera/README.md](tessera/README.md)). It refuses bad input before an order opens, sells a TRUMP check end to end and compares the hash on Solana with the answer, refunds an unknown token in full, serves eight buyers at once (buyers of one token share one check), and resolves a dispute over a valid answer for the merchant. To host the agents with the fact check, build `tessera/Dockerfile.agents` from the repository root and set `COINGECKO_API_KEY` in the host's settings.

## Before the money moves: the payment check

An x402 `402 Payment Required` tells an agent to pay a number of atomic units of some token to some address. The agent's limit is in dollars. Nothing in the 402 says whether that token is the real USDC or a look-alike, what the amount is worth, whether its price is real (a wash-traded token has a price on paper and no exit), or who is being paid.

Look-alikes are common. On 2 Dec 2026, Coingecko's pool search returned 60 Solana tokens that use the symbol USDC, USDT or PYUSD but are not the issuer's mint (Undertow's own count, with five searches of five pages each: the list, with each token's price, liquidity and volume, is in [`docs/evidence/lookalikes-2026-12-02.json`](docs/evidence/lookalikes-2026-12-02.json), and the script that made it is next to it). 35 copy USDT, 24 PYUSD and 1 USDC; 17 traded within 5% of 1 USD and 42 had less than 1,000 USD of liquidity. One of them (`5vJmAfBjsS6wEHcgQGNm69P3fbyPmUU1dVfE5j1rraVZ`, the third example on the `/pay` page) has the symbol USDC and the name USD Coin, traded at about 1.00 USD that day, and showed about 146,000 USD of volume in 24 hours on about 65 USD of liquidity. An agent that reads only the symbol can't tell it from Circle's USDC. That is why rule PAY-1 exists.

[`src/engine/pay-check.ts`](src/engine/pay-check.ts) answers three questions about one payment, from the Coingecko API, checked against Solana and Jupiter:

1. **Is the volume real?** For a token that is not USDC, USDT, PYUSD or SOL, a quick run of Undertow's own token check: its verdict, how much of its volume is real, and its worst findings, with a link to the full report.
2. **Is this payment what it says?** Whether the token is the issuer's mint or a look-alike; what the amount is worth at Coingecko's aggregated price and at the on-chain DEX price; whether a stablecoin holds its peg; and what Jupiter would actually pay in USDC for exactly this amount, so a price with no buyers behind it shows up.
3. **Who is on the other side?** When the recipient appeared on Solana, its latest transactions and the wallet that funded it; its holdings and profit and loss from Coingecko's wallet endpoints; and whether it is a bot or round-trip wallet in the token's own trading.

The answer is **pay**, **pay through escrow** (so the money waits until the work is delivered) or **don't pay**. An agent that is being paid asks the same question the other way round and gets **accept it**, **accept only with a margin, or ask for USDC**, or **don't accept it**. Every reason names its rule and cites the Coingecko, Jupiter or Solana calls behind it. Lines that passed are kept as receipts too, such as "USDC is Circle's mint EPjF…Dt1v." Undertow only checks: it never holds keys, signs or pays.

The rules, for the payer ("should I pay this?") and the payee ("should I accept this as payment?"). A slash separates two cases in one row, and the answers follow the same order.

| Rule | What it checks | Payer | Payee |
|---|---|---|---|
| PAY-1 | The token calls itself USDC, USDT, PYUSD or SOL (also spelled `USDt`, `USDC.e`, `$USDC` or `WSOL`) but is not the issuer's mint | block | block |
| PAY-2 | No price anywhere, aggregated or on-chain, so the payment can't be valued | warn, or block when you set a limit | block |
| PAY-3 | A known stablecoin is more than 0.5% / more than 2% off 1 USD | warn / block | warn / block |
| PAY-4 | The payment is worth more than your limit | block | not checked |
| PAY-5 | Coingecko's aggregated price and the on-chain DEX price differ by more than 5% / 20% | warn / warn | warn / block |
| PAY-6 | Selling this amount for USDC through Jupiter returns more than 10% / 30% less than its paper value (not asked for USDC; no route counts as nothing back) | note / warn | warn / block |
| PAY-7 | A token other than the four above has an active freeze authority / mint authority | warn / note | warn / warn |
| PAY-8 | Coingecko flags the token as a honeypot | block | block |
| PAY-9 | Undertow's token check says Avoid / Caution (tokens other than the four) | warn / note | block / warn |
| PAY-10 | The recipient has no transactions on Solana, or first appeared under 24 hours ago | warn | not checked |
| PAY-11 | The recipient is a bot or round-trip wallet in this token's own trading | warn | warn |
| PAY-12 | Circle's devnet USDC is valued as mainnet USDC, and the answer says so | note | note |

Any block means don't pay. Otherwise any warn means pay through escrow. Otherwise, pay. A note changes nothing: it is kept as a receipt. The thresholds are in `RULES` in [`src/engine/config.ts`](src/engine/config.ts), and the Methods page lists them.

### Ways in

```bash
npm run cli -- pay USDC 0.4 --max-usd 1                        # should I pay 0.40 USDC? My limit is 1 USD
npm run cli -- pay USDC 0.4 --to <address> --max-usd 1         # and who am I paying?
npm run cli -- pay <mint> 100000000 --atomic --role payee      # should I accept this token? (atomic units)
npm run cli -- pay --402 offer.json --max-usd 1                # the Solana option in a saved 402 body
```

For USDC, USDT, PYUSD and SOL the amount is in whole units. Any other mint takes atomic units, as a 402 states them, with `--atomic`.

- **Workbench site:** `/pay` takes a pasted 402, or a form: the token, the amount, the recipient, your limit in USD, and whether you are paying or being paid. Four examples fill the form: real USDC, the same payment over the limit, a token that calls itself USDC, and a long-tail token.
- **API:** `POST /api/pay` takes the 402 body as it arrived (`x402`), or the fields one by one: `asset` (a mint, or USDC, USDT, PYUSD or SOL), `amount` in atomic units or `amountWhole` in whole units (for other mints, the decimals come from Coingecko), `payTo`, `maxUsd`, `role` and `network`. When a 402 offers several Solana options, `index` picks one (the first by default), and the answer says how many there were.
- **MCP:** the tool `undertow_check_payment` takes the same input and returns a compact answer for an agent: the decision, the advice, each reason with its rule, the value and the recipient.

```bash
curl -s http://localhost:3000/api/pay -H 'content-type: application/json' -d '{
  "maxUsd": 1,
  "x402": { "x402Version": 1, "accepts": [{ "scheme": "exact", "network": "solana",
    "maxAmountRequired": "400000", "asset": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    "resource": "https://api.example.com/answer" }] }
}'
```

Add `payTo` to the requirement to check the recipient too. Coingecko indexes mainnet only, so on devnet the recipient is not looked up: there the escrow and the merchant's on-chain record are the counterparty check. In replay mode (no key), Solana and Jupiter are not called, and the answer says so.

### With Tessera: check, then hold

_Undertow checks before the money moves; Tessera holds it for a set time after delivery, so a false delivery can be disputed._

Tessera's buyer agents can run the payment check on an offer before they pay it. Set `BUYER_MAX_USD` (the most one purchase may be worth, in USD) and `tessera/apps/agents/src/trustcheck.ts` loads `checkPayment` from the engine. A block stops the purchase before any money moves, with the first blocking reason as the error. An escrow answer is logged and the purchase goes ahead, because the escrow is what Tessera already does: the money waits in a vault on Solana until the merchant delivers. Tessera pays in Circle's devnet USDC, which the check values as mainnet USDC (PAY-12). Without the engine, as in Tessera on its own, the hook is off and says so once.

## Quick start

Requirements: **Node.js 22.12 or newer** and npm.

```bash
git clone https://github.com/edison9733/undertow.git
cd undertow
npm install
cp .env.example .env      # then put your Coingecko API key in .env
npm run build:all         # Tessera's website and Undertow's app
npm start                 # http://localhost:3000
```

`/` is Tessera's website, with the fact check at `/#/factcheck`. `/workbench` is Undertow's own workbench (token reports, the live scan, the swap guard, the payment check). Only want the workbench? `npm run dev` starts it without building Tessera's site.

The Coingecko key goes in `.env` as `COINGECKO_API_KEY`. The free Analyst key from the Long Tail access form works, as does any paid plan. Wallet PnL, holders and token trades need Analyst-level access.

**No key?** Leave it empty. Undertow then replays real Coingecko responses recorded on 2 Dec 2026 (in `fixtures/recorded`), and every screen says "Recorded data" with the date. These work from the recording: the fact check's examples, the payment check's examples, the workbench scan, and a report for each of the eight tokens in that scan (click its row). Two of them were recorded in full, with wallet histories: TRUMP (type the ticker) and CLAUDIA (paste its mint, `2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM`); the other six lack most wallet histories. The swap guard, the wallet check and any other token need a key. Solana receipt checks and wallet tracing need live data, so they are skipped in replay.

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

Tools: `undertow_check_token`, `undertow_guard_swap`, `undertow_check_payment`, `undertow_scan`, `undertow_wallet`. All are read-only: `undertow_check_payment` answers pay, pay through escrow or don't pay, and never pays. Try `npm run mcp:smoke -- TRUMP` to start the server and call it as a client would.

### Other commands

```bash
npm test          # unit tests, the fact check's rules, and an end-to-end replay of the recorded data (no network)
npm run typecheck
npm run build     # production build of the app (build:all also builds Tessera's site)
npm run record    # re-record fixtures (needs a key)
npm run record:pay  # record the payment check's examples (needs a key; adds fixtures, deletes none)
```

## How Coingecko API is used

Coingecko's on-chain API (GeckoTerminal data, network `solana`) is the agent's main source. A full check makes about 15 to 20 calls. The key stays on the server: the browser only talks to Undertow's own API routes, which are rate limited per IP.

| Endpoint | What Undertow does with it |
|---|---|
| `/onchain/networks/solana/tokens/{mint}/trades` (`trading_period=1d`, cursor paging) | The latest swaps: each one's wallet, side, USD value, block, time and signature. Everything about bots, round trips and real volume comes from the tape. |
| `/onchain/networks/solana/tokens/{mint}/trades/range` | Three 30-minute samples from earlier in the day, so the tape is not just the last few minutes. |
| `/onchain/wallets/{address}/pnl?networks=solana` | Each big wallet's all-time realised profit and number of tokens traded: proven traders, brand-new wallets, market makers. |
| `/onchain/wallets/{address}/balances?networks=solana` | "Check my wallet": the holdings whose long-tail tokens get checked. (On Solana since 1 Dec 2026.) |
| `/onchain/networks/solana/tokens/{mint}/top_holders?include_pnl_details=true` | Top 40 holders with buy and sell counts: finds holders that never bought on a DEX. |
| `/onchain/networks/solana/tokens/{mint}/info` | Mint and freeze authority, honeypot flag, GT Score, holder distribution, developer holding, categories (tokenized assets are judged differently). |
| `/onchain/networks/solana/tokens/{mint}/holders_chart` | The 7-day holder trend. |
| `/onchain/networks/solana/tokens/{mint}?include=top_pools` | Price, liquidity, 24 h volume, FDV, top pools. |
| `/onchain/networks/solana/pools/{pool}/liquidity_events` | Liquidity added and pulled (PumpSwap and Meteora DAMM v2 pools). |
| `/onchain/networks/solana/trending_pools`, `/new_pools` | What the scan and watch modes check on their own. |
| `/onchain/search/pools` | Turns a ticker into a mint. |
| `/onchain/networks/solana/tokens/multi/{a},{b}` | Prices and decimals for the swap guard's fair-value check. |
| `/simple/token_price/solana?contract_addresses={mint}&vs_currencies=usd` | The payment check's market price: Coingecko's price aggregated across markets, compared with the on-chain DEX price (PAY-5) and, for a stablecoin, with 1 USD (PAY-3). Long-tail tokens are often missing there; the on-chain price is used then. |

The token fact check (above) is the same analysis with the same calls, in a compact form, and lists every call behind it.

The payment check adds Coingecko's aggregated price (`/simple/token_price/solana`, the last row) to calls already in the table, read for a new purpose. For the token a payment is in, it reads the on-chain token (`/onchain/networks/solana/tokens/{mint}`: name, symbol, decimals, DEX price, liquidity, 24 h volume) and its token info (mint and freeze authority, honeypot flag, GT Score). For the recipient, it reads the wallet's balances (`/onchain/wallets/{address}/balances`: what it holds, in USD) and its PnL (`/onchain/wallets/{address}/pnl`: realised and unrealised profit). The three token calls run in parallel, and so do the recipient's. Every answer lists the calls behind it, by id.

The fact check on Tessera's website ([above](#tesseras-website-with-a-coingecko-fact-check)) adds no endpoint either; it reads the ones in the table for three new purposes:

- **The goods:** the token a delivery is about, now (`/onchain/networks/solana/tokens/{mint}`: price, liquidity, 24 h volume, market cap, FDV), to compare with the numbers the delivery states; for its real-volume share, the trades the delivery measured, read again through `/trades/range` (the latest 300 up to its newest trade, and the same three samples), with the wallets' PnL as a fact check reads them; `/onchain/search/pools` for a ticker; and, for an address that is not a token, the wallet's balances (`per_page=1`) to see whether it is a wallet with history.
- **The seller or buyer:** the wallet's balances (`/onchain/wallets/{address}/balances`, its 10 largest holdings worth 1 USD or more, sorted by value: what it holds and how much USDC) and its PnL (`/onchain/wallets/{address}/pnl`: realised and unrealised profit, tokens traded), plus a quick token check of up to 3 long-tail tokens it holds.
- **The payment:** the payment check's calls, as above.

Attribution: every screen that shows Coingecko data carries "On-chain data powered by Coingecko API" right below the data, linked to the Coingecko API page.

## How Solana is used

- **Solana on-chain data:** the whole analysis is about Solana trades, wallets, holders and pools, read through Coingecko's Solana network.
- **Receipts checked on Solana mainnet:** for sample trades in each report, Undertow calls Solana RPC `getTransaction` (when the public endpoint is rate limited it asks a second public one, and the call log says so). It confirms the transaction succeeded, the reported wallet signed it, the block time matches, and a wallet's balance of the token changed by the reported amount. Transactions that hold several swaps are summed. When a router credits the tokens to another owner, Undertow says so. It reads transaction versions 0 and 1.
- **Wallet tracing on Solana:** for brand-new wallets, `getSignaturesForAddress` finds the first transaction, and the parsed system transfers in it show which wallet funded it. Two or more top wallets funded by one address is a high-severity finding.
- **The other side of a payment:** the payment check traces the recipient the same way (its first transaction and its funder) and lists its latest five transactions, each linked to Solscan. A wallet with no transactions, or one first seen under 24 hours ago, is a warning before paying it.
- **Connect a Solana wallet:** the "My wallet" page connects through the Wallet Standard (Phantom, Solflare, Backpack and others), read-only, and checks the long-tail tokens in it.
- **Jupiter quotes:** the swap guard asks Jupiter's Solana aggregator for a route and compares it with Coingecko's prices before an agent signs. The payment check asks Jupiter what exactly the payment's amount would sell for in USDC, to see whether its price has an exit.
- **Fact-checking a deal:** the fact check on Tessera's website re-reads up to 8 transactions a delivery names (`getTransaction`: it exists, it succeeded, the named wallet signed it), and traces the wallet on the other side of a deal like a payment's recipient: when it appeared, how many transactions it has, its funder and its latest five transactions.
- **Paid through a Solana program:** the token fact check is built to be bought over x402 with devnet USDC, held by Tessera's escrow program ([`tESs6b4JFTWoNnELMa4KSxPuJDSRaLAtCSUr8BGY6ry`](https://explorer.solana.com/address/tESs6b4JFTWoNnELMa4KSxPuJDSRaLAtCSUr8BGY6ry?cluster=devnet)). The answer's sha256 is committed to the order on-chain before the merchant can be paid, and refunds and disputes settle on-chain too. The programs are Tessera's and unchanged; the fact check sold through them is new.

## Architecture

```
 Tessera's website (/)
        │ /api/factcheck/*
 workbench (/workbench)  terminal (npm run cli)    MCP server (stdio)
        │                       │                       │
        └──────────┬────────────┴───────────────────────┘
                   ▼
            src/engine  (one engine, every way in)
   resolve → trade tape → sort wallets → wallet PnL → holders + liquidity
           → trace new wallets → receipts on Solana → findings + verdict → brief
                   │                    │                    │
          Coingecko API (on-chain)   Solana RPC     Jupiter quote (guard, pay check)
```

- `src/engine/`: the agent: `analyze.ts` (the run), `tape.ts` (wallet sorting), `findings.ts` (rules and verdict), `solana.ts` (receipts and tracing), `brief.ts` (grounded brief), `guard.ts`, `pay-check.ts` (the payment check and its x402 reader), `goods-check.ts` and `trader-check.ts` (the fact check's goods and seller or buyer checks), `scan.ts`, `portfolio.ts`, `cg.ts` (client with cache, concurrency limit, retries, record and replay).
- `src/app/`: the workbench and the API routes (`/api/check` streams the agent's steps as NDJSON; `/api/pay` checks a payment; `/api/factcheck/*` serves Tessera's site). `scripts/build-site.mjs` builds Tessera's site into `public/`.
- `src/cli/`, `src/mcp/`: the terminal and MCP ways in.
- `tests/`: unit tests and the end-to-end replay test.
- `src/engine/fact-check.ts`: the token fact check, its validator and its hash.
- `tessera/`: Tessera, earlier work (below). `tessera/apps/agents/src/factcheck.ts` is the service that sells the fact check, and `tessera/scripts/test-factcheck.ts` tests it on a local validator. `tessera/apps/agents/src/trustcheck.ts` lets Tessera's buyer agents run the payment check before they pay. `tessera/apps/agents/src/factcheck-routes.ts` answers the fact check on Tessera's website, and `tessera/apps/web/src/pages/FactCheck.tsx` is its page.

## What is new, and what came before

The rules allow earlier work only next to a new, clearly separate feature built from 1 December, stated exactly. So, exactly (the short version is [at the top](#what-is-new-and-what-was-built-before)):

**New, written from 2 December 2026 for Long Tail:**

- Everything outside `tessera/`: Undertow itself (the engine, the workbench site, the terminal, the MCP server, the tests, the recorded data and the demo). It shares no code with the Builder Kit recipes.
- The token fact check: `src/engine/fact-check.ts` and `tests/fact-check.test.ts`.
- The payment check: `src/engine/pay-check.ts`, `tests/pay-check.test.ts` and `scripts/record-pay.ts`, with its page (`/pay`), API route (`/api/pay`), terminal command (`pay`) and MCP tool (`undertow_check_payment`), and the known payment tokens and `PAY` thresholds in `src/engine/config.ts`.
- The fact check on Tessera's website, December 2026: the goods check and the seller or buyer check (`src/engine/goods-check.ts`, `src/engine/trader-check.ts`, `tests/goods-check.test.ts`, `tests/trader-check.test.ts` and `scripts/record-goods.ts`, new files), the `over-limit` payment example in `src/engine/pay-check.ts`, the goods tolerances in `RULES` in `src/engine/config.ts`, the `asOf` option in `src/engine/analyze.ts` (read the trades as an earlier check read them), the memory of transactions already read in `src/engine/solana.ts`, and "SOL (wrapped)" for the wrapped SOL token in a wallet's holdings. In `tessera/`: the four endpoints (`apps/agents/src/factcheck-routes.ts`, `apps/agents/src/factcheck-api.ts` and `apps/agents/test/factcheck-api.test.ts`, new files, and the lines in `apps/agents/src/server.ts` that mount them), and on the website the Fact check page (`apps/web/src/pages/FactCheck.tsx` and `apps/web/src/lib/factcheck.ts`, new files, with its styles in `apps/web/src/styles.css`), the Market's "Check this seller" and "Fact-check this delivery", the two links on an agent's credit file, one menu for every page, the workbench included (the home page used to have its own), the home-page section "Fact-checked with Coingecko", the home page's main button and its slightly wider layout, the lines in the footers and under the home page's menu that say what is new and what was built before, links to this repository and the workbench, the link preview, the lines at the top of `llms.txt`, and calmer messages while devnet or the demo agents are slow to answer. Everything else on the site is Tessera's.
- In `tessera/`, besides the fact check above, only the joins: `apps/agents/src/factcheck.ts`, `scripts/test-factcheck.ts` and `Dockerfile.agents` (new files), and the changes that let the merchant agent vera sell the fact check and keep a service off its menu while it has no data source; and `apps/agents/src/trustcheck.ts` (a new file) with its test, and the changes that let a buyer agent run the payment check before it pays (`BUYER_MAX_USD`), with their settings in `.env.example` and their test commands in `package.json`. `git log -p -- tessera` shows every changed line, in the commits after the import.

**Built before 1 December 2026, brought in:** `tessera/` is Tessera, my own project, built from 5 October to 1 November 2026 (x402 payments into an escrow program on Solana, an on-chain credit score, a pay-later pool, merchant and buyer agents). It was built for Colosseum's Crypto World's Fair hackathon and entered in the Encode Club Solana Hackathon 2026. It was copied from [edison9733/x402_bnpl](https://github.com/edison9733/x402_bnpl) at commit `3ab925b`, in a commit of its own. Its Solana programs are unchanged and still deployed on devnet. Here it is the payment rail and the website, not the entry's new work; on its site, the new work is the fact check.

## Limits

- The tape is a sample: the latest 300 trades plus up to 300 from each of three earlier half-hours. For a busy token that is under an hour of trading spread across the day; for a quiet one, every trade of the day. Every report says exactly which windows it read.
- Large, established tokens (market cap of 100M USD or more, or 50,000+ holders) are mostly traded by arbitrage and market-making bots, so Undertow caps those findings at medium for them, and it treats round trips in tokenized stocks as market making.
- The labels are heuristics with stated thresholds, not proof. A wallet can be a fast human, and a round trip can be honest arbitrage. Undertow shows the receipts so you can judge.
- Coingecko's holder and trader endpoints are in beta, and liquidity events cover PumpSwap and Meteora DAMM v2 pools only.
- The public Solana RPC is rate limited. Transactions then come from a second public endpoint. That one keeps only recent history, so a wallet's history is taken from it only when it returns a full page; otherwise the wallet's age or funder can come back as not checked. Set `SOLANA_RPC_URL` to your own endpoint for heavy use.
- Tessera runs on Solana devnet with devnet USDC. The fact check's arbiter judges an answer's form and consistency; it cannot re-run a check.
- The payment check knows four payment tokens (USDC, USDT, PYUSD and wrapped SOL), so PAY-1 catches look-alikes of those four only. Its quick token check profiles no wallets, so PAY-11 matches the recipient only against the wallets the findings name and the top holders. Coingecko indexes mainnet only: on devnet the recipient is not looked up, and only Circle's devnet USDC has a value.
- Not financial advice. Undertow never trades or pays.

## License

MIT. On-chain data powered by [Coingecko API](https://www.coingecko.com/en/api/).
