import { describe, expect, it } from "vitest";
import { flipPairs, parseTrades, summarizeTape } from "../src/engine/tape";
import type { TradeRow } from "../src/engine/types";

const MINT = "TokenMint1111111111111111111111111111111111";
const SOL = "So11111111111111111111111111111111111111112";
let n = 0;
function row(wallet: string, side: "buy" | "sell", usd: number, ts: number, block = 1000 + ts): TradeRow {
  n++;
  return { tx: `tx${n}`, wallet, side, usd, tokenAmount: usd * 10, at: new Date(ts * 1000).toISOString(), ts, block, pool: "pool", dex: "pumpswap", priceUsd: 0.1 };
}

describe("parseTrades", () => {
  it("reads side from the token addresses, not only from kind", () => {
    const raw = [
      { attributes: { tx_hash: "a", tx_from_address: "w1", kind: "sell", from_token_address: SOL, to_token_address: MINT, from_token_amount: "1", to_token_amount: "500", volume_in_usd: "70", price_to_in_usd: "0.14", block_timestamp: "2026-12-02T06:00:00Z", block_number: 5 } },
      { attributes: { tx_hash: "b", tx_from_address: "w2", kind: "buy", from_token_address: MINT, to_token_address: SOL, from_token_amount: "200", to_token_amount: "0.4", volume_in_usd: "28", price_from_in_usd: "0.14", block_timestamp: "2026-12-02T06:01:00Z", block_number: 6 } },
    ];
    const t = parseTrades(raw, MINT);
    expect(t.map((x) => [x.tx, x.side, x.tokenAmount])).toEqual([
      ["b", "sell", 200],
      ["a", "buy", 500],
    ]);
  });

  it("drops exact duplicates that can repeat across pages", () => {
    const a = { attributes: { tx_hash: "a", tx_from_address: "w1", kind: "buy", from_token_address: SOL, to_token_address: MINT, from_token_amount: "1", to_token_amount: "5", volume_in_usd: "7", block_timestamp: "2026-12-02T06:00:00Z", block_number: 5 } };
    expect(parseTrades([a, a], MINT)).toHaveLength(1);
  });
});

describe("summarizeTape", () => {
  it("labels machine-speed wallets as bots, same-block flips as round trips, and the rest as real", () => {
    const trades: TradeRow[] = [];
    for (let i = 0; i < 12; i++) trades.push(row("bot", i % 2 ? "buy" : "sell", 5, 1000 + i * 3)); // 12 trades, 3 s apart
    trades.push(row("flipper", "buy", 400, 2000, 7777), row("flipper", "sell", 402, 2001, 7777)); // same block
    trades.push(row("buyer", "buy", 300, 2100), row("seller", "sell", 100, 2200));
    const { summary, wallets } = summarizeTape(trades, { pagesRead: 1, reachedEnd: true });
    const by = Object.fromEntries(wallets.map((w) => [w.address, w.behaviour]));
    expect(by).toEqual({ bot: "bot", flipper: "churn", buyer: "directional", seller: "directional" });
    expect(summary.trades).toBe(16);
    expect(summary.flipBlocks).toBe(1);
    expect(summary.botUsd).toBe(60);
    expect(summary.churnUsd).toBe(802);
    expect(summary.realUsd).toBe(400);
    expect(summary.realShare + summary.botShare + summary.churnShare).toBeCloseTo(1, 10);
    expect(summary.realNetUsd).toBe(200);
  });

  it("treats a wallet sending many dust trades as a bot even when it is slow", () => {
    const trades = [0, 60, 120, 180, 240].map((s) => row("duster", "buy", 0.2, 5000 + s));
    trades.push(row("other", "buy", 50, 6000));
    const { wallets } = summarizeTape(trades, { pagesRead: 1, reachedEnd: true });
    expect(wallets.find((w) => w.address === "duster")?.behaviour).toBe("bot");
    expect(wallets.find((w) => w.address === "duster")?.dustTrades).toBe(5);
  });

  it("calls balanced buying and selling back a round trip, and one-sided trading real", () => {
    const trades = [row("rt", "buy", 100, 100), row("rt", "sell", 95, 400), row("rt", "buy", 50, 700), row("rt", "sell", 52, 900)];
    trades.push(row("acc", "buy", 100, 100), row("acc", "buy", 100, 400), row("acc", "sell", 20, 700));
    const { wallets } = summarizeTape(trades, { pagesRead: 1, reachedEnd: true });
    expect(wallets.find((w) => w.address === "rt")?.behaviour).toBe("churn");
    expect(wallets.find((w) => w.address === "acc")?.behaviour).toBe("directional");
  });

  it("handles an empty tape", () => {
    const { summary, wallets } = summarizeTape([], { pagesRead: 1, reachedEnd: true });
    expect(wallets).toEqual([]);
    expect(summary.trades).toBe(0);
    expect(summary.realShare).toBe(0);
  });
});

describe("flipPairs", () => {
  it("returns the buy and the sell a wallet made in the same block", () => {
    const trades = [row("w", "buy", 10, 1, 50), row("w", "sell", 11, 1, 50), row("w", "buy", 10, 9, 51)];
    const pairs = flipPairs(trades);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]?.buy.block).toBe(50);
    expect(pairs[0]?.sell.side).toBe("sell");
  });
});
