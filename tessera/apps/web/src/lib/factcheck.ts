/**
 * The fact check's four endpoints on the agents server, typed. The shapes
 * mirror Undertow's engine (src/engine/goods-check.ts, trader-check.ts and
 * pay-check.ts at the root of the repository) and are declared here rather
 * than imported, so the site's build never pulls in the engine. The Coingecko
 * key stays on the server; without one the server replays recorded data and
 * every answer says so (dataMode "replay" and recordedAt).
 */
import { AGENTS_URL } from './client';

export const COINGECKO_API_URL = 'https://www.coingecko.com/en/api/';
/**
 * The server that answers the checks. Undertow's own deploy serves this site and
 * the checks from one address (VITE_FACTCHECK_URL "same-origin"); otherwise they
 * are on the agents server.
 */
const factcheckUrl = import.meta.env.VITE_FACTCHECK_URL as string | undefined;
const FACTCHECK_URL = factcheckUrl === 'same-origin' ? '' : factcheckUrl || AGENTS_URL;
/** A production build made with neither address has no server to ask. */
export const FACTCHECK_OFF = FACTCHECK_URL === 'https://agents.invalid';
export const FACTCHECK_LOCAL = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/.test(FACTCHECK_URL);

// ---------- the page's address ----------

/** Who is asking (the hash's `as`) and which of the three checks is open (`check`). */
export type FactCheckMode = 'buyer' | 'seller';
export type FactCheckStep = 'party' | 'payment' | 'goods';

/** "#/factcheck?as=buyer&check=party&wallet=..." without the "#", for Link and go(). */
export function factCheckPath(q: { as?: FactCheckMode; check?: FactCheckStep; wallet?: string }): string {
  const p = new URLSearchParams({ as: q.as ?? 'buyer', check: q.check ?? 'party' });
  if (q.wallet) p.set('wallet', q.wallet);
  return `/factcheck?${p}`;
}

// ---------- shapes, as the engine returns them ----------

export type GoodsRole = 'buyer' | 'seller';
export type TraderParty = 'seller' | 'buyer';
export type PayRole = 'payer' | 'payee';
export type DataMode = 'live' | 'replay';

export interface CallRecord {
  id: string;
  service: 'coingecko' | 'solana-rpc' | 'jupiter';
  path: string;
  status: number;
  ms: number;
  at: string;
  source: string;
}

/** What every answer carries about where its data came from. */
export interface Sourced {
  calls: CallRecord[];
  dataMode: DataMode;
  recordedAt: string | null;
  checkedAt: string;
  attribution: string;
}

export type GoodsVerdict = 'holds' | 'partly' | 'false' | 'nothing-to-check';
export type GoodsClaimStatus = 'confirmed' | 'differs' | 'false' | 'not-found' | 'not-checked';
export type GoodsClaimKind = 'token' | 'price' | 'liquidity' | 'volume' | 'real-share' | 'transaction' | 'wallet' | 'structure';

export interface GoodsClaim {
  id: string;
  kind: GoodsClaimKind;
  claim: string;
  found: string | null;
  status: GoodsClaimStatus;
  text: string;
  callIds: string[];
  link: string | null;
}

export interface GoodsCheck extends Sourced {
  verdict: GoodsVerdict;
  advice: string;
  role: GoodsRole;
  claims: GoodsClaim[];
  token: { mint: string; symbol: string | null; name: string | null } | null;
}

export type VerdictLevel = 'clear' | 'caution' | 'avoid';

export interface TraderCheck extends Sourced {
  address: string;
  party: TraderParty;
  found: boolean;
  link: string;
  firstSeenAt: string | null;
  signaturesSeen: number | null;
  moreThanLimit: boolean;
  funder: string | null;
  recentTx: Array<{ signature: string; at: string | null; url: string }>;
  holdingsUsd: number | null;
  topHoldings: Array<{ mint: string; symbol: string; amount: number | null; valueUsd: number }>;
  realizedPnlUsd: number | null;
  unrealizedPnlUsd: number | null;
  tokensTraded: number | null;
  longTail: Array<{
    mint: string;
    symbol: string;
    valueUsd: number;
    verdict: VerdictLevel | null;
    verdictLabel: string | null;
    realShare: number | null;
    topFinding: string | null;
    reportUrl: string;
    error?: string;
  }>;
  points: string[];
  notes: string[];
}

export type PayLevel = 'block' | 'warn' | 'ok';
export type PayDecision = 'pay' | 'escrow' | 'block';

export interface PayReason {
  rule: string;
  level: PayLevel;
  text: string;
  callIds: string[];
}

export interface PaymentCheck extends Sourced {
  decision: PayDecision;
  advice: string;
  role: PayRole;
  network: 'mainnet' | 'devnet' | 'unknown';
  reasons: PayReason[];
  asset: {
    mint: string;
    symbol: string | null;
    name: string | null;
    decimals: number | null;
    known: { symbol: string; stable: boolean } | null;
    lookalikeOf: string | null;
    priceUsd: number | null;
    liquidityUsd: number | null;
    volume24hUsd: number | null;
  };
  amount: { atomic: string; whole: number | null; paperUsd: number | null; exitUsd: number | null; haircut: number | null; maxUsd: number | null };
  volume: { verdict: VerdictLevel; verdictLabel: string; realShare: number | null; trades: number; topFindings: string[]; reportUrl: string } | null;
  recipient: {
    address: string;
    checked: boolean;
    note: string | null;
    firstSeenAt: string | null;
    signaturesSeen: number | null;
    moreThanLimit: boolean;
    funder: string | null;
    holdingsUsd: number | null;
    realizedPnlUsd: number | null;
  } | null;
  resource: string | null;
  note: string;
  /** For a pasted 402: how many Solana options it offered, which one was checked, and what was skipped. */
  options?: number;
  index?: number;
  x402Notes?: string[];
}

export type GoodsExampleId = 'as-delivered' | 'two-changed' | 'summary';
export interface GoodsExample {
  id: GoodsExampleId;
  label: string;
  note: string | null;
  sku: string | null;
  input: { token: string } | null;
  deliverable: unknown;
}

export type PayExampleId = 'usdc' | 'over-limit' | 'lookalike' | 'long-tail';
export interface PayExample {
  id: PayExampleId;
  label: string;
  role: PayRole;
  symbol: string;
  amountWhole: string;
  input: { asset: string; amount: string; payTo?: string | null; maxUsd?: number | null; network?: string | null };
}

export interface FactCheckExamples {
  goods: GoodsExample[];
  payments: PayExample[];
}

// ---------- requests ----------

/** The server's own words when it has them; status 0 means it did not answer at all. */
export class FactCheckError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** A check may take the server 45 s, and a sleeping free server up to a minute to wake before that. */
const CHECK_TIMEOUT_MS = 100_000;
const NO_ANSWER = 'The agents server did not answer. It may be waking up: try again in a minute.';

/** The server's errors are short lowercase phrases ("that is not a Solana address"); on the page they read as sentences. */
function sentence(s: string): string {
  const t = s.trim();
  if (!t) return t;
  const u = t[0]!.toUpperCase() + t.slice(1);
  return /[.?:]$/.test(u) ? u : `${u}.`;
}

async function call<T>(path: string, body: unknown, signal: AbortSignal | undefined, timeoutMs = CHECK_TIMEOUT_MS): Promise<T> {
  if (FACTCHECK_OFF) throw new FactCheckError('This build of the site has no address for the agents server (VITE_AGENTS_URL), so the fact check cannot run here.', 0);
  const ctl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctl.abort();
  }, timeoutMs);
  const stop = () => ctl.abort();
  signal?.addEventListener('abort', stop, { once: true });
  try {
    const res = await fetch(`${FACTCHECK_URL}${path}`, {
      ...(body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      signal: ctl.signal,
    });
    const json = (await res.json().catch(() => null)) as (T & { error?: unknown }) | null;
    if (!res.ok || json === null) {
      const said = json && typeof json.error === 'string' && json.error.trim() ? sentence(json.error) : null;
      // A 5xx page that is not the server's JSON comes from the host in front of it, often while it wakes.
      if (said === null && res.status >= 500) throw new FactCheckError(NO_ANSWER, 0);
      if (res.status === 429) throw new FactCheckError(said ?? 'Too many checks from this address. Try again in a few minutes.', 429);
      throw new FactCheckError(said ?? `The fact check failed (HTTP ${res.status}).`, res.status);
    }
    return json;
  } catch (e) {
    if (e instanceof FactCheckError) throw e;
    if (signal?.aborted) throw e;
    if (timedOut) throw new FactCheckError(`The check took longer than ${Math.round(timeoutMs / 1000)} s and was stopped. Try again in a minute.`, 0);
    throw new FactCheckError(NO_ANSWER, 0);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The answer itself, or the one object inside it that is the answer (a server may wrap it). */
function answer<T>(json: unknown, is: (v: Record<string, unknown>) => boolean, what: string): T {
  if (isRecord(json)) {
    if (is(json)) return json as T;
    for (const v of Object.values(json)) if (isRecord(v) && is(v)) return { ...json, ...v } as T;
  }
  throw new FactCheckError(`The server's answer is not a ${what}.`, 502);
}

export async function checkGoods(req: { deliverable: unknown; sku?: string | null; input?: unknown; role: GoodsRole }, signal?: AbortSignal): Promise<GoodsCheck> {
  const json = await call<unknown>('/api/factcheck/goods', req, signal);
  return answer<GoodsCheck>(json, (v) => typeof v.verdict === 'string' && Array.isArray(v.claims), 'goods check');
}

export async function checkTrader(wallet: string, party: TraderParty, signal?: AbortSignal): Promise<TraderCheck> {
  const json = await call<unknown>(`/api/factcheck/trader/${encodeURIComponent(wallet)}?party=${party}`, undefined, signal);
  return answer<TraderCheck>(json, (v) => typeof v.address === 'string' && typeof v.found === 'boolean', 'wallet check');
}

export type PaymentRequest =
  | { x402: unknown; role: PayRole; maxUsd?: number | null }
  | { asset: string; amount: string; payTo?: string | null; maxUsd?: number | null; role: PayRole; network?: string | null };

export async function checkPayment(req: PaymentRequest, signal?: AbortSignal): Promise<PaymentCheck> {
  const json = await call<unknown>('/api/factcheck/payment', req, signal);
  return answer<PaymentCheck>(json, (v) => typeof v.decision === 'string' && Array.isArray(v.reasons), 'payment check');
}

const GOODS_IDS = new Set<string>(['as-delivered', 'two-changed', 'summary']);
const PAY_IDS = new Set<string>(['usdc', 'over-limit', 'lookalike', 'long-tail']);
const firstArray = (o: Record<string, unknown>, keys: string[]): unknown[] => {
  for (const k of keys) if (Array.isArray(o[k])) return o[k] as unknown[];
  return [];
};

/**
 * The examples. With a Coingecko key the server makes the goods examples from live data, which takes a few
 * seconds when it has none ready; `payments` asks for the payment examples alone, which are fixed and come at once.
 * Anything that is not one of the known ids is left out.
 */
export async function getExamples(signal?: AbortSignal, part?: 'payments'): Promise<FactCheckExamples> {
  const json = await call<unknown>(`/api/factcheck/examples${part ? `?part=${part}` : ''}`, undefined, signal, 50_000);
  if (!isRecord(json)) throw new FactCheckError("The server's examples are not in the expected shape.", 502);
  const goods = firstArray(json, ['goods', 'goodsExamples']).filter((e): e is GoodsExample => isRecord(e) && GOODS_IDS.has(String(e.id)) && typeof e.label === 'string');
  const payments = firstArray(json, ['payments', 'payment', 'pay', 'payExamples']).filter(
    (e): e is PayExample => isRecord(e) && PAY_IDS.has(String(e.id)) && typeof e.label === 'string' && isRecord(e.input) && typeof e.input.asset === 'string' && typeof e.input.amount === 'string',
  );
  return { goods, payments };
}

// ---------- amounts ----------

/** The payment tokens the form knows by name, as the engine's KNOWN_TOKENS lists them, plus Tessera's devnet USDC. */
export const KNOWN_PAY_TOKENS: ReadonlyArray<{ symbol: string; mint: string; decimals: number; network: 'solana' | 'solana-devnet' }> = [
  { symbol: 'USDC', mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', decimals: 6, network: 'solana' },
  { symbol: 'USDT', mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', decimals: 6, network: 'solana' },
  { symbol: 'PYUSD', mint: '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo', decimals: 6, network: 'solana' },
  { symbol: 'SOL', mint: 'So11111111111111111111111111111111111111112', decimals: 9, network: 'solana' },
  { symbol: 'devnet USDC', mint: '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU', decimals: 6, network: 'solana-devnet' },
];

/** A known payment token by its mint or its name (any case), or null. */
export function knownPayToken(q: string) {
  const t = q.trim();
  return KNOWN_PAY_TOKENS.find((k) => k.mint === t) ?? KNOWN_PAY_TOKENS.find((k) => k.symbol.toLowerCase() === t.toLowerCase()) ?? null;
}

/** Whole units to atomic units with exact digit math ("0.4", 6 -> "400000"), or null when it is not an amount. */
export function toAtomic(whole: string, decimals: number): string | null {
  const m = /^(\d*)(?:\.(\d*))?$/.exec(whole.trim());
  if (!m || (!m[1] && !m[2]) || !Number.isInteger(decimals) || decimals < 0 || decimals > 30) return null;
  const frac = (m[2] ?? '').replace(/0+$/, '');
  if (frac.length > decimals) return null;
  const atomic = BigInt((m[1] || '0') + frac.padEnd(decimals, '0')).toString();
  return atomic.length > 30 ? null : atomic;
}

/** The decimals that turn an example's whole amount into its atomic amount. */
export function decimalsOf(whole: string, atomic: string): number | null {
  for (let d = 0; d <= 18; d += 1) if (toAtomic(whole, d) === atomic) return d;
  return null;
}
