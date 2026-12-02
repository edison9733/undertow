// The trader check is what a buyer reads about a seller, and a seller about a buyer, before a deal.
// Its points must say only what its facts say, so they are rebuilt from the answer's own fields here.
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig, SOL_MINT, USDC_MINT, type EngineConfig } from "../src/engine/config";
import { ago, count, short, usd } from "../src/engine/format";
import { checkTrader, NO_MAINNET_HISTORY_NOTE, TRADER_ATTRIBUTION, traderPoints, type TraderCheck } from "../src/engine/trader-check";

const fixturesDir = path.join(process.cwd(), "fixtures", "recorded");
const config = loadConfig({ UNDERTOW_DATA: "replay", UNDERTOW_FIXTURES: fixturesDir } as unknown as NodeJS.ProcessEnv);
const liveConfig: EngineConfig = { ...config, mode: "live", cgKey: "test-key-not-real", cgBase: "https://coingecko.invalid/api/v3", rpcUrl: "https://rpc.invalid" };

/** A public wallet Undertow's recorded TRUMP report shows (a proven trader); its holdings are recorded. */
const RECORDED_WALLET = "5g1mPDQMYUc7ic4DwaSGHkvgdykbFZsjiswR8eKfdn8E";
const TRADER = `Trad${"1".repeat(40)}`;
const DEVNET_AGENT = `Dev${"1".repeat(40)}`;
const FUNDER = `Fund${"1".repeat(40)}`;
const LONG = `Long${"1".repeat(40)}`;
const DAY = 86_400;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** A wallet first seen 100 days ago with 50 transactions, funded by FUNDER, holding USDC, SOL and one long-tail token. */
function fakeNetwork() {
  const seen: string[] = [];
  const now = Math.floor(Date.now() / 1000);
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    seen.push(url);
    const u = new URL(url);
    if (u.hostname === "coingecko.invalid") {
      const p = u.pathname.replace(/^\/api\/v3/, "");
      let m = /^\/onchain\/wallets\/([^/]+)\/(balances|pnl)$/.exec(p);
      if (m) {
        if (m[1] !== TRADER) {
          // what Coingecko gives for a wallet it has never seen on mainnet
          if (m[2] === "balances") return json(200, { data: { attributes: { total_value_usd: "0", balances: [] } } });
          return json(404, { errors: [{ status: "404", title: "Not Found" }] });
        }
        if (m[2] === "balances")
          return json(200, {
            data: {
              attributes: {
                total_value_usd: "5250.75",
                balances: [
                  { address: USDC_MINT, symbol: "USDC", token_type: "spl", balance: "3000.5", value_usd: "3000.2", total_reserve_in_usd: "300000000" },
                  { address: SOL_MINT, symbol: "SOL", token_type: "spl", balance: "20", value_usd: "2000", total_reserve_in_usd: "16000000000" },
                  { address: LONG, symbol: "LONG", token_type: "spl", balance: "1000", value_usd: "250.55", total_reserve_in_usd: "80000" },
                ],
              },
            },
          });
        return json(200, { data: { attributes: { total_realized_pnl_usd: "12500.4", total_unrealized_pnl_usd: "-300", total_tokens: 17 } } });
      }
      m = /^\/onchain\/networks\/solana\/tokens\/([^/]+)(\/.*)?$/.exec(p);
      if (m && m[1] === LONG) {
        if (!m[2]) return json(200, { data: { id: `solana_${LONG}`, attributes: { address: LONG, name: "Long", symbol: "LONG", decimals: 6, price_usd: "0.25", total_reserve_in_usd: "80000", volume_usd: { h24: "5000" } }, relationships: { top_pools: { data: [] } } }, included: [] });
        if (m[2] === "/trades") return json(200, { data: [] });
      }
      return json(404, { errors: [{ status: "404", title: "Not Found" }] });
    }
    if (u.hostname === "rpc.invalid") {
      const req = JSON.parse(String(init?.body ?? "{}"));
      if (req.method === "getSignaturesForAddress") {
        if (req.params?.[0] !== TRADER) return json(200, { jsonrpc: "2.0", id: 1, result: [] });
        const limit = req.params?.[1]?.limit ?? 1000;
        const list = Array.from({ length: Math.min(limit, 50) }, (_, i) => ({ signature: `${"7".repeat(80)}${"ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"[i]}x`, blockTime: now - Math.round((100 * DAY * i) / 49), err: null }));
        return json(200, { jsonrpc: "2.0", id: 1, result: list });
      }
      if (req.method === "getTransaction")
        return json(200, { jsonrpc: "2.0", id: 1, result: { blockTime: now - 100 * DAY, meta: { err: null, innerInstructions: [] }, transaction: { message: { accountKeys: [], instructions: [{ program: "system", parsed: { type: "transfer", info: { source: FUNDER, destination: TRADER, lamports: 1 } } }] } } } });
      return json(200, { jsonrpc: "2.0", id: 1, result: null });
    }
    throw new Error(`unexpected request ${url}`);
  }) as typeof fetch;
  return seen;
}

function wellFormed(t: TraderCheck) {
  expect(t.attribution).toBe(TRADER_ATTRIBUTION);
  expect(t.link).toBe(`https://solscan.io/account/${t.address}`);
  expect(JSON.stringify(t)).not.toMatch(/test-key-not-real/);
  expect(t.points.length).toBeLessThanOrEqual(4);
  for (const p of t.points) expect(p).not.toMatch(/NaN|undefined|null|n\/a|!/);
}

/**
 * Remove every value the answer itself carries, formatted as the points format it; what is left must hold
 * no number at all. A number in a point that is not in the answer would survive this and fail the test.
 */
function leftoverNumbers(t: TraderCheck): string[] {
  const usdc = t.topHoldings.find((h) => h.mint === USDC_MINT);
  const facts = [
    t.holdingsUsd !== null ? usd(t.holdingsUsd) : null,
    t.realizedPnlUsd !== null ? usd(t.realizedPnlUsd) : null,
    t.tokensTraded !== null ? count(t.tokensTraded) : null,
    t.signaturesSeen !== null ? count(t.signaturesSeen) : null,
    t.firstSeenAt ? ago(t.firstSeenAt) : null,
    t.funder ? short(t.funder) : null,
    usdc ? usd(usdc.valueUsd) : null,
    usdc?.amount != null ? usdc.amount.toLocaleString("en-US", { maximumFractionDigits: usdc.amount >= 100 ? 0 : 2 }) : null,
    "1,000", // "more than 1,000 transactions" is the trace's own limit
    "1 USD", // "worth 1 USD or more" is the balances query's own floor
    "10 largest", // the holdings page size
  ].filter((x): x is string => typeof x === "string" && x.length > 0);
  return t.points.map((p) => facts.reduce((s, x) => s.split(x).join(""), p)).filter((p) => /\d/.test(p));
}

describe("checkTrader with a fake Coingecko and Solana", () => {
  it("reads a wallet's history, holdings and profit, and its long-tail holdings", async () => {
    fakeNetwork();
    const t = await checkTrader(TRADER, { config: liveConfig });
    wellFormed(t);
    expect(t).toMatchObject({
      address: TRADER,
      party: "seller",
      found: true,
      signaturesSeen: 50,
      moreThanLimit: false,
      funder: FUNDER,
      holdingsUsd: 5250.75,
      realizedPnlUsd: 12500.4,
      unrealizedPnlUsd: -300,
      tokensTraded: 17,
      dataMode: "live",
    });
    expect(Date.now() - Date.parse(t.firstSeenAt!)).toBeGreaterThan(99 * DAY * 1000);
    expect(t.recentTx).toHaveLength(5);
    expect(t.recentTx[0]!.url).toMatch(/^https:\/\/solscan\.io\/tx\//);
    expect(t.topHoldings[0]).toEqual({ mint: USDC_MINT, symbol: "USDC", amount: 3000.5, valueUsd: 3000.2 });
    // USDC and SOL are not the long tail; LONG is, and it was checked
    expect(t.longTail.map((h) => h.symbol)).toEqual(["LONG"]);
    expect(t.longTail[0]!.verdictLabel).toBeTypeOf("string");
    expect(t.longTail[0]!.reportUrl).toBe(`/t/${LONG}`);
    expect(t.calls.some((c) => c.path.startsWith(`/onchain/networks/solana/tokens/${LONG}`))).toBe(true);
    expect(t.notes).toEqual([]);
  });

  it("writes the seller's points from its history, and the buyer's from whether it can pay", async () => {
    fakeNetwork();
    const seller = await checkTrader(TRADER, { party: "seller", config: liveConfig });
    const buyer = await checkTrader(TRADER, { party: "buyer", config: liveConfig });
    wellFormed(seller);
    wellFormed(buyer);
    // the same facts either way
    const facts = (t: TraderCheck) => ({ ...t, party: "", points: [], checkedAt: "", calls: [], firstSeenAt: t.firstSeenAt?.slice(0, 13) });
    expect(facts(buyer)).toEqual(facts(seller));
    expect(seller.points).toEqual([
      `First seen on Solana mainnet ${ago(seller.firstSeenAt)}, with 50 transactions.`,
      `Its first SOL came from ${short(FUNDER)}.`,
      "Realized profit and loss on Solana: +$12.5K across 17 tokens (Coingecko).",
      "Holds $5.25K in tokens on Solana mainnet (Coingecko).",
    ]);
    expect(buyer.points).toEqual([
      "Holds $5.25K in tokens on Solana mainnet (Coingecko).",
      "Holds 3,001 USDC on Solana mainnet, worth $3K.",
      `First seen on Solana mainnet ${ago(buyer.firstSeenAt)}, with 50 transactions.`,
    ]);
    for (const t of [seller, buyer]) {
      expect(t.points.length).toBeGreaterThanOrEqual(2);
      expect(leftoverNumbers(t), t.party).toEqual([]);
    }
  });

  it("leaves out a point whose fact is missing, and never fills it in", () => {
    const base: Omit<TraderCheck, "points"> = {
      address: TRADER,
      party: "seller",
      found: true,
      link: "",
      firstSeenAt: null,
      signaturesSeen: null,
      moreThanLimit: false,
      funder: null,
      recentTx: [],
      holdingsUsd: 40,
      topHoldings: [{ mint: SOL_MINT, symbol: "SOL", amount: 0.5, valueUsd: 40 }],
      realizedPnlUsd: null,
      unrealizedPnlUsd: null,
      tokensTraded: null,
      longTail: [],
      notes: [],
      calls: [],
      dataMode: "replay",
      recordedAt: null,
      checkedAt: "",
      attribution: TRADER_ATTRIBUTION,
    };
    expect(traderPoints(base)).toEqual(["Holds $40 in tokens on Solana mainnet (Coingecko)."]);
    expect(traderPoints({ ...base, party: "buyer" })).toEqual(["Holds $40 in tokens on Solana mainnet (Coingecko).", "Holds no USDC worth 1 USD or more on Solana mainnet."]);
    const ten = Array.from({ length: 10 }, () => ({ mint: SOL_MINT, symbol: "SOL", amount: 1, valueUsd: 4 }));
    expect(traderPoints({ ...base, party: "buyer", topHoldings: ten })[1]).toBe("USDC is not among its 10 largest holdings on Solana mainnet.");
    expect(traderPoints({ ...base, signaturesSeen: 1200, moreThanLimit: true })[0]).toBe("More than 1,000 transactions on Solana mainnet.");
    expect(traderPoints({ ...base, found: false })).toEqual([]);
  });

  it("finds nothing for a devnet-only agent, and says its Tessera record decides", async () => {
    const seen = fakeNetwork();
    for (const party of ["seller", "buyer"] as const) {
      const t = await checkTrader(DEVNET_AGENT, { party, config: liveConfig });
      wellFormed(t);
      expect(t.found).toBe(false);
      expect(t.points).toEqual([]);
      expect(t.notes).toEqual([NO_MAINNET_HISTORY_NOTE]);
      expect(NO_MAINNET_HISTORY_NOTE).toBe("No mainnet history in Coingecko's data. Tessera agents on devnet are judged by their Tessera record above.");
      expect(t).toMatchObject({ signaturesSeen: 0, holdingsUsd: 0, topHoldings: [], realizedPnlUsd: null, longTail: [], funder: null });
    }
    expect(seen.some((u) => u.includes(DEVNET_AGENT))).toBe(true);
  });

  it("refuses an address that is not Solana's and a party it does not know", async () => {
    fakeNetwork();
    await expect(checkTrader("0xabc", { config: liveConfig })).rejects.toThrow(/Solana address/);
    await expect(checkTrader(TRADER, { party: "arbiter" as never, config: liveConfig })).rejects.toThrow(/seller.*buyer/);
  });

  it("stops with the abort reason", async () => {
    let started = 0;
    globalThis.fetch = (() => {
      started += 1;
      return Promise.reject(new Error("should not be called"));
    }) as typeof fetch;
    const stop = new AbortController();
    stop.abort(new Error("gave up"));
    await expect(checkTrader(TRADER, { config: liveConfig, signal: stop.signal })).rejects.toThrow("gave up");
    expect(started).toBe(0);
  });
});

describe("checkTrader from the recorded data", () => {
  it("reads a recorded wallet from Coingecko and makes no Solana call", async () => {
    const t = await checkTrader(RECORDED_WALLET, { party: "seller", config });
    wellFormed(t);
    expect(t.dataMode).toBe("replay");
    expect(t.recordedAt).toMatch(/^2026-/);
    expect(t.found).toBe(true);
    expect(t.holdingsUsd).toBeGreaterThan(0);
    expect(t.realizedPnlUsd).not.toBeNull();
    expect(t.signaturesSeen).toBeNull();
    expect(t.calls.some((c) => c.service === "solana-rpc")).toBe(false);
    expect(t.notes.join(" ")).toMatch(/replay mode/);
    // a holding nobody recorded is "not checked", never "no such token"
    expect(t.longTail.length).toBeGreaterThan(0);
    for (const h of t.longTail) expect(h.verdict !== null || /replay mode/.test(h.error ?? ""), h.symbol).toBe(true);
    expect(t.points.length).toBeGreaterThanOrEqual(2);
    expect(leftoverNumbers(t)).toEqual([]);
    const buyer = await checkTrader(RECORDED_WALLET, { party: "buyer", config });
    expect(buyer.points[1]).toMatch(/USDC on Solana mainnet, worth/);
    expect(leftoverNumbers(buyer)).toEqual([]);
  });

  it("says a wallet nobody recorded is unknown, not that it has no history", async () => {
    const t = await checkTrader(TRADER, { config });
    expect(t.found).toBe(false);
    expect(t.notes.join(" ")).not.toContain(NO_MAINNET_HISTORY_NOTE);
    expect(t.notes.join(" ")).toMatch(/could not be read/);
    expect(t.points).toEqual([]);
  });
});
