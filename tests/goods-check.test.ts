// The goods check tells a buyer whether to release money held in escrow, so it is tested on the real
// recorded delivery (vera's fact check of TRUMP) and, with a fake Coingecko and Solana behind fetch,
// on every kind of claim it reads: tokens, wallets, numbers next to a token, and transactions.
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig, type EngineConfig } from "../src/engine/config";
import { factCheck, factCheckProblem, type FactCheck } from "../src/engine/fact-check";
import {
  CHANGED_SHARE_BPS,
  changeTwoNumbers,
  checkGoods,
  getGoodsExamples,
  GOODS_ADVICE,
  GOODS_ATTRIBUTION,
  GOODS_EXAMPLES,
  goodsVerdict,
  TWO_CHANGED_NOTE,
  type GoodsCheck,
} from "../src/engine/goods-check";

const fixturesDir = path.join(process.cwd(), "fixtures", "recorded");
const config = loadConfig({ UNDERTOW_DATA: "replay", UNDERTOW_FIXTURES: fixturesDir } as unknown as NodeJS.ProcessEnv);
/** A live config pointed at nowhere: every request goes through the fetch the test puts in place. */
const liveConfig: EngineConfig = { ...config, mode: "live", cgKey: "test-key-not-real", cgBase: "https://coingecko.invalid/api/v3", rpcUrl: "https://rpc.invalid" };

const TRUMP_MINT = "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN";
const TOK = `Tok${"1".repeat(40)}`;
const WALLET = `Wxt${"1".repeat(40)}`;
const EMPTY = `Emp${"1".repeat(40)}`;
const SIG_OK = `${"2".repeat(80)}Gk`;
const SIG_OTHER = `${"3".repeat(80)}Ht`;
const SIG_MISSING = `${"4".repeat(80)}Ms`;
/** Base58 has no 0, O, I or l, so made-up addresses and signatures take their letters from here. */
const B58_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const sigN = (n: number) => `${"5".repeat(80)}${B58_LETTERS[n]}x`;
const addrN = (n: number) => `Ad${B58_LETTERS[n]}${"1".repeat(40)}`;

/** Every claim cites calls that are in the log, and the answer carries what it must. */
function wellFormed(r: GoodsCheck) {
  const ids = new Set(r.calls.map((c) => c.id));
  const claimIds = new Set<string>();
  for (const c of r.claims) {
    expect(c.id).toMatch(/^[a-z-]+-\d+$/);
    expect(claimIds.has(c.id), `claim id ${c.id} twice`).toBe(false);
    claimIds.add(c.id);
    expect(["token", "price", "liquidity", "volume", "real-share", "transaction", "wallet", "structure"]).toContain(c.kind);
    expect(["confirmed", "differs", "false", "not-found", "not-checked"]).toContain(c.status);
    expect(c.text.length).toBeGreaterThan(5);
    expect(c.text).not.toMatch(/\{[a-z_.]+\}|NaN|undefined|!/);
    for (const id of c.callIds) expect(ids.has(id), `${c.id} cites ${id}`).toBe(true);
  }
  expect(r.verdict).toBe(goodsVerdict(r.claims));
  expect(r.advice).toBe(GOODS_ADVICE[r.role][r.verdict]);
  expect(r.attribution).toBe(GOODS_ATTRIBUTION);
  expect(JSON.stringify(r)).not.toMatch(/test-key-not-real/);
}
const byKind = (r: GoodsCheck, kind: string) => r.claims.filter((c) => c.kind === kind);

// ---------- the verdict rule ----------

describe("goodsVerdict", () => {
  it("false beats partly beats holds beats nothing", () => {
    expect(goodsVerdict([])).toBe("nothing-to-check");
    expect(goodsVerdict([{ kind: "price", status: "not-checked" }])).toBe("nothing-to-check");
    expect(goodsVerdict([{ kind: "price", status: "confirmed" }])).toBe("holds");
    expect(goodsVerdict([{ kind: "price", status: "confirmed" }, { kind: "wallet", status: "not-found" }])).toBe("holds"); // an empty wallet is not a wrong claim
    expect(goodsVerdict([{ kind: "price", status: "confirmed" }, { kind: "transaction", status: "not-found" }])).toBe("partly");
    expect(goodsVerdict([{ kind: "token", status: "not-found" }])).toBe("partly");
    expect(goodsVerdict([{ kind: "volume", status: "differs" }, { kind: "price", status: "confirmed" }])).toBe("partly");
    expect(goodsVerdict([{ kind: "volume", status: "differs" }, { kind: "price", status: "false" }])).toBe("false");
  });
});

// ---------- the examples, from the recorded data ----------

describe("the goods examples, from the recorded data", () => {
  it("builds the three examples, with stable ids and no hand-written numbers", async () => {
    const ex = await getGoodsExamples(config);
    expect(ex.map((x) => x.id)).toEqual(["as-delivered", "two-changed", "summary"]);
    expect(GOODS_EXAMPLES.map((x) => x.id)).toEqual(["as-delivered", "two-changed", "summary"]);
    const [a, b, c] = ex as [(typeof ex)[number], (typeof ex)[number], (typeof ex)[number]];
    // example 1 is the real fact check of TRUMP on the recorded data
    const fc = await factCheck("TRUMP", { config });
    expect({ ...(a.deliverable as FactCheck), checkedAt: "" }).toEqual({ ...fc, checkedAt: "" });
    expect(factCheckProblem(a.deliverable, "TRUMP")).toBeUndefined();
    expect(a.sku).toBe("token-check");
    expect(a.input).toEqual({ token: "TRUMP" });
    // example 2 is example 1 with two numbers changed, still a valid fact check in shape
    const d1 = a.deliverable as FactCheck;
    const d2 = b.deliverable as FactCheck;
    expect(b.note).toBe(TWO_CHANGED_NOTE);
    expect(b.note).toBe("We changed two numbers in a real fact check to show what the check catches.");
    expect(Number(d2.market.priceUsd)).toBeCloseTo(Number(d1.market.priceUsd) * 3, 9);
    // The real share moves by 50 points whatever the split, and the three shares still add up.
    expect(Math.abs(d2.volume.realBps - d1.volume.realBps)).toBe(CHANGED_SHARE_BPS);
    const split = (realBps: number, botBps: number, roundTripBps: number) => {
      const x = structuredClone(d1);
      x.volume = { ...x.volume, realBps, botBps, roundTripBps };
      const v = changeTwoNumbers(x).volume;
      expect(v.realBps + v.botBps + v.roundTripBps).toBe(10_000);
      expect(Math.min(v.realBps, v.botBps, v.roundTripBps)).toBeGreaterThanOrEqual(0);
      expect(Math.abs(v.realBps - realBps)).toBe(CHANGED_SHARE_BPS);
      expect(factCheckProblem(changeTwoNumbers(x), "TRUMP")).toBeUndefined();
      return [v.realBps, v.botBps, v.roundTripBps];
    };
    expect(split(3916, 5018, 1066)).toEqual([8916, 18, 1066]); // bots lead
    expect(split(5018, 3916, 1066)).toEqual([18, 8916, 1066]); // real traders lead
    expect(split(1800, 1800, 6400)).toEqual([6800, 0, 3200]); // mostly round trips: seen live on 15 Dec 2026, when a swap of the two changed nothing
    expect(split(0, 0, 10_000)).toEqual([5000, 0, 5000]);
    expect(split(10_000, 0, 0)).toEqual([5000, 5000, 0]);
    expect(split(4999, 1, 5000)).toEqual([9999, 0, 1]);
    expect({ ...d2, market: d1.market, volume: d1.volume }).toEqual(d1);
    expect(factCheckProblem(d2, "TRUMP")).toBeUndefined();
    expect(changeTwoNumbers(d1)).toEqual(d2);
    // example 3 is text
    expect(c.deliverable).toEqual({ summary: expect.any(String) });
    expect(JSON.stringify(c.deliverable)).not.toMatch(/\d/);
    // each caller gets its own copy
    (a.deliverable as FactCheck).market.priceUsd = "1";
    expect(((await getGoodsExamples(config))[0]!.deliverable as FactCheck).market.priceUsd).toBe(fc.market.priceUsd);
  });

  it("the delivery as made holds, and every claim is read from Coingecko", async () => {
    const [a] = await getGoodsExamples(config);
    const r = await checkGoods(a!.deliverable, { sku: a!.sku, input: a!.input, config });
    wellFormed(r);
    expect(r.verdict).toBe("holds");
    expect(r.advice).toBe("The goods hold up. Release the payment.");
    expect(r.role).toBe("buyer");
    expect(r.dataMode).toBe("replay");
    expect(r.recordedAt).toMatch(/^2026-/);
    expect(r.token).toEqual({ mint: TRUMP_MINT, symbol: "TRUMP", name: "OFFICIAL TRUMP" });
    expect(byKind(r, "structure")[0]).toMatchObject({ status: "confirmed" });
    expect(byKind(r, "token")[0]).toMatchObject({ status: "confirmed", found: "TRUMP", link: `https://solscan.io/token/${TRUMP_MINT}` });
    for (const k of ["price", "liquidity", "volume", "real-share"]) {
      const c = byKind(r, k)[0]!;
      expect(c.status, k).toBe("confirmed");
      expect(c.callIds.length, k).toBeGreaterThan(0);
    }
    expect(r.calls.some((c) => c.service === "solana-rpc")).toBe(false);
  });

  it("catches the two changed numbers: the price is false, and so is the real-volume share", async () => {
    const [, b] = await getGoodsExamples(config);
    const r = await checkGoods(b!.deliverable, { sku: b!.sku, input: b!.input, config });
    wellFormed(r);
    expect(r.verdict).toBe("false");
    expect(r.advice).toBe("The goods do not hold up. Dispute while the money is still in escrow.");
    expect(byKind(r, "structure")[0]!.status).toBe("confirmed"); // the shape is fine: only the numbers lie
    const p = byKind(r, "price")[0]!;
    expect(p.status).toBe("false");
    expect(p.text).toMatch(/200\.0% apart/);
    expect(byKind(r, "real-share")[0]!.status).toBe("false");
    expect(byKind(r, "liquidity")[0]!.status).toBe("confirmed");
    expect(byKind(r, "volume")[0]!.status).toBe("confirmed");
  });

  it("a text summary has nothing to check, and makes no call", async () => {
    const [, , c] = await getGoodsExamples(config);
    const r = await checkGoods(c!.deliverable, { config });
    wellFormed(r);
    expect(r.verdict).toBe("nothing-to-check");
    expect(r.claims).toEqual([]);
    expect(r.calls).toEqual([]);
    expect(r.token).toBeNull();
  });

  it("gives the buyer and the seller the same verdict and claims, each with its own advice", async () => {
    const ex = await getGoodsExamples(config);
    const strip = (x: GoodsCheck) => ({ ...x, role: "", advice: "", checkedAt: "", claims: x.claims.map((c) => ({ ...c, text: c.text.replace(/made [^.]* ago/, "") })) });
    const sellerAdvice: Record<string, string> = {
      "as-delivered": "Your delivery holds up against Coingecko and Solana. Deliver it.",
      "two-changed": "Your delivery does not hold up. Fix it before you deliver, or the buyer can dispute and get the money back.",
      summary: "This delivery makes no claim Coingecko or Solana can check, so a buyer's check has nothing to test either.",
    };
    for (const e of ex) {
      const buyer = await checkGoods(e.deliverable, { role: "buyer", sku: e.sku, input: e.input, config });
      const seller = await checkGoods(e.deliverable, { role: "seller", sku: e.sku, input: e.input, config });
      wellFormed(seller);
      expect(seller.role).toBe("seller");
      expect(buyer.role).toBe("buyer");
      expect(seller.verdict, e.id).toBe(buyer.verdict);
      expect(strip(seller), e.id).toEqual(strip(buyer));
      expect(seller.advice, e.id).toBe(sellerAdvice[e.id]);
      expect(buyer.advice).not.toBe(seller.advice);
    }
    expect(GOODS_ADVICE.seller.partly).toBe("Some claims are off. Fix them before you deliver; a buyer who checks can dispute.");
    expect(GOODS_ADVICE.buyer.partly).toBe("Some claims are off. Read them before you release.");
    expect(GOODS_ADVICE.buyer["nothing-to-check"]).toBe("This delivery makes no claim Coingecko or Solana can check (a summary or a picture, say).");
  });

  it("calls a delivery that is not what the sku promised false, and refuses a role it does not know", async () => {
    const r = await checkGoods({ summary: "here is your token check" }, { sku: "token-check", input: { token: "TRUMP" }, config });
    wellFormed(r);
    expect(r.verdict).toBe("false");
    expect(byKind(r, "structure")[0]!.text).toMatch(/not a valid token fact check: kind is not/);
    const [a] = await getGoodsExamples(config);
    const other = await checkGoods(a!.deliverable, { sku: "token-check", input: { token: "BONK" }, config });
    expect(other.verdict).toBe("false");
    expect(byKind(other, "structure")[0]!.text).toMatch(/different query/);
    await expect(checkGoods({}, { role: "arbiter" as never, config })).rejects.toThrow(/buyer.*seller/);
  });

  it("reads a delivery sent as a JSON string, and one inside an envelope", async () => {
    const [a] = await getGoodsExamples(config);
    const asText = await checkGoods(JSON.stringify(a!.deliverable), { config });
    expect(asText.verdict).toBe("holds");
    const wrapped = await checkGoods({ result: a!.deliverable }, { config });
    expect(wrapped.verdict).toBe("holds");
    expect(byKind(wrapped, "structure")[0]!.status).toBe("confirmed");
  });

  it("in replay mode, says transactions were not re-read on Solana instead of calling it", async () => {
    const r = await checkGoods({ trades: [{ tx: SIG_OK, wallet: WALLET }] }, { config });
    wellFormed(r);
    const t = byKind(r, "transaction")[0]!;
    expect(t.status).toBe("not-checked");
    expect(t.text).toMatch(/replay mode/);
    expect(t.link).toBe(`https://solscan.io/tx/${SIG_OK}`);
    expect(r.calls.some((c) => c.service === "solana-rpc")).toBe(false);
    // an address nobody recorded is not called "not found": it was not checked
    const w = byKind(r, "wallet")[0]!;
    expect(w.status).toBe("not-checked");
    expect(w.text).toMatch(/recorded Coingecko data/);
    expect(r.verdict).toBe("nothing-to-check");
  });
});

// ---------- with a fake network behind fetch ----------

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

interface FakeToken {
  symbol: string;
  name: string;
  price: number;
  reserve: number;
  volume: number;
  fdv: number;
}
// The Coingecko client caches by path for the whole file, so each mint has one set of data in every test.
const TOKENS: Record<string, FakeToken> = {
  [TOK]: { symbol: "TOK", name: "Tok Token", price: 2, reserve: 50_000, volume: 120_000, fdv: 2_000_000 },
  [TRUMP_MINT]: { symbol: "TRUMP", name: "OFFICIAL TRUMP", price: 0.8, reserve: 4_000_000, volume: 15_000_000, fdv: 800_000_000 },
};
/** 40 buys by 40 different wallets: all of it real volume. */
function fakeTrades(mint: string) {
  const now = Date.now();
  return Array.from({ length: 40 }, (_, i) => ({
    attributes: {
      tx_hash: `${"6".repeat(80)}${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}`,
      tx_from_address: `Buyer${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}${"1".repeat(36)}`,
      kind: "buy",
      from_token_address: "other",
      to_token_address: mint,
      from_token_amount: "0",
      to_token_amount: "50",
      price_from_in_usd: null,
      price_to_in_usd: "2",
      volume_in_usd: "100",
      block_timestamp: new Date(now - i * 60_000).toISOString(),
      block_number: 1000 - i,
      pool_address: null,
      pool_dex: null,
    },
  }));
}

function fakeNetwork(opts: { hang?: boolean } = {}) {
  const seen: string[] = [];
  const rpcMethods: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    seen.push(url);
    if (opts.hang)
      return new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
    const u = new URL(url);
    if (u.hostname === "coingecko.invalid") {
      const p = u.pathname.replace(/^\/api\/v3/, "");
      if (p === "/onchain/search/pools") {
        const q = (u.searchParams.get("query") ?? "").toUpperCase();
        const hit = Object.entries(TOKENS).filter(([, t]) => t.symbol === q);
        return json(200, {
          data: hit.map(([mint]) => ({ attributes: { address: `Pool${mint.slice(4)}`, name: `${q} / SOL`, reserve_in_usd: "50000", volume_usd: { h24: "1000" } }, relationships: { base_token: { data: { id: `solana_${mint}` } }, dex: { data: { id: "raydium" } } } })),
          included: hit.map(([mint, t]) => ({ id: `solana_${mint}`, attributes: { symbol: t.symbol, name: t.name, coingecko_coin_id: t.symbol.toLowerCase() } })),
        });
      }
      let m = /^\/onchain\/networks\/solana\/tokens\/([^/]+)(\/.*)?$/.exec(p);
      if (m) {
        const t = TOKENS[m[1]!];
        if (!t) return json(404, { errors: [{ status: "404", title: "Not Found" }] });
        const rest = m[2] ?? "";
        if (rest === "")
          return json(200, { data: { id: `solana_${m[1]}`, attributes: { address: m[1], name: t.name, symbol: t.symbol, decimals: 6, price_usd: String(t.price), total_reserve_in_usd: String(t.reserve), volume_usd: { h24: String(t.volume) }, fdv_usd: String(t.fdv), market_cap_usd: null }, relationships: { top_pools: { data: [] } } }, included: [] });
        if (rest === "/trades" || rest === "/trades/range") return json(200, { data: fakeTrades(m[1]!) });
        return json(404, { errors: [{ status: "404", title: "Not Found" }] });
      }
      m = /^\/onchain\/wallets\/([^/]+)\/balances$/.exec(p);
      if (m) {
        if (m[1] === WALLET) return json(200, { data: { attributes: { total_value_usd: "1234.5", balances: [{ symbol: "USDC", value_usd: "1000" }] } } });
        return json(200, { data: { attributes: { total_value_usd: "0", balances: [] } } });
      }
      return json(404, { errors: [{ status: "404", title: "Not Found" }] });
    }
    if (u.hostname === "rpc.invalid") {
      const req = JSON.parse(String(init?.body ?? "{}"));
      rpcMethods.push(req.method);
      if (req.method === "getTransaction") {
        const sig = req.params?.[0];
        if (sig === SIG_MISSING) return json(200, { jsonrpc: "2.0", id: 1, result: null });
        const signer = sig === SIG_OTHER ? EMPTY : WALLET;
        return json(200, { jsonrpc: "2.0", id: 1, result: { blockTime: Math.floor(Date.now() / 1000) - 3600, meta: { err: null }, transaction: { message: { accountKeys: [{ pubkey: signer, signer: true }, { pubkey: TOK, signer: false }] } } } });
      }
      return json(200, { jsonrpc: "2.0", id: 1, result: null });
    }
    throw new Error(`unexpected request ${url}`);
  }) as typeof fetch;
  return { seen, rpcMethods };
}

describe("checkGoods on any delivery", () => {
  const goods = (priceUsd: number, trades: Array<{ tx: string; wallet: string }>) => ({
    report: "Tok is up today",
    token: { mint: TOK, symbol: "TOK" },
    market: { priceUsd, liquidityUsd: 52_000, volume24h: "118000", realShare: 0.98 },
    trades,
  });

  it("holds when the token, its numbers and its transactions are all true", async () => {
    const net = fakeNetwork();
    const r = await checkGoods(goods(2.02, [{ tx: SIG_OK, wallet: WALLET }]), { config: liveConfig });
    wellFormed(r);
    expect(r.verdict).toBe("holds");
    expect(r.dataMode).toBe("live");
    expect(r.token).toEqual({ mint: TOK, symbol: "TOK", name: "Tok Token" });
    expect(byKind(r, "token")[0]).toMatchObject({ status: "confirmed", found: "TOK" });
    expect(byKind(r, "token")[0]!.text).toMatch(/^token: TOK, real\./);
    expect(byKind(r, "price")[0]).toMatchObject({ status: "confirmed", found: "$2" });
    expect(byKind(r, "liquidity")[0]!.status).toBe("confirmed");
    expect(byKind(r, "volume")[0]!.status).toBe("confirmed");
    expect(byKind(r, "real-share")[0]).toMatchObject({ status: "confirmed", found: "100%" });
    const tx = byKind(r, "transaction")[0]!;
    expect(tx).toMatchObject({ status: "confirmed", link: `https://solscan.io/tx/${SIG_OK}` });
    expect(tx.callIds[0]).toMatch(/^r\d+$/);
    // the wallet beside the signature is checked too: it holds tokens
    expect(byKind(r, "wallet")[0]).toMatchObject({ status: "confirmed", found: "a wallet with history", link: `https://solscan.io/account/${WALLET}` });
    expect(net.rpcMethods).toEqual(["getTransaction"]);
  });

  it("calls the goods false when the price is three times Coingecko's", async () => {
    fakeNetwork();
    const r = await checkGoods(goods(6, []), { config: liveConfig, role: "seller" });
    wellFormed(r);
    expect(r.verdict).toBe("false");
    expect(r.advice).toBe("Your delivery does not hold up. Fix it before you deliver, or the buyer can dispute and get the money back.");
    expect(byKind(r, "price")[0]).toMatchObject({ status: "false", found: "$2" });
  });

  it("calls a price 10% off 'differs', and the goods partly true", async () => {
    fakeNetwork();
    const r = await checkGoods(goods(2.2, []), { config: liveConfig });
    expect(byKind(r, "price")[0]!.status).toBe("differs");
    expect(r.verdict).toBe("partly");
  });

  it("finds a missing signature and a receipt the named wallet did not sign: partly true", async () => {
    fakeNetwork();
    const r = await checkGoods(goods(2, [{ tx: SIG_OK, wallet: WALLET }, { tx: SIG_MISSING, wallet: WALLET }, { tx: SIG_OTHER, wallet: WALLET }]), { config: liveConfig });
    wellFormed(r);
    const tx = byKind(r, "transaction");
    expect(tx.map((c) => c.status)).toEqual(["confirmed", "not-found", "differs"]);
    expect(tx[1]!.text).toBe("Solana mainnet has no transaction with this signature.");
    expect(tx[2]!.text).toMatch(/did not sign it/);
    expect(r.verdict).toBe("partly");
    expect(r.advice).toBe("Some claims are off. Read them before you release.");
  });

  it("resolves a ticker and compares the numbers beside it", async () => {
    fakeNetwork();
    const r = await checkGoods({ symbol: "TOK", priceUsd: "2.01", fdv: 2_050_000 }, { config: liveConfig });
    wellFormed(r);
    expect(byKind(r, "token")[0]).toMatchObject({ status: "confirmed", link: `https://solscan.io/token/${TOK}` });
    expect(byKind(r, "price").map((c) => c.status)).toEqual(["confirmed", "confirmed"]);
    expect(r.verdict).toBe("holds");
    const none = await checkGoods({ symbol: "NOSUCH", priceUsd: 1 }, { config: liveConfig });
    expect(byKind(none, "token")[0]!.status).toBe("not-found");
    expect(byKind(none, "price")).toEqual([]); // a number beside no known token is not a claim
    expect(none.verdict).toBe("partly");
  });

  it("names a symbol that does not match its mint", async () => {
    fakeNetwork();
    const r = await checkGoods({ token: { mint: TOK, symbol: "USDC" } }, { config: liveConfig });
    const differs = byKind(r, "token").find((c) => c.status === "differs")!;
    expect(differs.text).toMatch(/calls it TOK/);
    expect(r.verdict).toBe("partly");
  });

  it("tells an address that is nothing apart from a wallet with history", async () => {
    fakeNetwork();
    const r = await checkGoods({ paidTo: WALLET, mint: EMPTY }, { config: liveConfig });
    wellFormed(r);
    expect(byKind(r, "wallet")[0]).toMatchObject({ status: "confirmed" });
    const nothing = byKind(r, "token")[0]!; // under a token-like key, so it is a token claim
    expect(nothing.status).toBe("not-found");
    expect(nothing.text).toMatch(/^Not found on Solana mainnet in Coingecko's data/);
    expect(r.verdict).toBe("partly");
  });

  it("checks at most 10 addresses and 8 signatures, and says how many it left", async () => {
    const net = fakeNetwork();
    const delivery = { wallets: Array.from({ length: 12 }, (_, i) => addrN(i)), txs: Array.from({ length: 11 }, (_, i) => sigN(i)) };
    const r = await checkGoods(delivery, { config: liveConfig });
    wellFormed(r);
    expect(net.rpcMethods.filter((m) => m === "getTransaction")).toHaveLength(8);
    expect(net.seen.filter((u) => u.includes("/onchain/networks/solana/tokens/"))).toHaveLength(10);
    const left = r.claims.filter((c) => c.status === "not-checked").map((c) => c.text);
    expect(left).toContain("3 more signatures not checked: the check reads at most 8.");
    expect(left).toContain("2 more addresses not checked: the check reads at most 10.");
  });

  it("never throws on odd goods", async () => {
    fakeNetwork();
    const loop: Record<string, unknown> = { a: 1 };
    loop.self = loop;
    let deep: unknown = { tx: SIG_OK };
    for (let i = 0; i < 20; i++) deep = { next: deep };
    const odd: unknown[] = [undefined, null, 0, NaN, "", "   ", "not json {", "[1,2", true, [], {}, loop, deep, Array.from({ length: 1000 }, (_, i) => i), { n: 10n }, { f: () => 1 }, Symbol("x"), "x".repeat(300_000), { price: "cheap", token: "a b c" }];
    for (const d of odd) {
      const r = await checkGoods(d, { config: liveConfig });
      wellFormed(r);
      expect(["nothing-to-check", "holds", "partly"], String(typeof d)).toContain(r.verdict);
    }
    const big = await checkGoods(Array.from({ length: 1000 }, (_, i) => i), { config: liveConfig });
    expect(big.claims.map((c) => c.text)).toContain("The delivery has more than 400 values; the rest was not read.");
    const tooDeep = await checkGoods(deep, { config: liveConfig });
    expect(tooDeep.claims.map((c) => c.text)).toContain("Parts nested deeper than 6 levels were not read.");
    expect(byKind(tooDeep, "transaction")).toEqual([]);
  });

  it("checks a live fact check's receipts on Solana", async () => {
    const net = fakeNetwork();
    const recorded = await factCheck("TRUMP", { config });
    const live: FactCheck = {
      ...recorded,
      market: { priceUsd: "0.81", liquidityUsd: 4_100_000, volume24hUsd: 14_000_000, fdvUsd: 810_000_000 },
      volume: { ...recorded.volume, realBps: 10_000, botBps: 0, roundTripBps: 0 },
      receipts: { checked: 2, matched: 2, mismatched: 0, unavailable: 0, trades: [{ tx: SIG_OK, wallet: WALLET, side: "buy", status: "match" }, { tx: SIG_MISSING, wallet: WALLET, side: "sell", status: "match" }] },
      sources: { ...recorded.sources, mode: "live", recordedAt: null },
    };
    expect(factCheckProblem(live, "TRUMP")).toBeUndefined();
    const r = await checkGoods(live, { sku: "token-check", input: { token: "TRUMP" }, config: liveConfig });
    wellFormed(r);
    expect(byKind(r, "structure")[0]!.status).toBe("confirmed");
    expect(byKind(r, "price")[0]!.status).toBe("confirmed");
    expect(byKind(r, "real-share")[0]!.status).toBe("confirmed");
    // The share is re-read on the trades the delivery measured: the latest up to its newest trade, not the latest now.
    const to = Math.floor(Date.parse(live.volume.to) / 1000);
    const latest = net.seen.map((u) => new URL(u)).find((u) => u.pathname.endsWith(`/tokens/${TRUMP_MINT}/trades/range`) && u.searchParams.get("to") === String(to));
    expect(latest?.searchParams.get("from")).toBe(String(to - 86_400));
    expect(net.seen.some((u) => new URL(u).pathname.endsWith(`/tokens/${TRUMP_MINT}/trades`))).toBe(false);
    expect(byKind(r, "real-share")[0]!.text).toMatch(/the same trades the delivery measured/);
    expect(byKind(r, "transaction").map((c) => c.status)).toEqual(["confirmed", "not-found"]);
    expect(r.verdict).toBe("partly");
  });

  it("calls a price far off false in fresh goods, and only 'differs' in goods made hours ago", async () => {
    fakeNetwork();
    const recorded = await factCheck("TRUMP", { config });
    const at = (msAgo: number): FactCheck => ({
      ...recorded,
      checkedAt: new Date(Date.now() - msAgo).toISOString(),
      market: { ...recorded.market, priceUsd: "2.4" }, // three times the fake Coingecko price
      volume: { ...recorded.volume, realBps: 10_000, botBps: 0, roundTripBps: 0 }, // the fake tape is all real
      receipts: { checked: 0, matched: 0, mismatched: 0, unavailable: 0, trades: [] },
      sources: { ...recorded.sources, mode: "live", recordedAt: null },
    });
    const fresh = await checkGoods(at(10 * 60_000), { sku: "token-check", config: liveConfig });
    const old = await checkGoods(at(3 * 3_600_000), { sku: "token-check", config: liveConfig });
    wellFormed(fresh);
    wellFormed(old);
    expect(byKind(fresh, "price")[0]!.status).toBe("false");
    expect(fresh.verdict).toBe("false");
    expect(byKind(old, "price")[0]!.status).toBe("differs");
    expect(byKind(old, "price")[0]!.text).toMatch(/ask for a fresh reading/);
    expect(old.verdict).toBe("partly");
  });

  it("stops with the abort reason, before it starts and while it waits", async () => {
    const net = fakeNetwork({ hang: true });
    const early = new AbortController();
    early.abort(new Error("gave up"));
    await expect(checkGoods({ mint: TOK }, { config: liveConfig, signal: early.signal })).rejects.toThrow("gave up");
    expect(net.seen).toEqual([]);
    const late = new AbortController();
    const p = checkGoods({ mint: TOK, trades: [{ tx: SIG_OK, wallet: WALLET }] }, { config: liveConfig, signal: late.signal });
    setTimeout(() => late.abort(new Error("too slow")), 50);
    await expect(p).rejects.toThrow("too slow");
  });
});

describe("a transaction read once", () => {
  it("is not read from Solana again: the second check logs it as read earlier", async () => {
    const net = fakeNetwork();
    const sig = `${"7".repeat(80)}Rt`;
    const goods = { trades: [{ tx: sig, wallet: WALLET }] };
    const first = await checkGoods(goods, { config: liveConfig });
    const second = await checkGoods(goods, { config: liveConfig });
    wellFormed(first);
    wellFormed(second);
    expect(net.rpcMethods.filter((m) => m === "getTransaction")).toHaveLength(1);
    const [a] = byKind(first, "transaction");
    const [b] = byKind(second, "transaction");
    expect(a!.status).toBe("confirmed");
    expect({ ...b, callIds: [] }).toEqual({ ...a, callIds: [] });
    expect(second.calls.find((c) => c.id === b!.callIds[0])?.path).toBe("getTransaction (read earlier)");
  });
});

// ---------- when Solana's public endpoint refuses ----------

describe("a second Solana endpoint", () => {
  const withBackup: EngineConfig = { ...liveConfig, rpcBackupUrl: "https://backup.invalid" };
  /** The first endpoint answers `status` to every request; the second answers `result`. */
  function refused(status: number, result: unknown) {
    const net = fakeNetwork();
    const inner = globalThis.fetch;
    const asked: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const host = new URL(String(input instanceof Request ? input.url : input)).hostname;
      if (host === "rpc.invalid" || host === "backup.invalid") asked.push(host);
      if (host === "rpc.invalid") return new Response("{}", { status });
      if (host === "backup.invalid") return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), { status: 200 });
      return inner(input as string, init);
    }) as typeof fetch;
    return { net, asked };
  }
  const tx = { blockTime: 1_790_000_000, meta: { err: null }, transaction: { message: { accountKeys: [{ pubkey: WALLET, signer: true }] } } };

  it.each([429, 403])("reads the transaction there when the first one answers %i, and the call log says so", async (status) => {
    const { asked } = refused(status, tx);
    const sig = `${"8".repeat(80)}${status === 429 ? "Ra" : "Rb"}`;
    const r = await checkGoods({ trades: [{ tx: sig, wallet: WALLET }] }, { config: withBackup });
    wellFormed(r);
    const [c] = byKind(r, "transaction");
    expect(c!.status).toBe("confirmed");
    expect(asked).toEqual(["rpc.invalid", "backup.invalid"]);
    expect(r.calls.find((x) => x.id === c!.callIds[0])).toMatchObject({ path: "getTransaction (second public endpoint)", status: 200 });
  });

  it("does not wait for a first endpoint that says nothing: the second one answers within seconds", async () => {
    const inner = fakeNetwork() && globalThis.fetch;
    const asked: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const host = new URL(String(input instanceof Request ? input.url : input)).hostname;
      asked.push(host);
      // A request that hangs, until it is given up.
      if (host === "rpc.invalid") return new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
      if (host === "backup.invalid") return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: tx }), { status: 200 });
      return inner(input as string, init);
    }) as typeof fetch;
    const t0 = Date.now();
    const r = await checkGoods({ trades: [{ tx: `${"8".repeat(80)}Rd`, wallet: WALLET }] }, { config: withBackup });
    expect(byKind(r, "transaction")[0]!.status).toBe("confirmed");
    expect(Date.now() - t0).toBeLessThan(3_000);
    expect(asked.filter((h) => h === "rpc.invalid")).toHaveLength(1);
  }, 15_000);

  it("never takes its empty answer as proof that a transaction does not exist", async () => {
    refused(429, null);
    const r = await checkGoods({ trades: [{ tx: `${"8".repeat(80)}Rc`, wallet: WALLET }] }, { config: withBackup });
    wellFormed(r);
    const [c] = byKind(r, "transaction");
    expect(c).toMatchObject({ status: "not-checked", found: null });
    expect(c!.text).toMatch(/did not answer \(rate limited\)/);
  }, 15_000);
});

// ---------- the examples with a key ----------

describe("the goods examples with a key", () => {
  it("are made live; when the live check fails, the recorded ones stand in", async () => {
    // A live config with its own fixtures key, so the examples kept for the replay tests above are not reused.
    const live: EngineConfig = { ...liveConfig, fixturesDir: `${fixturesDir}${path.sep}.` };
    const asked: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request) => {
      asked.push(String(input instanceof Request ? input.url : input));
      throw new Error("offline");
    }) as typeof fetch;
    const ex = await getGoodsExamples(live);
    expect(asked.length).toBeGreaterThan(0); // it tried the live data first
    expect(ex.map((x) => x.id)).toEqual(["as-delivered", "two-changed", "summary"]);
    expect((ex[0]!.deliverable as FactCheck).sources.mode).toBe("replay");
    expect(factCheckProblem(ex[0]!.deliverable, "TRUMP")).toBeUndefined();
    expect(JSON.stringify(ex)).not.toMatch(/test-key-not-real/);
  });
});
