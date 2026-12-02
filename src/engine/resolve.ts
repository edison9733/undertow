import { CgError, Coingecko } from "./cg";
import { isAddress } from "./solana";

import type { Candidate } from "./types";
export type { Candidate };

export interface Resolved {
  mint: string;
  tokenResp: any; // /onchain/networks/solana/tokens/{mint}?include=top_pools
  tokenCallId: string;
  via: "mint" | "pool" | "search";
  candidates: Candidate[];
}

export const TOKEN_PARAMS = { include: "top_pools" } as const;

export class NotFound extends Error {
  constructor(
    message: string,
    public candidates: Candidate[] = [],
  ) {
    super(message);
    this.name = "NotFound";
  }
}

/** Accepts a token mint, a pool address, or a name/ticker, and returns the token mint. */
export async function resolveToken(cg: Coingecko, query: string): Promise<Resolved> {
  const q = query.trim();
  if (!q) throw new NotFound("Type a token name, ticker, mint address or pool address.");

  if (isAddress(q)) {
    try {
      const t = await cg.get(`/onchain/networks/solana/tokens/${q}`, TOKEN_PARAMS);
      return { mint: q, tokenResp: t.data, tokenCallId: t.callId, via: "mint", candidates: [] };
    } catch (e) {
      if (!(e instanceof CgError) || (e.status !== 404 && e.status !== 400)) throw e;
    }
    try {
      const p = await cg.get(`/onchain/networks/solana/pools/${q}`);
      const baseId: string | undefined = p.data?.data?.relationships?.base_token?.data?.id;
      const mint = baseId?.startsWith("solana_") ? baseId.slice(7) : undefined;
      if (mint) {
        const t = await cg.get(`/onchain/networks/solana/tokens/${mint}`, TOKEN_PARAMS);
        return { mint, tokenResp: t.data, tokenCallId: t.callId, via: "pool", candidates: [] };
      }
    } catch (e) {
      if (!(e instanceof CgError) || (e.status !== 404 && e.status !== 400)) throw e;
    }
    throw new NotFound("No Solana token or pool with that address on Coingecko.");
  }

  const s = await cg.get(`/onchain/search/pools`, { query: q, network: "solana", include: "base_token", page: 1 });
  const pools: any[] = s.data?.data ?? [];
  const included: any[] = s.data?.included ?? [];
  const tokenInfo = new Map<string, any>(included.map((t) => [t.id, t.attributes]));
  // Rank tokens, not pools. Clones of a famous ticker often sit in one pool with a manipulated price, so
  // their reported liquidity can be absurdly high. Prefer tokens Coingecko lists (a coin id), then tokens
  // in more pools, then real 24 h volume; reported liquidity only breaks ties.
  const byMint = new Map<string, Candidate & { pools: number; listed: boolean; volSum: number }>();
  for (const p of pools) {
    const baseId: string = p?.relationships?.base_token?.data?.id ?? "";
    if (!baseId.startsWith("solana_")) continue;
    const mint = baseId.slice(7);
    const a = p.attributes ?? {};
    const ti = tokenInfo.get(baseId) ?? {};
    const reserveUsd = parseFloat(a.reserve_in_usd ?? "0") || 0;
    const volume24hUsd = parseFloat(a.volume_usd?.h24 ?? "0") || 0;
    const prev = byMint.get(mint);
    if (prev) {
      prev.pools++;
      prev.volSum += volume24hUsd;
      if (volume24hUsd > prev.volume24hUsd) Object.assign(prev, { pool: a.address, dex: p?.relationships?.dex?.data?.id ?? null, reserveUsd, volume24hUsd });
      continue;
    }
    byMint.set(mint, {
      mint,
      name: ti.name ?? String(a.name ?? "").split(" / ")[0],
      symbol: ti.symbol ?? String(a.name ?? "").split(" / ")[0],
      pool: a.address,
      dex: p?.relationships?.dex?.data?.id ?? null,
      reserveUsd,
      volume24hUsd,
      pools: 1,
      listed: Boolean(ti.coingecko_coin_id),
      volSum: volume24hUsd,
    });
  }
  const ranked = [...byMint.values()].sort(
    (a, b) => Number(b.listed) - Number(a.listed) || b.pools - a.pools || b.volSum - a.volSum || b.reserveUsd - a.reserveUsd,
  );
  const candidates: Candidate[] = ranked.slice(0, 8).map(({ pools: _p, listed: _l, volSum: _v, ...c }) => c);
  if (!candidates.length) throw new NotFound(`No Solana pools found for "${q}".`);
  const exact = candidates.filter((c) => c.symbol.toLowerCase() === q.toLowerCase().replace(/^\$/, ""));
  const pick = (exact.length ? exact : candidates)[0];
  const t = await cg.get(`/onchain/networks/solana/tokens/${pick.mint}`, TOKEN_PARAMS);
  return { mint: pick.mint, tokenResp: t.data, tokenCallId: t.callId, via: "search", candidates };
}
