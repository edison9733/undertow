// The payment check decides whether money moves, so each rule is tested on its own with a fake
// Coingecko, Jupiter and Solana behind fetch, and the shared examples are replayed from recorded data.
import { existsSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildPath, fixtureName } from "../src/engine/cg";
import { DEVNET_USDC_MINT, loadConfig, PYUSD_MINT, USDC_MINT, USDT_MINT, type EngineConfig } from "../src/engine/config";
import { TOKEN_PARAMS } from "../src/engine/resolve";
import {
  checkPayment,
  knownToken,
  LONG_TAIL_MINT,
  networkOf,
  PAY_ATTRIBUTION,
  PAY_EXAMPLES,
  parseAmount,
  parseX402,
  symbolKey,
  toWhole,
  type PaymentCheck,
} from "../src/engine/pay-check";

const fixturesDir = path.join(process.cwd(), "fixtures", "recorded");
const config = loadConfig({ UNDERTOW_DATA: "replay", UNDERTOW_FIXTURES: fixturesDir } as unknown as NodeJS.ProcessEnv);
/** A live config pointed at nowhere: every request goes through the fetch the test puts in place. */
const liveConfig: EngineConfig = { ...config, mode: "live", cgKey: "test-key-not-real", cgBase: "https://coingecko.invalid/api/v3", rpcUrl: "https://rpc.invalid" };

const SHOP = `Shop${"1".repeat(40)}`;
const NEW_SHOP = `NewShop${"1".repeat(37)}`;
const FAKE_USDC = "5vJmAfBjsS6wEHcgQGNm69P3fbyPmUU1dVfE5j1rraVZ";
const GAP = `Gap${"1".repeat(40)}`;
const CUT = `Cut${"1".repeat(40)}`;
const NOPRICE = `NoPrice${"1".repeat(36)}`;

// ---------- parsing ----------

describe("parseX402", () => {
  const v1 = {
    x402Version: 1,
    error: "payment required",
    accepts: [
      { scheme: "exact", network: "base", maxAmountRequired: "10000", asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", payTo: "0xabc", resource: "https://api.example/x" },
      { scheme: "exact", network: "solana", maxAmountRequired: "400000", asset: USDC_MINT, payTo: SHOP, resource: "https://api.example/x", description: "One answer" },
    ],
  };

  it("reads a v1 body and keeps only the Solana option", () => {
    const r = parseX402(v1);
    expect(r.error).toBeUndefined();
    expect(r.inputs).toEqual([{ asset: USDC_MINT, amount: "400000", payTo: SHOP, network: "solana", resource: "One answer (https://api.example/x)" }]);
  });

  it("reads a v2 body: amount, CAIP-2 network and a resource object on the body", () => {
    const v2 = {
      x402Version: 2,
      resource: { url: "https://api.example/y", description: "A report" },
      accepts: [{ scheme: "exact", network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", amount: "1500000", asset: USDT_MINT, payTo: SHOP }],
    };
    const r = parseX402(v2);
    expect(r.error).toBeUndefined();
    expect(r.inputs[0]).toMatchObject({ asset: USDT_MINT, amount: "1500000", payTo: SHOP, network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", resource: "A report (https://api.example/y)" });
    expect(networkOf(r.inputs[0]!.network)).toBe("mainnet");
  });

  it("reads one requirement on its own, and a JSON string of either", () => {
    const one = { scheme: "tessera-paylater", network: "solana-devnet", maxAmountRequired: "250000", asset: DEVNET_USDC_MINT, payTo: SHOP };
    const r = parseX402(one);
    expect(r.inputs).toHaveLength(1);
    expect(r.notes?.join(" ")).toMatch(/Tessera pay-later/);
    expect(parseX402(JSON.stringify(one)).inputs).toEqual(r.inputs);
    expect(parseX402(JSON.stringify(v1)).inputs).toEqual(parseX402(v1).inputs);
  });

  it("says so when the 402 offers no Solana payment", () => {
    const r = parseX402({ x402Version: 1, accepts: [{ scheme: "exact", network: "base", maxAmountRequired: "1", asset: "0x1", payTo: "0x2" }, { network: "polygon" }] });
    expect(r.inputs).toEqual([]);
    expect(r.error).toBe("This 402 offers no Solana payment (networks: base, polygon).");
  });

  it("refuses bad amounts, assets and recipients", () => {
    const base = { scheme: "exact", network: "solana", asset: USDC_MINT, payTo: SHOP };
    for (const amount of ["-1", "1.5", "1e6", "0x10", "", "0", "1".repeat(31), " ", null]) {
      const r = parseX402({ ...base, maxAmountRequired: amount });
      expect(r.inputs, String(amount)).toEqual([]);
      expect(r.error, String(amount)).toMatch(/no usable Solana payment/);
    }
    expect(parseX402({ ...base, maxAmountRequired: "1".repeat(30) }).inputs).toHaveLength(1);
    expect(parseX402({ ...base, maxAmountRequired: "5", asset: "not-a-mint" }).error).toMatch(/asset/);
    expect(parseX402({ ...base, maxAmountRequired: "5", payTo: "0xabc" }).error).toMatch(/payTo/);
    // a bad option is skipped, a good one beside it is kept
    const mixed = parseX402({ accepts: [{ ...base, maxAmountRequired: "abc" }, { ...base, maxAmountRequired: "7" }] });
    expect(mixed.inputs.map((i) => i.amount)).toEqual(["7"]);
    expect(mixed.notes?.join(" ")).toMatch(/Skipped option 1/);
  });

  it("reads the devnet CAIP-2 network as devnet", () => {
    const r = parseX402({ x402Version: 2, accepts: [{ scheme: "exact", network: "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1", amount: "100", asset: DEVNET_USDC_MINT, payTo: SHOP }] });
    expect(r.inputs).toHaveLength(1);
    expect(networkOf(r.inputs[0]!.network)).toBe("devnet");
    expect(networkOf("solana-devnet")).toBe("devnet");
    expect(networkOf("solana")).toBe("mainnet");
    expect(networkOf("base")).toBe("unknown");
    expect(networkOf(null)).toBe("unknown");
  });

  it("refuses things that are not a 402", () => {
    expect(parseX402("{not json").error).toMatch(/not valid JSON/);
    expect(parseX402(null).error).toBeTypeOf("string");
    expect(parseX402([1, 2]).error).toBeTypeOf("string");
    expect(parseX402({ hello: "world" }).error).toMatch(/not an x402/);
    expect(parseX402({ accepts: [] }).error).toMatch(/no payment options/);
  });
});

describe("parseAmount and toWhole", () => {
  it("is exact for 6 and 9 decimals", () => {
    expect(parseAmount("0.4", 6)).toBe("400000");
    expect(parseAmount(0.4, 6)).toBe("400000");
    expect(parseAmount("0.1", 9)).toBe("100000000");
    expect(parseAmount("1.000000001", 9)).toBe("1000000001");
    expect(parseAmount(0.3, 6)).toBe("300000"); // 0.1 + 0.2 style float drift never reaches the result
    expect(parseAmount("0.400000000", 6)).toBe("400000"); // trailing zeros are not precision
    expect(parseAmount("5", 0)).toBe("5");
    expect(parseAmount(".5", 6)).toBe("500000");
    expect(parseAmount(1.5e-7, 9)).toBe("150");
    expect(toWhole("400000", 6)).toBe(0.4);
    expect(toWhole("1000000001", 9)).toBe(1.000000001);
    expect(toWhole("5", 0)).toBe(5);
    expect(toWhole("1", 6)).toBe(0.000001);
  });

  it("handles big amounts without losing digits in the atomic string", () => {
    expect(parseAmount("123456789012345678.123456", 6)).toBe("123456789012345678123456");
    expect(toWhole("123456789012345678123456", 6)).toBeCloseTo(123456789012345678.123456, -3);
    expect(() => parseAmount("1".repeat(30), 6)).toThrow(/too large/);
  });

  it("refuses too many decimals, negatives and things that are not numbers", () => {
    expect(() => parseAmount("0.1234567", 6)).toThrow(/6 decimals/);
    expect(() => parseAmount("-1", 6)).toThrow(/negative/);
    expect(() => parseAmount(-1, 6)).toThrow(/negative/);
    expect(() => parseAmount(NaN, 6)).toThrow();
    expect(() => parseAmount(Infinity, 6)).toThrow();
    for (const bad of ["", ".", "abc", "1,000", "1.2.3", "0x10"]) expect(() => parseAmount(bad, 6), bad).toThrow();
    expect(() => parseAmount("1", 1.5)).toThrow(/decimals/);
    expect(() => toWhole("1.5", 6)).toThrow();
    expect(() => toWhole("-1", 6)).toThrow();
  });
});

describe("symbols", () => {
  it("reduces look-alike symbols to the one they copy", () => {
    expect(symbolKey("USDt")).toBe("USDT");
    expect(symbolKey("USDC.e")).toBe("USDC");
    expect(symbolKey("WSOL")).toBe("SOL");
    expect(symbolKey("$USDC")).toBe("USDC");
    expect(symbolKey("USD₮")).toBe("USDT");
    expect(symbolKey("BONK")).toBe("BONK");
    expect(knownToken("usdc")?.mint).toBe(USDC_MINT);
    expect(knownToken(PYUSD_MINT)?.symbol).toBe("PYUSD");
    expect(knownToken("TRUMP")).toBeNull();
  });
});

// ---------- decisions, with a fake network behind fetch ----------

interface FakeToken {
  symbol: string;
  name?: string;
  decimals: number;
  dex: number | null; // on-chain price_usd
  market?: number; // Coingecko aggregated price; absent: not in /simple/token_price
  info?: { mint_authority?: string; freeze_authority?: string; is_honeypot?: string; gt_score?: number };
  exit?: number | "no-route"; // USDC Jupiter would pay for the whole amount asked
}
interface FakeWallet {
  signatures: number;
  firstAgoSec: number;
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Serve Coingecko, Jupiter and Solana RPC from fixed data. Returns every URL that was asked for. */
function fakeNetwork(tokens: Record<string, FakeToken>, wallets: Record<string, FakeWallet> = {}) {
  const seen: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    seen.push(url);
    const u = new URL(url);
    if (u.hostname === "coingecko.invalid") {
      const p = u.pathname.replace(/^\/api\/v3/, "");
      if (p === "/simple/token_price/solana") {
        const mint = u.searchParams.get("contract_addresses") ?? "";
        const t = tokens[mint];
        return json(200, t?.market !== undefined ? { [mint]: { usd: t.market, last_updated_at: 1796213105 } } : {});
      }
      let m = /^\/onchain\/networks\/solana\/tokens\/([^/]+)(\/.*)?$/.exec(p);
      if (m) {
        const t = tokens[m[1]!];
        if (!t) return json(404, { errors: [{ status: "404", title: "Not Found" }] });
        const rest = m[2] ?? "";
        if (rest === "") return json(200, { data: { id: `solana_${m[1]}`, attributes: { address: m[1], name: t.name ?? t.symbol, symbol: t.symbol, decimals: t.decimals, price_usd: t.dex === null ? null : String(t.dex), total_reserve_in_usd: "65000", volume_usd: { h24: "146030" } }, relationships: { top_pools: { data: [] } } }, included: [] });
        if (rest === "/info") return json(200, { data: { attributes: { mint_authority: "no", freeze_authority: "no", is_honeypot: "no", gt_score: 50, ...t.info } } });
        if (rest === "/trades") return json(200, { data: [] });
        return json(404, { errors: [{ status: "404", title: "Not Found" }] });
      }
      m = /^\/onchain\/wallets\/([^/]+)\/(balances|pnl)$/.exec(p);
      if (m) {
        if (m[2] === "balances") return json(200, { data: { attributes: { total_value_usd: "1234.5", balances: [{ symbol: "USDC", value_usd: "1000" }, { symbol: "SOL", value_usd: "234.5" }] } } });
        return json(200, { data: { attributes: { total_realized_pnl_usd: "12.5", total_unrealized_pnl_usd: "-3" } } });
      }
      return json(404, { errors: [{ status: "404", title: "Not Found" }] });
    }
    if (u.hostname === "lite-api.jup.ag") {
      const t = tokens[u.searchParams.get("inputMint") ?? ""];
      if (!t || t.exit === undefined) return json(400, { error: "Could not find any route", errorCode: "COULD_NOT_FIND_ANY_ROUTE" });
      if (t.exit === "no-route") return json(400, { error: "Could not find any route", errorCode: "COULD_NOT_FIND_ANY_ROUTE" });
      return json(200, { outAmount: String(Math.round(t.exit * 1e6)), otherAmountThreshold: "0", routePlan: [] });
    }
    if (u.hostname === "rpc.invalid") {
      const req = JSON.parse(String(init?.body ?? "{}"));
      if (req.method === "getSignaturesForAddress") {
        const w = wallets[req.params?.[0]];
        const limit = req.params?.[1]?.limit ?? 1000;
        if (!w) return json(200, { jsonrpc: "2.0", id: 1, result: [] });
        const now = Math.floor(Date.now() / 1000);
        const list = Array.from({ length: Math.min(limit, w.signatures) }, (_, i) => ({
          signature: `${"5".repeat(80)}${String(i).padStart(4, "1")}`.replace(/0/g, "1"),
          blockTime: now - Math.round((w.firstAgoSec * i) / Math.max(1, w.signatures - 1)),
          err: null,
        }));
        return json(200, { jsonrpc: "2.0", id: 1, result: list });
      }
      return json(200, { jsonrpc: "2.0", id: 1, result: null });
    }
    throw new Error(`unexpected request ${url}`);
  }) as typeof fetch;
  return seen;
}

const USDC: FakeToken = { symbol: "USDC", name: "USD Coin", decimals: 6, dex: 0.99847, market: 0.999547 };
const tokens: Record<string, FakeToken> = {
  // The Coingecko client caches by path for the whole file, so each mint has one set of data in every test.
  [USDC_MINT]: USDC,
  [PYUSD_MINT]: { symbol: "PYUSD", name: "PayPal USD", decimals: 6, dex: 0.97, market: 0.97, exit: 9.7 },
  [FAKE_USDC]: { symbol: "USDC", name: "USD Coin", decimals: 6, dex: 1.0, market: undefined, exit: 0.4 },
  [GAP]: { symbol: "GAP", decimals: 6, dex: 0.7, market: 1.0, exit: 9.9 },
  [CUT]: { symbol: "CUT", decimals: 6, dex: 2.0, market: 2.0, exit: 12 },
};
const wallets: Record<string, FakeWallet> = {
  [SHOP]: { signatures: 50, firstAgoSec: 100 * 86400 },
  [NEW_SHOP]: { signatures: 3, firstAgoSec: 2 * 3600 },
};

const rules = (r: PaymentCheck, level?: string) => r.reasons.filter((x) => !level || x.level === level).map((x) => x.rule);
const walletCalls = (r: PaymentCheck) => r.calls.filter((c) => c.path.includes("/wallets/") || c.service === "solana-rpc");

/** Every reason cites calls that are in the log, and the answer carries what it must. */
function wellFormed(r: PaymentCheck) {
  const ids = new Set(r.calls.map((c) => c.id));
  for (const reason of r.reasons) {
    expect(reason.rule).toMatch(/^PAY-(\d|1[0-2])$/);
    expect(["block", "warn", "ok"]).toContain(reason.level);
    expect(reason.text.length).toBeGreaterThan(5);
    for (const id of reason.callIds) expect(ids.has(id), `${reason.rule} cites ${id}`).toBe(true);
  }
  expect(r.moves).toBe(false);
  expect(r.attribution).toBe(PAY_ATTRIBUTION);
  expect(r.note).toMatch(/never holds keys, signs or pays/);
  expect(JSON.stringify(r)).not.toMatch(/test-key-not-real/);
}

describe("checkPayment decisions", () => {
  it("blocks a token that calls itself USDC but is not Circle's mint (PAY-1)", async () => {
    fakeNetwork(tokens, wallets);
    const r = await checkPayment({ asset: FAKE_USDC, amount: "100000000", role: "payee", network: "solana", config: liveConfig });
    wellFormed(r);
    expect(r.decision).toBe("block");
    expect(r.advice).toBe("Do not accept it.");
    expect(r.asset.lookalikeOf).toBe("USDC");
    const pay1 = r.reasons.find((x) => x.rule === "PAY-1")!;
    expect(pay1.level).toBe("block");
    expect(pay1.text).toMatch(/calls itself USDC but is not Circle's mint EPjF…Dt1v\. It is a different asset/);
    expect(pay1.callIds.length).toBe(1);
    // Jupiter would pay 0.40 USDC for 100 "USDC": the exit rule says so too
    expect(r.amount.haircut).toBeCloseTo(0.996, 3);
    expect(rules(r, "block")).toContain("PAY-6");
  });

  it("pays real USDC under the limit to a wallet with a history", async () => {
    const seen = fakeNetwork(tokens, wallets);
    const r = await checkPayment({ asset: USDC_MINT, amount: "400000", payTo: SHOP, maxUsd: 1, network: "solana", resource: "https://api.example/x", config: liveConfig });
    wellFormed(r);
    expect(r.decision).toBe("pay");
    expect(r.advice).toBe("Pay.");
    expect(r.reasons.every((x) => x.level === "ok")).toBe(true);
    expect(r.reasons.find((x) => x.rule === "PAY-1")!.text).toBe("USDC is Circle's mint EPjF…Dt1v.");
    expect(r.reasons.find((x) => x.rule === "PAY-4")!.text).toBe("Under your $1.00 limit: this payment is $0.40.");
    expect(r.asset.marketPriceUsd).toBeCloseTo(0.999547, 6);
    expect(r.asset.pegDeviation).toBeLessThan(0.005);
    expect(r.amount.whole).toBe(0.4);
    expect(r.amount.paperUsd).toBeCloseTo(0.4, 3);
    expect(r.volume).toBeNull(); // USDC is a known payment token: no volume check
    expect(seen.some((u) => u.includes("lite-api.jup.ag"))).toBe(false); // USDC needs no exit quote
    expect(r.recipient).toMatchObject({ address: SHOP, checked: true, signaturesSeen: 50, holdingsUsd: 1234.5, realizedPnlUsd: 12.5, unrealizedPnlUsd: -3 });
    expect(r.recipient!.recentTx).toHaveLength(5);
    expect(r.recipient!.recentTx[0]!.url).toMatch(/^https:\/\/solscan\.io\/tx\//);
    expect(r.recipient!.topHoldings[0]).toEqual({ symbol: "USDC", valueUsd: 1000 });
    expect(rules(r)).toContain("PAY-10");
    expect(r.resource).toBe("https://api.example/x");
    expect(r.dataMode).toBe("live");
  });

  it("blocks a payment over the agent's limit (PAY-4)", async () => {
    fakeNetwork(tokens, wallets);
    const r = await checkPayment({ asset: USDC_MINT, amount: "5000000", maxUsd: 1, config: liveConfig });
    wellFormed(r);
    expect(r.decision).toBe("block");
    expect(r.advice).toBe("Do not pay.");
    const pay4 = r.reasons.find((x) => x.rule === "PAY-4")!;
    expect(pay4.level).toBe("block");
    expect(pay4.text).toBe("This payment is worth $5.00, over your $1.00 limit.");
  });

  it("blocks a stablecoin 3% off its peg (PAY-3)", async () => {
    fakeNetwork(tokens, wallets);
    const r = await checkPayment({ asset: PYUSD_MINT, amount: "10000000", role: "payee", config: liveConfig });
    wellFormed(r);
    expect(r.decision).toBe("block");
    expect(r.asset.pegDeviation).toBeCloseTo(0.03, 6);
    const pay3 = r.reasons.find((x) => x.rule === "PAY-3")!;
    expect(pay3.level).toBe("block");
    expect(pay3.text).toMatch(/3\.0% off 1 USD/);
  });

  it("blocks the payee when the aggregated and on-chain prices differ by 30% (PAY-5), and only warns the payer", async () => {
    fakeNetwork(tokens, wallets);
    const payee = await checkPayment({ asset: GAP, amount: "10000000", role: "payee", config: liveConfig });
    wellFormed(payee);
    expect(payee.asset.priceGap).toBeCloseTo(0.3, 6);
    expect(payee.reasons.find((x) => x.rule === "PAY-5")!.level).toBe("block");
    expect(payee.decision).toBe("block");
    expect(payee.volume).not.toBeNull(); // a long-tail token gets the real-volume check
    expect(payee.volume!.reportUrl).toBe(`/t/${GAP}`);
    expect(rules(payee)).toContain("PAY-9");
    const payer = await checkPayment({ asset: GAP, amount: "10000000", config: liveConfig });
    expect(payer.reasons.find((x) => x.rule === "PAY-5")!.level).toBe("warn");
    expect(payer.decision).toBe("escrow");
    expect(payer.advice).toMatch(/through escrow.*Tessera/);
  });

  it("blocks the payee when Jupiter pays 40% less than the paper value (PAY-6)", async () => {
    fakeNetwork(tokens, wallets);
    const r = await checkPayment({ asset: CUT, amount: "10000000", role: "payee", config: liveConfig });
    wellFormed(r);
    expect(r.amount.paperUsd).toBeCloseTo(20, 6);
    expect(r.amount.exitUsd).toBeCloseTo(12, 6);
    expect(r.amount.haircut).toBeCloseTo(0.4, 6);
    const pay6 = r.reasons.find((x) => x.rule === "PAY-6")!;
    expect(pay6.level).toBe("block");
    expect(pay6.text).toMatch(/returns \$12, 40\.0% less than its paper value of \$20/);
    expect(pay6.callIds.some((id) => id.startsWith("j"))).toBe(true);
    expect(r.calls.find((c) => c.service === "jupiter")!.path).toMatch(/^\/swap\/v1\/quote\?inputMint=Cut1+&outputMint=EPjF.*&amount=10000000&slippageBps=100$/);
  });

  it("values devnet USDC as USDC, with the note, and never checks the recipient", async () => {
    const seen = fakeNetwork(tokens, wallets);
    const r = await checkPayment({ asset: DEVNET_USDC_MINT, amount: "400000", payTo: SHOP, maxUsd: 1, network: "solana-devnet", config: liveConfig });
    wellFormed(r);
    expect(r.network).toBe("devnet");
    expect(r.decision).toBe("pay");
    expect(r.asset.mint).toBe(DEVNET_USDC_MINT);
    expect(r.asset.known).toEqual({ symbol: "USDC", stable: true });
    expect(r.amount.paperUsd).toBeCloseTo(0.4, 3);
    expect(r.reasons.find((x) => x.rule === "PAY-12")!.text).toMatch(/devnet USDC.*valued as mainnet USDC/);
    expect(r.recipient).toMatchObject({ address: SHOP, checked: false });
    expect(r.recipient!.note).toMatch(/mainnet only.*Tessera/);
    expect(walletCalls(r)).toEqual([]);
    expect(seen.filter((u) => u.includes("rpc.invalid") || u.includes("/wallets/"))).toEqual([]);
    expect(r.calls.every((c) => !c.path.includes(DEVNET_USDC_MINT))).toBe(true); // Coingecko was asked about mainnet USDC
  });

  it("makes no wallet calls when there is no recipient", async () => {
    const seen = fakeNetwork(tokens, wallets);
    const r = await checkPayment({ asset: USDC_MINT, amount: "400000", maxUsd: 1, config: liveConfig });
    wellFormed(r);
    expect(r.recipient).toBeNull();
    expect(walletCalls(r)).toEqual([]);
    expect(seen.filter((u) => u.includes("rpc.invalid") || u.includes("/wallets/"))).toEqual([]);
    expect(r.decision).toBe("pay");
  });

  it("blocks a token with no price when the agent has a limit (PAY-2), and only warns without one", async () => {
    fakeNetwork(tokens, wallets);
    const r = await checkPayment({ asset: NOPRICE, amount: "1000", maxUsd: 5, config: liveConfig });
    wellFormed(r);
    expect(r.decision).toBe("block");
    const pay2 = r.reasons.find((x) => x.rule === "PAY-2")!;
    expect(pay2.level).toBe("block");
    expect(pay2.text).toMatch(/does not know this token.*can't hold it to your limit of \$5\.00/);
    expect(pay2.callIds.length).toBeGreaterThan(0); // the 404 itself is the receipt
    expect(r.volume).toBeNull();
    const noLimit = await checkPayment({ asset: NOPRICE, amount: "1000", config: liveConfig });
    expect(noLimit.decision).toBe("escrow");
    const payee = await checkPayment({ asset: NOPRICE, amount: "1000", role: "payee", config: liveConfig });
    expect(payee.decision).toBe("block");
  });

  it("warns about a recipient first seen two hours ago (PAY-10)", async () => {
    fakeNetwork(tokens, wallets);
    const r = await checkPayment({ asset: USDC_MINT, amount: "400000", payTo: NEW_SHOP, maxUsd: 1, config: liveConfig });
    wellFormed(r);
    const pay10 = r.reasons.find((x) => x.rule === "PAY-10")!;
    expect(pay10.level).toBe("warn");
    expect(pay10.text).toMatch(/brand-new wallet/);
    expect(pay10.callIds.every((id) => id.startsWith("r"))).toBe(true);
    expect(r.decision).toBe("escrow");
  });

  it("throws only for bad input", async () => {
    fakeNetwork(tokens, wallets);
    await expect(checkPayment({ asset: "nope", amount: "1", config: liveConfig })).rejects.toThrow(/mint address/);
    await expect(checkPayment({ asset: USDC_MINT, amount: "0.4", config: liveConfig })).rejects.toThrow(/atomic units/);
    await expect(checkPayment({ asset: USDC_MINT, amount: "0", config: liveConfig })).rejects.toThrow(/more than 0/);
    await expect(checkPayment({ asset: USDC_MINT, amount: "1", payTo: "0xabc", config: liveConfig })).rejects.toThrow(/recipient/);
    await expect(checkPayment({ asset: USDC_MINT, amount: "1", maxUsd: -1, config: liveConfig })).rejects.toThrow(/limit/);
  });

  it("does not start when it was stopped before it began", async () => {
    let started = 0;
    globalThis.fetch = (() => {
      started += 1;
      return Promise.reject(new Error("should not be called"));
    }) as typeof fetch;
    const stop = new AbortController();
    stop.abort(new Error("gave up"));
    await expect(checkPayment({ asset: USDC_MINT, amount: "1", config: liveConfig, signal: stop.signal })).rejects.toThrow("gave up");
    expect(started).toBe(0);
  });
});

// ---------- recorded data ----------

/** The Coingecko responses an example needs before it can be replayed. */
function recorded(mint: string): boolean {
  const paths = [
    buildPath(`/onchain/networks/solana/tokens/${mint}`, TOKEN_PARAMS),
    buildPath(`/onchain/networks/solana/tokens/${mint}/info`),
    buildPath(`/simple/token_price/solana`, { contract_addresses: mint, vs_currencies: "usd", include_last_updated_at: true }),
  ];
  return paths.every((p) => existsSync(path.join(fixturesDir, fixtureName(p))));
}

describe("the payment check from recorded data", () => {
  it("values a long-tail token from the recorded on-chain price, and calls no Jupiter or Solana for an amount nobody recorded", async () => {
    const r = await checkPayment({ asset: LONG_TAIL_MINT, amount: "26000000", maxUsd: 50, config });
    wellFormed(r);
    expect(r.dataMode).toBe("replay");
    expect(r.recordedAt).toMatch(/^2026-/);
    expect(r.asset.symbol).toBe("TRUMP");
    expect(r.amount.whole).toBe(26);
    expect(r.amount.paperUsd).toBeCloseTo(26 * r.asset.priceUsd!, 6);
    expect(r.amount.exitUsd).toBeNull();
    expect(r.calls.filter((c) => c.service === "jupiter").every((c) => c.source === "replay" && c.status === 0)).toBe(true);
    expect(r.reasons.find((x) => x.rule === "PAY-6")!.text).toMatch(/no Jupiter quote was recorded/);
    expect(r.volume?.verdictLabel).toBeTypeOf("string");
    expect(r.volume!.trades).toBeGreaterThan(0);
    expect(r.calls.some((c) => c.service === "solana-rpc")).toBe(false);
    // the same data gives the same answer (calls not found in the recording are stamped with the time asked)
    const again = await checkPayment({ asset: LONG_TAIL_MINT, amount: "26000000", maxUsd: 50, config });
    const strip = (x: PaymentCheck) => ({ ...x, checkedAt: "", calls: x.calls.map((c) => ({ ...c, at: c.source === "replay" && c.status !== 200 ? "" : c.at })) });
    expect(strip(again)).toEqual(strip(r));
  });

  for (const ex of PAY_EXAMPLES) {
    it.skipIf(!recorded(ex.input.asset))(`replays the example "${ex.label}"`, async () => {
      const r = await checkPayment({ ...ex.input, role: ex.role, config });
      wellFormed(r);
      expect(r.dataMode).toBe("replay");
      expect(r.asset.marketPriceUsd !== null || r.asset.dexPriceUsd !== null).toBe(true);
      expect(toWhole(ex.input.amount, r.asset.decimals!)).toBe(Number(ex.amountWhole));
      if (ex.id === "usdc") expect(r.decision).toBe("pay");
      if (ex.id === "over-limit") {
        expect(r.decision).toBe("block");
        expect(r.advice).toBe("Do not pay.");
      }
      if (ex.id === "lookalike") {
        expect(r.decision).toBe("block");
        expect(r.asset.lookalikeOf).toBe("USDC");
      }
      if (ex.id === "long-tail") {
        expect(r.volume).not.toBeNull();
        expect(r.decision).toBe("escrow"); // accept with care: most of its volume is not real
      }
      // the exit quote was recorded with the example, so it replays too (USDC needs none)
      if (ex.id !== "usdc" && ex.id !== "over-limit") expect(r.calls.some((c) => c.service === "jupiter" && c.source === "replay" && c.status !== 0)).toBe(true);
    });
  }

  it("blocks the over-limit example, replayed from the usdc example's recorded responses", async () => {
    const usdc = PAY_EXAMPLES.find((x) => x.id === "usdc")!;
    const over = PAY_EXAMPLES.find((x) => x.id === "over-limit")!;
    expect(over.role).toBe("payer");
    expect(over.input).toEqual({ ...usdc.input, maxUsd: 0.25 });
    expect(over.input.maxUsd!).toBeLessThan(Number(over.amountWhole));
    const a = await checkPayment({ ...usdc.input, role: usdc.role, config });
    const r = await checkPayment({ ...over.input, role: over.role, config });
    wellFormed(r);
    // every Coingecko response it needs was recorded for the usdc example: none missing, none extra
    const cgPaths = (x: PaymentCheck) => x.calls.filter((c) => c.service === "coingecko").map((c) => c.path).sort();
    expect(cgPaths(r)).toEqual(cgPaths(a));
    expect(r.calls.filter((c) => c.service === "coingecko").every((c) => c.source === "replay" && c.status === 200)).toBe(true);
    expect(r.decision).toBe("block");
    expect(r.advice).toBe("Do not pay.");
    const pay4 = r.reasons.find((x) => x.rule === "PAY-4")!;
    expect(pay4.level).toBe("block");
    expect(pay4.text).toMatch(/over your \$0\.25 limit/);
    expect(r.reasons.filter((x) => x.level === "block").map((x) => x.rule)).toEqual(["PAY-4"]);
  });
});
