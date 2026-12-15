// The goods check: before a buyer releases the money held in escrow, or before a seller sends its
// work, check what a delivery claims against Coingecko and Solana mainnet. A token fact check (what
// vera sells on Tessera) is validated and its numbers re-read; any other JSON is walked for the
// things that can be checked: token mints, wallets, transaction signatures and numbers next to a token.
// The verdict and the claims are the same for both sides of the deal; only the advice is worded for
// the person asking. It only reads: it never holds keys, signs or pays.

import { CgError, Coingecko } from "./cg";
import { loadConfig, RULES, type EngineConfig } from "./config";
import { analyzeToken } from "./analyze";
import { FACT_CHECK_KIND, factCheck, factCheckProblem, factCheckQueryProblem, type FactCheck } from "./fact-check";
import { ago, pct, price, short, solscanAccount, solscanToken, solscanTx, usd, utcDay } from "./format";
import { NotFound, resolveToken, TOKEN_PARAMS } from "./resolve";
import { Run } from "./run";
import { isAddress, isSignature, SolanaRpc } from "./solana";
import type { CallRecord, Report, RunEvent } from "./types";

export type GoodsRole = "buyer" | "seller";
export type GoodsVerdict = "holds" | "partly" | "false" | "nothing-to-check";
export type GoodsClaimKind = "token" | "price" | "liquidity" | "volume" | "real-share" | "transaction" | "wallet" | "structure";
export type GoodsClaimStatus = "confirmed" | "differs" | "false" | "not-found" | "not-checked";

export interface GoodsClaim {
  id: string; // "price-1", "transaction-3", ...: stable within one answer
  kind: GoodsClaimKind;
  claim: string; // what the delivery says, in a few words
  found: string | null; // what Coingecko or Solana says, or null when nothing was read
  status: GoodsClaimStatus;
  text: string; // one or two plain sentences
  callIds: string[];
  link: string | null; // Solscan, for tokens, wallets and transactions
}

export const GOODS_ATTRIBUTION = "On-chain data powered by Coingecko API (https://www.coingecko.com/en/api/)" as const;

export interface GoodsCheck {
  verdict: GoodsVerdict;
  advice: string;
  role: GoodsRole;
  claims: GoodsClaim[];
  token: { mint: string; symbol: string | null; name: string | null } | null;
  checkedAt: string;
  calls: CallRecord[];
  dataMode: "live" | "replay";
  recordedAt: string | null;
  attribution: typeof GOODS_ATTRIBUTION;
}

/** The verdict does not depend on who asks; the advice does. */
export const GOODS_ADVICE: Readonly<Record<GoodsRole, Readonly<Record<GoodsVerdict, string>>>> = {
  buyer: {
    holds: "The goods hold up. Release the payment.",
    partly: "Some claims are off. Read them before you release.",
    false: "The goods do not hold up. Dispute while the money is still in escrow.",
    "nothing-to-check": "This delivery makes no claim Coingecko or Solana can check (a summary or a picture, say).",
  },
  seller: {
    holds: "Your delivery holds up against Coingecko and Solana. Deliver it.",
    partly: "Some claims are off. Fix them before you deliver; a buyer who checks can dispute.",
    false: "Your delivery does not hold up. Fix it before you deliver, or the buyer can dispute and get the money back.",
    "nothing-to-check": "This delivery makes no claim Coingecko or Solana can check, so a buyer's check has nothing to test either.",
  },
};

export interface GoodsCheckOptions {
  /** Who is asking: the buyer before it releases the money (default), or the seller before it delivers. */
  role?: GoodsRole;
  /** The Tessera sku the goods were sold under; "token-check" means a token fact check. */
  sku?: string | null;
  /** The buyer's input to the order, e.g. { token: "TRUMP" }. */
  input?: unknown;
  config?: EngineConfig;
  onEvent?: (e: RunEvent) => void;
  /** Abort to stop: no new request starts, and checkGoods rejects with the abort reason. */
  signal?: AbortSignal;
}

// Caps, so one delivery cannot turn into hundreds of requests.
const MAX_DEPTH = 6;
const MAX_NODES = 400;
const MAX_ADDRESSES = 10;
const MAX_SIGNATURES = 8;
const MAX_TICKERS = 4;
const MAX_NUMBERS = 20;
const MAX_SHARE_CHECKS = 2;
const MAX_DELIVERY_CHARS = 200_000;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const f = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string" || !/^\s*-?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/.test(v)) return null;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
};
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Any false claim makes the goods false; a differing number or a missing transaction or token makes them partly true. */
export function goodsVerdict(claims: readonly Pick<GoodsClaim, "kind" | "status">[]): GoodsVerdict {
  if (claims.some((c) => c.status === "false")) return "false";
  if (claims.some((c) => c.status === "differs" || (c.status === "not-found" && (c.kind === "transaction" || c.kind === "token")))) return "partly";
  if (claims.some((c) => c.status === "confirmed")) return "holds";
  return "nothing-to-check";
}

// ---------- the numbers a delivery can state ----------

type Measure = "price" | "liquidity" | "volume" | "real-share" | "market-cap" | "fdv";
const MEASURE_BY_KEY: Record<string, Measure> = {
  priceusd: "price",
  price_usd: "price",
  price: "price",
  liquidityusd: "liquidity",
  reserveusd: "liquidity",
  liquidity: "liquidity",
  volume24husd: "volume",
  volume24h: "volume",
  volume: "volume",
  realshare: "real-share",
  real_volume_share: "real-share",
  marketcap: "market-cap",
  marketcapusd: "market-cap",
  market_cap: "market-cap",
  market_cap_usd: "market-cap",
  fdv: "fdv",
  fdvusd: "fdv",
  fdv_usd: "fdv",
};
const KIND_OF: Record<Measure, GoodsClaimKind> = {
  price: "price",
  "market-cap": "price", // price times supply: it drifts with the price
  fdv: "price",
  liquidity: "liquidity",
  volume: "volume",
  "real-share": "real-share",
};
const LABEL_OF: Record<Measure, string> = {
  price: "price",
  "market-cap": "market cap",
  fdv: "fully diluted value",
  liquidity: "liquidity",
  volume: "24 h volume",
  "real-share": "real-volume share",
};
/** Coingecko's reading of each measure in /onchain/networks/solana/tokens/{mint}. */
function nowOf(m: Exclude<Measure, "real-share">, a: any): number | null {
  if (m === "price") return f(a?.price_usd);
  if (m === "liquidity") return f(a?.total_reserve_in_usd);
  if (m === "volume") return f(a?.volume_usd?.h24);
  if (m === "market-cap") return f(a?.market_cap_usd);
  return f(a?.fdv_usd);
}
const TICKER_KEYS = new Set(["token", "symbol", "ticker"]);
const TOKENISH_KEY = /mint|token|contract|^ca$|coin/i;
const WALLETISH_KEY = /wallet|signer|from|owner|trader|maker|buyer|seller|payer|address/i;

// ---------- one run of the check ----------

type TokenRead =
  | { state: "found"; attrs: any; callId: string }
  | { state: "not-found"; callId: string | null }
  | { state: "not-checked"; callId: string | null; why: string };

class GoodsRun {
  readonly cg: Coingecko;
  readonly rpc: SolanaRpc;
  readonly replay: boolean;
  readonly claims: GoodsClaim[] = [];
  token: GoodsCheck["token"] = null;
  private counters: Partial<Record<GoodsClaimKind, number>> = {};
  private tokens = new Map<string, Promise<TokenRead>>();
  private shares = new Map<string, Promise<{ report: Report; ids: Map<string, string> } | Error>>();

  constructor(
    readonly cfg: EngineConfig,
    readonly run: Run,
  ) {
    this.cg = new Coingecko(cfg, run);
    this.rpc = new SolanaRpc(cfg, run);
    this.replay = cfg.mode === "replay";
  }

  add(c: Omit<GoodsClaim, "id" | "callIds"> & { callIds?: Array<string | null | undefined> }) {
    const n = (this.counters[c.kind] ?? 0) + 1;
    this.counters[c.kind] = n;
    const callIds = [...new Set((c.callIds ?? []).filter((x): x is string => typeof x === "string" && x.length > 0))];
    this.claims.push({ id: `${c.kind}-${n}`, kind: c.kind, claim: c.claim, found: c.found, status: c.status, text: c.text, callIds, link: c.link });
  }

  /** The id of a failed Coingecko call, so a claim can cite the 404 itself. */
  failedId(e: unknown): string | null {
    if (!(e instanceof CgError)) return null;
    return [...this.run.calls].reverse().find((c) => c.service === "coingecko" && c.path === e.path)?.id ?? null;
  }

  /** Why a failed Coingecko read cannot answer, or null when the failure is the answer (no such thing). */
  whyUnread(e: unknown): string | null {
    if (e instanceof CgError) {
      if (this.replay && e.status === 404 && /^Not in the recorded data/.test(e.message)) return "It is not in Undertow's recorded Coingecko data (replay mode), so it was not checked.";
      if (e.status === 404 || e.status === 400) return null;
    }
    return `Coingecko could not be read (${(e as Error).message}).`;
  }

  readToken(mint: string): Promise<TokenRead> {
    let p = this.tokens.get(mint);
    if (!p) {
      p = this.cg.get(`/onchain/networks/solana/tokens/${mint}`, TOKEN_PARAMS).then(
        (r): TokenRead => ({ state: "found", attrs: r.data?.data?.attributes ?? {}, callId: r.callId }),
        (e): TokenRead => {
          this.run.checkStopped();
          const why = this.whyUnread(e);
          return why ? { state: "not-checked", callId: this.failedId(e), why } : { state: "not-found", callId: this.failedId(e) };
        },
      );
      this.tokens.set(mint, p);
    }
    return p;
  }

  /** Remember a token found another way (a ticker search), so numbers next to it are compared too. */
  knowToken(mint: string, attrs: any, callId: string) {
    if (!this.tokens.has(mint)) this.tokens.set(mint, Promise.resolve({ state: "found", attrs, callId }));
  }

  /**
   * Undertow's check of a token, by the method a token fact check uses (full depth: wallet histories
   * decide who is a real trader), so a delivered share is compared like with like. A quick check sorts
   * wallets without their histories and reads far fewer of them as real: on 2 Dec 2026 it found 5% of
   * TRUMP's volume real where the full method found 26%. With `asOf` (live data only), it re-reads the
   * very trades the delivery measured: a share read from fresh trades moved by up to 18 points within
   * minutes on 3 Dec 2026, which is sampling, not a false claim. Its calls are copied into this run.
   */
  readShare(mint: string, asOf: string | null) {
    const at = this.replay ? null : asOf; // recorded data has only the trades as recorded
    const key = `${mint}|${at ?? ""}`;
    let p = this.shares.get(key);
    if (!p) {
      p = analyzeToken(mint, { depth: "full", brief: false, trace: false, verify: false, ...(at ? { asOf: at } : {}), config: this.cfg, signal: this.run.signal }).then(
        (report) => {
          const ids = new Map<string, string>();
          for (const c of report.calls) {
            const { id: oldId, ...rest } = c;
            ids.set(oldId, this.run.addCall(rest).id);
          }
          if (report.data.recordedAt) this.run.noteRecordedAt(report.data.recordedAt);
          return { report, ids };
        },
        (e) => {
          this.run.checkStopped();
          return e instanceof Error ? e : new Error(String(e));
        },
      );
      this.shares.set(key, p);
    }
    return { at, read: p };
  }

  /** Compare one delivered number with Coingecko's reading now. */
  number(m: Exclude<Measure, "real-share">, delivered: number, mint: string, symbol: string | null, t: Extract<TokenRead, { state: "found" }>, made: string | null) {
    const label = LABEL_OF[m];
    const fmt = m === "price" ? price : (n: number | null) => usd(n);
    const now = nowOf(m, t.attrs);
    const ok = m === "price" || m === "market-cap" || m === "fdv" ? RULES.goodsPriceOk : RULES.goodsMarketOk;
    const bad = m === "price" || m === "market-cap" || m === "fdv" ? RULES.goodsPriceFalse : RULES.goodsMarketFalse;
    const of = symbol ?? short(mint);
    const claim = `${of} ${label} ${fmt(delivered)}`;
    if (now === null || now <= 0) {
      this.add({ kind: KIND_OF[m], claim, found: null, status: "not-checked", text: `Coingecko has no ${label} for ${of} to compare with.`, callIds: [t.callId], link: null });
      return;
    }
    const gap = Math.abs(delivered / now - 1);
    // Hours-old goods meet a market that has had hours to move: a big gap is worth reading, not proof.
    // Age is counted to when Coingecko's reading was made (in replay, when it was recorded).
    const readAt = Date.parse(this.run.calls.find((c) => c.id === t.callId)?.at ?? "") || Date.now();
    // Recorded data is not "now": it gives its dates instead of an age.
    const madeWhen = made ? (this.replay ? `on ${utcDay(made)}` : ago(made)) : null;
    const when = madeWhen ? ` The goods were made ${madeWhen}.` : "";
    const head = `Coingecko's ${label} for ${of} ${this.replay ? `when recorded (${utcDay(readAt)}) was` : "now is"} ${fmt(now)}; the delivery says ${fmt(delivered)}, ${pct(gap, 1)} apart.`;
    const old = made !== null && readAt - Date.parse(made) > RULES.goodsFreshHours * 3_600_000;
    if (gap <= ok) this.add({ kind: KIND_OF[m], claim, found: fmt(now), status: "confirmed", text: `${head} That is within the ${pct(ok)} allowed for the time since.${when}`, callIds: [t.callId], link: null });
    else if (gap <= bad) this.add({ kind: KIND_OF[m], claim, found: fmt(now), status: "differs", text: `${head} More than the ${pct(ok)} allowed for drift, less than ${pct(bad)}.${when}`, callIds: [t.callId], link: null });
    else if (old) this.add({ kind: KIND_OF[m], claim, found: fmt(now), status: "differs", text: `${head} Over ${pct(bad)} off, but the goods were made ${madeWhen}, and the market can move that much in that time: ask for a fresh reading before you rely on it.`, callIds: [t.callId], link: null });
    else this.add({ kind: KIND_OF[m], claim, found: fmt(now), status: "false", text: `${head} Over ${pct(bad)} off: more than time alone explains.${when}`, callIds: [t.callId], link: null });
  }

  /**
   * Compare a delivered real-volume share (0..1) with Undertow's check of the token: on the trades the
   * delivery measured when it says which (`asOf`, its newest trade), else on the trades now.
   */
  async share(delivered: number, mint: string, symbol: string | null, asOf: string | null = null) {
    const of = symbol ?? short(mint);
    const claim = `${of} real-volume share ${pct(delivered)}`;
    const { at, read } = this.readShare(mint, asOf);
    const q = await read;
    if (q instanceof Error) {
      this.add({ kind: "real-share", claim, found: null, status: "not-checked", text: `Undertow could not check who trades ${of}: ${q.message}`, link: null });
      return;
    }
    const { report: r, ids } = q;
    const callIds = r.tape.samples.map((x) => (x.callId ? ids.get(x.callId) : undefined));
    if (!r.tape.trades) {
      const none = at ? `Coingecko returned no trades of ${of} up to ${at}, the trades the delivery measured.` : `No trades of ${of} in the last 24 hours to compare with.`;
      this.add({ kind: "real-share", claim, found: null, status: "not-checked", text: none, callIds, link: null });
      return;
    }
    const now = r.tape.realShare;
    const gap = Math.abs(delivered - now);
    const which = at ? `the same trades the delivery measured (the latest up to ${at.slice(11, 16)} UTC, and the same samples)` : this.replay ? `the recorded trades${this.run.recordedAt ? ` (${utcDay(this.run.recordedAt)})` : ""}` : "the trades now";
    const head = `Undertow re-read ${which} and finds ${pct(now)} of ${of}'s volume is real (${r.tape.trades.toLocaleString("en-US")} trades); the delivery says ${pct(delivered)}, ${plural(Math.abs(Math.round(delivered * 100) - Math.round(now * 100)), "point", "points")} apart.`;
    const okPts = Math.round(RULES.goodsShareOk * 100);
    const badPts = Math.round(RULES.goodsShareFalse * 100);
    if (gap <= RULES.goodsShareOk) this.add({ kind: "real-share", claim, found: pct(now), status: "confirmed", text: `${head} Within the ${okPts} points allowed.`, callIds, link: null });
    else if (gap <= RULES.goodsShareFalse) this.add({ kind: "real-share", claim, found: pct(now), status: "differs", text: `${head} More than ${okPts} points, less than ${badPts}.`, callIds, link: null });
    else this.add({ kind: "real-share", claim, found: pct(now), status: "false", text: `${head} Over ${badPts} points off.`, callIds, link: null });
  }

  /** Re-read one transaction on Solana mainnet: does it exist, and did the named wallet sign it? */
  async signature(sig: string, wallet: string | null) {
    const claim = wallet ? `transaction ${short(sig, 6)} by ${short(wallet)}` : `transaction ${short(sig, 6)}`;
    const link = solscanTx(sig);
    if (this.replay) {
      this.add({ kind: "transaction", claim, found: null, status: "not-checked", text: "Not re-read on Solana: recorded data (replay mode) makes no Solana calls.", link });
      return;
    }
    const { result, callId, error } = await this.rpc.getTransaction(sig);
    this.run.checkStopped();
    if (!result) {
      if (error) this.add({ kind: "transaction", claim, found: null, status: "not-checked", text: `Solana mainnet did not answer (${error}).`, callIds: [callId], link });
      else this.add({ kind: "transaction", claim, found: "no such transaction", status: "not-found", text: "Solana mainnet has no transaction with this signature.", callIds: [callId], link });
      return;
    }
    const keys = (result?.transaction?.message?.accountKeys ?? []) as any[];
    const signers = keys.filter((k) => typeof k === "object" && k?.signer).map((k) => String(k.pubkey));
    const at = typeof result.blockTime === "number" ? new Date(result.blockTime * 1000).toISOString() : null;
    const when = at ? ` It was made ${ago(at)}.` : "";
    const failed = result.meta ? result.meta.err !== null : false;
    if (wallet && !signers.includes(wallet)) {
      this.add({ kind: "transaction", claim, found: signers[0] ? `signed by ${short(signers[0])}` : "exists", status: "differs", text: `It exists on Solana mainnet, but ${short(wallet)} did not sign it.${when}`, callIds: [callId], link });
    } else if (failed) {
      this.add({ kind: "transaction", claim, found: "failed on chain", status: "differs", text: `It exists on Solana mainnet, but it failed: nothing it describes happened.${when}`, callIds: [callId], link });
    } else {
      const by = wallet ? `, signed by ${short(wallet)}` : "";
      this.add({ kind: "transaction", claim, found: wallet ? `signed by ${short(wallet)}` : "exists", status: "confirmed", text: `It exists on Solana mainnet and succeeded${by}.${when}`, callIds: [callId], link });
    }
  }

  async signatures(list: Array<{ sig: string; wallet: string | null }>) {
    const unique: Array<{ sig: string; wallet: string | null }> = [];
    const seen = new Set<string>();
    for (const s of list) {
      const k = `${s.sig}|${s.wallet ?? ""}`;
      if (!seen.has(k)) {
        seen.add(k);
        unique.push(s);
      }
    }
    const take = unique.slice(0, MAX_SIGNATURES);
    if (take.length) this.run.step("transactions", "Re-read the transactions on Solana", "start", plural(take.length, "signature", "signatures"));
    await Promise.all(take.map((s) => this.signature(s.sig, s.wallet)));
    if (unique.length > take.length) {
      const more = unique.length - take.length;
      this.add({ kind: "transaction", claim: plural(more, "more signature", "more signatures"), found: null, status: "not-checked", text: `${plural(more, "more signature", "more signatures")} not checked: the check reads at most ${MAX_SIGNATURES}.`, link: null });
    }
  }
}

// ---------- a token fact check ----------

function findFactCheck(doc: unknown, sku: string | null | undefined): unknown | undefined {
  if (sku === "token-check") return doc;
  if (isRecord(doc) && doc.kind === FACT_CHECK_KIND) return doc;
  if (factCheckProblem(doc) === undefined) return doc;
  // A fact check handed over inside an envelope ({ result: {...} }, say).
  if (isRecord(doc)) for (const v of Object.values(doc)) if (isRecord(v) && v.kind === FACT_CHECK_KIND) return v;
  return undefined;
}

async function checkFactCheckGoods(g: GoodsRun, d: unknown, query: string | undefined) {
  g.run.step("structure", "Validate the token fact check", "start");
  const problem = factCheckProblem(d, query);
  const forQ = query ? ` for ${query}` : "";
  g.add({
    kind: "structure",
    claim: `a token fact check${forQ}`,
    found: problem ? problem : "valid",
    status: problem ? "false" : "confirmed",
    text: problem ? `It is not a valid token fact check: ${problem}.` : `It is a complete token fact check${forQ} and passes the validator the seller and an arbiter use.`,
    link: null,
  });
  g.run.step("structure", "Validate the token fact check", problem ? "warn" : "done", problem ?? "valid");
  const fc = isRecord(d) ? d : {};
  const tok = isRecord(fc.token) ? fc.token : {};
  const mint = typeof tok.mint === "string" && isAddress(tok.mint) ? tok.mint : null;
  if (!mint) return;
  const said = typeof tok.symbol === "string" && tok.symbol ? tok.symbol : null;
  const sources = isRecord(fc.sources) ? fc.sources : {};
  const madeRaw = typeof sources.recordedAt === "string" ? sources.recordedAt : typeof fc.checkedAt === "string" ? fc.checkedAt : null;
  const made = madeRaw && !Number.isNaN(Date.parse(madeRaw)) ? madeRaw : null;

  g.run.step("token", "Read the token from Coingecko now", "start", short(mint));
  const t = await g.readToken(mint);
  const symbol = t.state === "found" ? (t.attrs.symbol ?? said) : said;
  g.token = { mint, symbol: symbol ?? null, name: t.state === "found" ? (t.attrs.name ?? null) : typeof tok.name === "string" ? tok.name : null };
  const claim = `token ${said ?? short(mint)} (${short(mint)})`;
  if (t.state === "found") {
    const real = t.attrs.symbol ?? null;
    if (said && real && String(real).toLowerCase() !== said.toLowerCase())
      g.add({ kind: "token", claim, found: String(real), status: "differs", text: `Coingecko calls this mint ${real}, not ${said}.`, callIds: [t.callId], link: solscanToken(mint) });
    else g.add({ kind: "token", claim, found: String(real ?? said ?? ""), status: "confirmed", text: `${real ?? said} is a real token on Solana mainnet, and Coingecko knows this mint.`, callIds: [t.callId], link: solscanToken(mint) });
  } else if (t.state === "not-found") {
    g.add({ kind: "token", claim, found: null, status: "not-found", text: "Coingecko has no Solana token with this mint.", callIds: [t.callId], link: solscanToken(mint) });
  } else g.add({ kind: "token", claim, found: null, status: "not-checked", text: t.why, callIds: [t.callId], link: solscanToken(mint) });
  g.run.step("token", "Read the token from Coingecko now", t.state === "found" ? "done" : "warn");

  if (t.state === "found") {
    const m = isRecord(fc.market) ? fc.market : {};
    const pairs: Array<[Exclude<Measure, "real-share">, unknown]> = [
      ["price", m.priceUsd],
      ["liquidity", m.liquidityUsd],
      ["volume", m.volume24hUsd],
    ];
    for (const [measure, raw] of pairs) {
      const v = f(raw);
      if (v !== null) g.number(measure, v, mint, symbol, t, made);
    }
  }

  // The real-volume share: Undertow's own reading of the same trades (its newest is volume.to), so a changed split shows.
  const v = isRecord(fc.volume) ? fc.volume : {};
  const bps = f(v.realBps);
  const trades = f(v.trades);
  const asOf = typeof v.to === "string" && v.to.length <= 40 && !Number.isNaN(Date.parse(v.to)) ? v.to : null;
  if (bps !== null && trades !== null && trades > 0 && t.state !== "not-found") {
    g.run.step("share", "Check who really trades it", "start");
    await g.share(Math.min(1, Math.max(0, bps / 10_000)), mint, symbol, asOf);
    g.run.step("share", "Check who really trades it", "done");
  }

  const rc = isRecord(fc.receipts) ? fc.receipts : {};
  const list = Array.isArray(rc.trades) ? rc.trades : [];
  const sigs = list
    .filter(isRecord)
    .filter((x) => typeof x.tx === "string" && isSignature(x.tx))
    .map((x) => ({ sig: String(x.tx), wallet: typeof x.wallet === "string" && isAddress(x.wallet) ? x.wallet : null }));
  await g.signatures(sigs);
}

// ---------- any other goods ----------

interface Walked {
  addresses: Array<{ value: string; key: string; obj: number }>;
  signatures: Array<{ sig: string; wallet: string | null }>;
  tickers: Array<{ value: string; obj: number }>;
  numbers: Array<{ measure: Measure; value: number; obj: number }>;
  parent: Map<number, number | null>;
  nodes: number;
  tooDeep: boolean;
  tooMany: boolean;
}

/** Collect what can be checked, breadth first, within the depth and node caps. Never throws. */
function walk(doc: unknown): Walked {
  const w: Walked = { addresses: [], signatures: [], tickers: [], numbers: [], parent: new Map([[0, null]]), nodes: 0, tooDeep: false, tooMany: false };
  const seen = new WeakSet<object>();
  let nextObj = 1;
  // obj: the object a value sits in (its context); key: the field it sits under.
  const queue: Array<{ v: unknown; key: string; obj: number; depth: number }> = [{ v: doc, key: "", obj: 0, depth: 0 }];
  for (let i = 0; i < queue.length; i++) {
    const { v, key, obj, depth } = queue[i]!;
    if (w.nodes >= MAX_NODES) {
      w.tooMany = true;
      break;
    }
    w.nodes++;
    if (typeof v === "string") {
      const s = v.trim();
      if (isAddress(s)) w.addresses.push({ value: s, key, obj });
      else if (isSignature(s)) w.signatures.push({ sig: s, wallet: null });
      else if (TICKER_KEYS.has(key.toLowerCase()) && s.length <= 20 && !factCheckQueryProblem(s)) w.tickers.push({ value: s.replace(/^\$/, ""), obj });
      const m = MEASURE_BY_KEY[key.toLowerCase()];
      const n = m ? f(s) : null;
      if (m && n !== null) w.numbers.push({ measure: m, value: n, obj });
      continue;
    }
    if (typeof v === "number") {
      const m = MEASURE_BY_KEY[key.toLowerCase()];
      if (m && Number.isFinite(v)) w.numbers.push({ measure: m, value: v, obj });
      continue;
    }
    if (typeof v !== "object" || v === null) continue;
    if (seen.has(v)) continue;
    seen.add(v);
    if (depth >= MAX_DEPTH) {
      w.tooDeep = true;
      continue;
    }
    if (Array.isArray(v)) {
      for (const x of v) queue.push({ v: x, key, obj, depth: depth + 1 });
      continue;
    }
    const id = obj === 0 && depth === 0 ? 0 : nextObj++;
    if (id !== 0) w.parent.set(id, obj);
    let entries: Array<[string, unknown]>;
    try {
      entries = Object.entries(v as Record<string, unknown>);
    } catch {
      continue;
    }
    for (const [k, x] of entries) queue.push({ v: x, key: k, obj: id, depth: depth + 1 });
    // A signature next to a wallet field is a receipt: that wallet should have signed it.
    const wallet = entries.find(([k, x]) => WALLETISH_KEY.test(k) && typeof x === "string" && isAddress(x.trim()))?.[1] as string | undefined;
    if (wallet) {
      for (const [, x] of entries) {
        if (typeof x === "string" && isSignature(x.trim())) w.signatures.push({ sig: x.trim(), wallet: wallet.trim() });
      }
    }
  }
  // A signature listed both with and without its wallet is checked once, with the wallet.
  const withWallet = new Set(w.signatures.filter((s) => s.wallet).map((s) => s.sig));
  w.signatures = w.signatures.filter((s) => s.wallet || !withWallet.has(s.sig));
  return w;
}

async function checkAnyGoods(g: GoodsRun, doc: unknown) {
  const w = walk(doc);
  if (w.tooMany) g.add({ kind: "structure", claim: `more than ${MAX_NODES} values`, found: null, status: "not-checked", text: `The delivery has more than ${MAX_NODES} values; the rest was not read.`, link: null });
  if (w.tooDeep) g.add({ kind: "structure", claim: `nested deeper than ${MAX_DEPTH} levels`, found: null, status: "not-checked", text: `Parts nested deeper than ${MAX_DEPTH} levels were not read.`, link: null });

  // 1. Addresses: a token, a wallet with history, or neither
  const firstKey = new Map<string, string>();
  for (const a of w.addresses) if (!firstKey.has(a.value)) firstKey.set(a.value, a.key);
  const unique = [...firstKey.keys()];
  const take = unique.slice(0, MAX_ADDRESSES);
  const tokenAt = new Map<string, any>(); // mint -> Coingecko attributes, for the addresses that are tokens
  if (take.length) g.run.step("addresses", "Look up the addresses in Coingecko", "start", plural(take.length, "address", "addresses"));
  await Promise.all(
    take.map(async (a) => {
      const key = firstKey.get(a) ?? "";
      const t = await g.readToken(a);
      if (t.state === "found") {
        tokenAt.set(a, t.attrs);
        const sym = t.attrs.symbol ?? null;
        g.add({ kind: "token", claim: `token ${short(a)}`, found: sym, status: "confirmed", text: `token: ${sym ?? short(a)}, real. Coingecko knows this mint on Solana mainnet${t.attrs.name ? ` (${t.attrs.name})` : ""}.`, callIds: [t.callId], link: solscanToken(a) });
        return;
      }
      if (t.state === "not-checked") {
        g.add({ kind: TOKENISH_KEY.test(key) ? "token" : "wallet", claim: `address ${short(a)}`, found: null, status: "not-checked", text: t.why, callIds: [t.callId], link: solscanAccount(a) });
        return;
      }
      // Not a token: is it a wallet with holdings?
      try {
        const r = await g.cg.get(`/onchain/wallets/${a}/balances`, { networks: "solana", per_page: 1 });
        const attrs = r.data?.data?.attributes ?? {};
        const held = ((attrs.balances ?? []) as unknown[]).length > 0 || (f(attrs.total_value_usd) ?? 0) > 0;
        if (held) g.add({ kind: "wallet", claim: `wallet ${short(a)}`, found: "a wallet with history", status: "confirmed", text: `A wallet with history: Coingecko shows it holding tokens on Solana mainnet${f(attrs.total_value_usd) !== null ? ` worth ${usd(f(attrs.total_value_usd))}` : ""}.`, callIds: [t.callId, r.callId], link: solscanAccount(a) });
        else g.add({ kind: TOKENISH_KEY.test(key) ? "token" : "wallet", claim: `address ${short(a)}`, found: null, status: "not-found", text: "Not found on Solana mainnet in Coingecko's data: neither a token nor a wallet holding anything.", callIds: [t.callId, r.callId], link: solscanAccount(a) });
      } catch (e) {
        g.run.checkStopped();
        const why = g.whyUnread(e);
        if (why) g.add({ kind: TOKENISH_KEY.test(key) ? "token" : "wallet", claim: `address ${short(a)}`, found: null, status: "not-checked", text: why, callIds: [t.callId, g.failedId(e)], link: solscanAccount(a) });
        else g.add({ kind: TOKENISH_KEY.test(key) ? "token" : "wallet", claim: `address ${short(a)}`, found: null, status: "not-found", text: "Not found on Solana mainnet in Coingecko's data: neither a token nor a wallet holding anything.", callIds: [t.callId, g.failedId(e)], link: solscanAccount(a) });
      }
    }),
  );
  if (unique.length > take.length) {
    const more = unique.length - take.length;
    g.add({ kind: "wallet", claim: plural(more, "more address", "more addresses"), found: null, status: "not-checked", text: `${plural(more, "more address", "more addresses")} not checked: the check reads at most ${MAX_ADDRESSES}.`, link: null });
  }

  // The token each object speaks about: its own token address, else its parent's.
  const own = new Map<number, string>();
  for (const a of w.addresses) if (tokenAt.has(a.value) && (!own.has(a.obj) || TOKENISH_KEY.test(a.key))) own.set(a.obj, a.value);
  const contextOf = (obj: number): string | null => {
    for (let o: number | null | undefined = obj, hops = 0; o !== null && o !== undefined && hops <= MAX_DEPTH + 1; o = w.parent.get(o), hops++) {
      const m = own.get(o);
      if (m) return m;
    }
    return null;
  };

  // 2. Tickers: compare with the token beside them, or resolve them with Undertow's resolver
  let tickersRead = 0;
  for (const t of w.tickers) {
    const mint = contextOf(t.obj);
    if (mint) {
      const real = tokenAt.get(mint)?.symbol;
      if (real && String(real).toLowerCase() !== t.value.toLowerCase())
        g.add({ kind: "token", claim: `${t.value} (${short(mint)})`, found: String(real), status: "differs", text: `The delivery calls ${short(mint)} ${t.value}; Coingecko calls it ${real}.`, link: solscanToken(mint) });
      continue;
    }
    if (tickersRead >= MAX_TICKERS) continue;
    tickersRead++;
    try {
      const r = await resolveToken(g.cg, t.value);
      const attrs = r.tokenResp?.data?.attributes ?? {};
      g.knowToken(r.mint, attrs, r.tokenCallId);
      tokenAt.set(r.mint, attrs);
      if (!own.has(t.obj)) own.set(t.obj, r.mint);
      g.add({ kind: "token", claim: `token ${t.value}`, found: `${attrs.symbol ?? t.value} (${short(r.mint)})`, status: "confirmed", text: `${t.value} resolves to ${attrs.name ?? attrs.symbol ?? "a token"} on Solana mainnet, mint ${short(r.mint)} (Undertow's pick among the tokens with this ticker).`, callIds: [r.tokenCallId], link: solscanToken(r.mint) });
    } catch (e) {
      g.run.checkStopped();
      if (e instanceof NotFound) g.add({ kind: "token", claim: `token ${t.value}`, found: null, status: "not-found", text: `No Solana token called ${t.value} in Coingecko's data.`, link: null });
      else g.add({ kind: "token", claim: `token ${t.value}`, found: null, status: "not-checked", text: g.whyUnread(e) ?? `No Solana token called ${t.value} in Coingecko's data.`, callIds: [g.failedId(e)], link: null });
    }
  }

  // With one token in the whole delivery, every number in it is about that token.
  const only = tokenAt.size === 1 ? [...tokenAt.keys()][0]! : null;
  const first = [...tokenAt.keys()][0];
  if (first) {
    const a = tokenAt.get(first);
    g.token = { mint: first, symbol: a?.symbol ?? null, name: a?.name ?? null };
  }

  // 3. Numbers next to a known token
  let numbersRead = 0;
  let sharesRead = 0;
  let skipped = 0;
  for (const n of w.numbers) {
    const mint = contextOf(n.obj) ?? only;
    if (!mint) continue;
    if (numbersRead >= MAX_NUMBERS) {
      skipped++;
      continue;
    }
    numbersRead++;
    const t = await g.readToken(mint);
    if (t.state !== "found") continue;
    const symbol = t.attrs.symbol ?? null;
    if (n.measure === "real-share") {
      if (sharesRead >= MAX_SHARE_CHECKS) {
        skipped++;
        continue;
      }
      sharesRead++;
      // Shares come as 0..1, as a percentage or as basis points.
      const v = n.value > 1 && n.value <= 100 ? n.value / 100 : n.value > 100 && n.value <= 10_000 ? n.value / 10_000 : n.value;
      await g.share(v, mint, symbol);
    } else g.number(n.measure, n.value, mint, symbol, t, null);
  }
  if (skipped) g.add({ kind: "price", claim: plural(skipped, "more number", "more numbers"), found: null, status: "not-checked", text: `${plural(skipped, "more number", "more numbers")} not checked: the check compares at most ${MAX_NUMBERS}.`, link: null });

  // 4. Transactions
  await g.signatures(w.signatures);
}

/** A delivery as given, or the JSON it carries when it is a string of JSON. */
function parseDelivery(d: unknown): unknown {
  if (typeof d !== "string") return d;
  const t = d.trim();
  if (t.length > MAX_DELIVERY_CHARS) return t.slice(0, MAX_DELIVERY_CHARS);
  if (!/^[[{"]/.test(t)) return t;
  try {
    return JSON.parse(t);
  } catch {
    return t;
  }
}

/**
 * Check a delivery against Coingecko and Solana mainnet. Throws only for a role that is not buyer or
 * seller, or with the abort reason when `signal` aborts; odd goods become claims, never an exception.
 */
export async function checkGoods(deliverable: unknown, opts: GoodsCheckOptions = {}): Promise<GoodsCheck> {
  const role: GoodsRole = opts.role ?? "buyer";
  if (role !== "buyer" && role !== "seller") throw new Error('The role must be "buyer" or "seller".');
  const cfg = opts.config ?? loadConfig();
  const run = new Run(opts.onEvent, opts.signal);
  run.checkStopped();
  const g = new GoodsRun(cfg, run);
  if (g.replay) run.note("No Coingecko key is set, so this check replays recorded Coingecko responses and makes no Solana calls.");

  const doc = parseDelivery(deliverable);
  const input = isRecord(opts.input) ? opts.input : null;
  const query = typeof input?.token === "string" ? input.token.trim() : undefined;
  const fc = findFactCheck(doc, opts.sku ?? null);
  if (fc !== undefined) await checkFactCheckGoods(g, fc, query);
  else await checkAnyGoods(g, doc);
  run.checkStopped();

  const verdict = goodsVerdict(g.claims);
  run.step("decide", "Decide", verdict === "holds" ? "done" : "warn", verdict);
  return {
    verdict,
    advice: GOODS_ADVICE[role][verdict],
    role,
    claims: g.claims,
    token: g.token,
    checkedAt: new Date().toISOString(),
    calls: run.calls,
    dataMode: g.replay ? "replay" : "live",
    recordedAt: run.recordedAt,
    attribution: GOODS_ATTRIBUTION,
  };
}

// ---------- the examples the page, the server and the recorder share ----------

export type GoodsExampleId = "as-delivered" | "two-changed" | "summary";

export interface GoodsExample {
  id: GoodsExampleId;
  label: string;
  /** Shown with the example when it is not a delivery as made. */
  note: string | null;
  sku: string | null;
  input: { token: string } | null;
  deliverable: unknown;
}

/** The token example 1 checks: a long-tail token already in the recorded data. */
export const GOODS_EXAMPLE_TOKEN = "TRUMP";
export const TWO_CHANGED_NOTE = "We changed two numbers in a real fact check to show what the check catches.";
const SUMMARY_DELIVERY = {
  summary:
    "A short comparison of three agent payment APIs: how clear their docs are, how they handle refunds and how quickly they answer. The second one is the easiest to start with.",
};

/** The examples without their bodies; getGoodsExamples() builds the bodies from the recorded data. */
export const GOODS_EXAMPLES: readonly Omit<GoodsExample, "deliverable">[] = [
  { id: "as-delivered", label: "A real token fact check", note: null, sku: "token-check", input: { token: GOODS_EXAMPLE_TOKEN } },
  { id: "two-changed", label: "The same fact check with two numbers changed", note: TWO_CHANGED_NOTE, sku: "token-check", input: { token: GOODS_EXAMPLE_TOKEN } },
  { id: "summary", label: "A text summary", note: null, sku: null, input: null },
];

/** How far example 2 moves the real-volume share, in basis points: well past the 30 points that count as false. */
export const CHANGED_SHARE_BPS = 5_000;

/**
 * Example 2 from example 1: the price times 3, and the real-volume share moved by 50 points, up when it is
 * under half and down when it is not. The other two shares give or take the difference (bots first), because
 * the three must add up to the whole. Earlier versions swapped the bot and real shares, or counted one as the
 * other: on a token where both are small, such as one traded mostly in round trips, the changed share stayed
 * inside the tolerance and was not caught. Still a valid fact check in shape.
 */
export function changeTwoNumbers(fc: FactCheck): FactCheck {
  const out = structuredClone(fc);
  const p = Number(out.market.priceUsd);
  if (out.market.priceUsd !== null && Number.isFinite(p)) out.market.priceUsd = String(p * 3);
  const { realBps, botBps, roundTripBps } = out.volume;
  if (realBps < CHANGED_SHARE_BPS) {
    const fromBots = Math.min(botBps, CHANGED_SHARE_BPS);
    out.volume = { ...out.volume, realBps: realBps + CHANGED_SHARE_BPS, botBps: botBps - fromBots, roundTripBps: roundTripBps - (CHANGED_SHARE_BPS - fromBots) };
  } else out.volume = { ...out.volume, realBps: realBps - CHANGED_SHARE_BPS, botBps: botBps + CHANGED_SHARE_BPS };
  return out;
}

/**
 * With a key, example 1 is made live, so it is as fresh as a delivery vera would make now: checked
 * against Coingecko a minute later it should hold. A recorded delivery checked against live data
 * would be a day or more old and drift past the tolerances. Live examples count as fresh this long;
 * after that they are still served, up to LIVE_EXAMPLES_STALE_MS, while new ones are made in the
 * background, so nobody waits for the 5 to 30 seconds a live fact check takes.
 */
export const LIVE_EXAMPLES_MS = 10 * 60_000;
export const LIVE_EXAMPLES_STALE_MS = 20 * 60_000;

const kept = new Map<string, { at: number; list: GoodsExample[]; standIn: boolean }>();
const making = new Map<string, Promise<GoodsExample[] | null>>();
const examplesKey = (cfg: EngineConfig) => `${cfg.mode === "live" ? "live" : "replay"}|${cfg.fixturesDir}`;

/** Resolves when the examples being made now are done. A serverless host stops background work unless it waits for this. */
export const goodsExamplesSettled = () => Promise.allSettled([...making.values()]);

/** True when live examples were asked for and the recording (or only the summary) is standing in. */
export function goodsExamplesStandIn(config?: EngineConfig): boolean {
  const cfg = config ?? loadConfig();
  return cfg.mode === "live" && (kept.get(examplesKey(cfg))?.standIn ?? true);
}

const summaryExample = (): GoodsExample => ({ ...(GOODS_EXAMPLES[2] as Omit<GoodsExample, "deliverable">), deliverable: structuredClone(SUMMARY_DELIVERY) });

async function fromFactCheck(cfg: EngineConfig): Promise<GoodsExample[] | null> {
  const [a, b] = GOODS_EXAMPLES as [Omit<GoodsExample, "deliverable">, Omit<GoodsExample, "deliverable">];
  const fc = await factCheck(GOODS_EXAMPLE_TOKEN, { config: cfg, timeoutMs: 45_000 }).catch(() => null);
  return fc ? [{ ...a, deliverable: fc }, { ...b, deliverable: changeTwoNumbers(fc) }, summaryExample()] : null;
}

/** The recording, standing in while live data does not answer: the first two examples say so, with its date. */
async function standIn(base: EngineConfig): Promise<GoodsExample[] | null> {
  const list = await fromFactCheck({ ...base, mode: "replay" });
  const recordedAt = (list?.[0]?.deliverable as FactCheck | undefined)?.sources.recordedAt;
  const why = `Live data did not answer just now, so this one was recorded${recordedAt ? ` on ${utcDay(recordedAt)}` : " earlier"}.`;
  return list && list.map((x, i) => (i < 2 ? { ...x, note: x.note ? `${x.note} ${why}` : why } : x));
}

/** Make the examples once per key at a time; keep them when made. */
function make(key: string, base: EngineConfig, live: boolean): Promise<GoodsExample[] | null> {
  let p = making.get(key);
  if (!p) {
    p = (async () => {
      const fresh = live ? await fromFactCheck(base) : null;
      // When the live check fails, the last live examples are kept: an hour-old one is closer to the market
      // than the recording, which only stands in when there is nothing live.
      const last = kept.get(key);
      const held = live && !fresh && last && !last.standIn ? last.list : null;
      const list = fresh ?? held ?? (live ? await standIn(base) : await fromFactCheck(base));
      if (!list) return null; // nothing kept: try again next time, the recording may be fixed by then
      // Not fresh: try live again in a minute, not in ten.
      kept.set(key, { at: live && !fresh ? Date.now() - LIVE_EXAMPLES_MS + 60_000 : Date.now(), list, standIn: live && !fresh && !held });
      return list;
    })().finally(() => making.delete(key));
    making.set(key, p);
  }
  return p;
}

/**
 * The three goods examples. Example 1 is Undertow's real fact check of TRUMP (never typed by hand);
 * example 2 is that delivery with two numbers changed; example 3 is a text summary. Live config: made
 * from live data, refreshed as LIVE_EXAMPLES_MS says; when the live check fails the last live ones are
 * kept, and the recording stands in, saying so, only when there are none. Replay or record config: made from the recorded data once and kept, so asking for them
 * spends no Coingecko credits. When neither has TRUMP, only the summary comes back.
 */
export async function getGoodsExamples(config?: EngineConfig): Promise<GoodsExample[]> {
  const base = config ?? loadConfig();
  const live = base.mode === "live";
  const key = examplesKey(base);
  const k = kept.get(key);
  const age = k ? Date.now() - k.at : Infinity;
  // Each caller gets its own copy, so nobody can change the shared one.
  if (k && (!live || age < LIVE_EXAMPLES_MS)) return structuredClone(k.list);
  if (k && age < LIVE_EXAMPLES_STALE_MS) {
    void make(key, base, live).catch(() => undefined);
    return structuredClone(k.list);
  }
  return structuredClone((await make(key, base, live)) ?? [summaryExample()]);
}
