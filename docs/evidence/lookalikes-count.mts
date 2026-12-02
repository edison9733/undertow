// How docs/evidence/lookalikes-2026-12-02.json was made: Coingecko's on-chain pool search for USDC, USD Coin,
// USDT, Tether and PYUSD on Solana (pages 1-5 each), keeping tokens whose symbol copies USDC, USDT or PYUSD
// with another mint, then each one's price, liquidity and 24 h volume. Needs COINGECKO_API_KEY in .env.
//   npx tsx docs/evidence/lookalikes-count.mts docs/evidence/lookalikes-<date>.json
import { writeFileSync } from "node:fs";
import { loadDotEnv } from "../../src/lib/dotenv.ts";
loadDotEnv();
process.env.UNDERTOW_DATA = "live";
const { loadConfig } = await import("../../src/engine/config.ts");
const { Coingecko } = await import("../../src/engine/cg.ts");
const { Run } = await import("../../src/engine/run.ts");
const cg = new Coingecko(loadConfig(), new Run());
const CANON: Record<string, string> = { USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", PYUSD: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo" };
const norm = (s: string) => String(s ?? "").toUpperCase().replace(/[^A-Z]/g, "");
const queries = ["USDC", "USD Coin", "USDT", "Tether", "PYUSD"];
const found = new Map<string, any>();
let calls = 0;
for (const q of queries) for (const page of [1, 2, 3, 4, 5]) {
  const r = await cg.get(`/onchain/search/pools`, { query: q, network: "solana", include: "base_token,quote_token", page }); calls++;
  const inc = r.data?.included ?? [];
  if (!inc.length) break;
  for (const t of inc) {
    const sym = norm(t.attributes?.symbol);
    if (CANON[sym] && t.attributes.address !== CANON[sym] && !found.has(t.attributes.address)) found.set(t.attributes.address, { mint: t.attributes.address, symbol: t.attributes.symbol, name: t.attributes.name, copies: sym, query: q, page });
  }
}
for (const x of found.values()) {
  try {
    const r = await cg.get(`/onchain/networks/solana/tokens/${x.mint}`); calls++;
    const a = r.data?.data?.attributes ?? {};
    x.priceUsd = a.price_usd === null ? null : +a.price_usd; x.liquidityUsd = +a.total_reserve_in_usd; x.volume24hUsd = +(a.volume_usd?.h24 ?? 0); x.decimals = a.decimals;
  } catch (e) { x.error = (e as Error).message; }
}
const list = [...found.values()];
const at = new Date().toISOString();
const summary = {
  at, method: "Coingecko on-chain pool search, network solana, include base_token,quote_token, pages 1-5 for each query; a token counts when its symbol, upper-cased with non-letters removed, is USDC, USDT or PYUSD and its mint is not the issuer's mint",
  queries, canonical: CANON, calls,
  total: list.length,
  bySymbol: Object.fromEntries(Object.keys(CANON).map((k) => [k, list.filter((x) => x.copies === k).length])),
  pricedNearOneUsd: list.filter((x) => x.priceUsd !== null && Math.abs(x.priceUsd - 1) <= 0.05).length,
  liquidityUnder1kUsd: list.filter((x) => x.liquidityUsd < 1000).length,
  volumeOverLiquidity: list.filter((x) => x.volume24hUsd > x.liquidityUsd && x.liquidityUsd > 0).length,
};
writeFileSync(process.argv[2]!, JSON.stringify({ summary, list }, null, 1));
console.log(JSON.stringify(summary, null, 1));
for (const x of list.filter((x) => x.volume24hUsd > 1000).sort((a, b) => b.volume24hUsd - a.volume24hUsd)) console.log(" ", x.mint, x.symbol, "|", x.name, "price", x.priceUsd, "liq", Math.round(x.liquidityUsd), "vol24", Math.round(x.volume24hUsd));
