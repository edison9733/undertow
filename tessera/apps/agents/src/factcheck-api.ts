/**
 * Fact check, powered by Coingecko API: the read-only endpoints behind the
 * website's #/factcheck page and the Market's "Fact-check this delivery" step.
 * (New in December 2026, built for the Long Tail hackathon.)
 *
 *   POST /api/factcheck/goods           { deliverable, sku?, input?, role? }    role: buyer (default) | seller
 *   GET  /api/factcheck/trader/:wallet  ?party=seller (default) | buyer
 *   POST /api/factcheck/payment         { x402, maxUsd?, role?, index? }
 *                                       | { asset, amount | amountWhole, payTo?, maxUsd?, role?, network? }
 *                                       role: payer (default) | payee
 *   GET  /api/factcheck/examples        { goods, pay }: the examples, by stable id
 *
 * A buyer checks the seller, what it is asked to pay and what was delivered; a
 * seller checks the buyer, what it is offered and its own delivery before it
 * sends it. The answers come from Undertow's engine at the root of this
 * repository, which reads the Coingecko on-chain API and Solana mainnet. They
 * only read: nothing here signs, opens an order or moves money, and the
 * Coingecko key never leaves this server. Without a key the engine replays the
 * recorded responses, and every answer says so (dataMode "replay" and when the
 * data was recorded).
 */
import { fileURLToPath } from 'node:url';
import type { IRouter, Request, RequestHandler, Response } from 'express';
import type { CgError, Coingecko } from '../../../../src/engine/cg.js';
import type { DEVNET_TOKENS, EngineConfig, KNOWN_TOKENS, loadConfig } from '../../../../src/engine/config.js';
import type { checkGoods, getGoodsExamples } from '../../../../src/engine/goods-check.js';
import type { checkPayment, knownToken, networkOf, parseAmount, parseX402, PAY_EXAMPLES, PaymentCheckInput } from '../../../../src/engine/pay-check.js';
import type { TOKEN_PARAMS } from '../../../../src/engine/resolve.js';
import type { Run } from '../../../../src/engine/run.js';
import type { isAddress } from '../../../../src/engine/solana.js';
import type { checkTrader } from '../../../../src/engine/trader-check.js';
import type { CallRecord } from '../../../../src/engine/types.js';

/** What this file needs from Undertow's engine. */
export type FactcheckEngine = {
  loadConfig: typeof loadConfig;
  KNOWN_TOKENS: typeof KNOWN_TOKENS;
  DEVNET_TOKENS: typeof DEVNET_TOKENS;
  checkGoods: typeof checkGoods;
  getGoodsExamples: typeof getGoodsExamples;
  checkTrader: typeof checkTrader;
  checkPayment: typeof checkPayment;
  parseX402: typeof parseX402;
  parseAmount: typeof parseAmount;
  knownToken: typeof knownToken;
  networkOf: typeof networkOf;
  PAY_EXAMPLES: typeof PAY_EXAMPLES;
  isAddress: typeof isAddress;
  TOKEN_PARAMS: typeof TOKEN_PARAMS;
  Coingecko: typeof Coingecko;
  CgError: typeof CgError;
  Run: typeof Run;
};

const fromRepository = (): Promise<FactcheckEngine> =>
  Promise.all([
    import('../../../../src/engine/config.js'),
    import('../../../../src/engine/goods-check.js'),
    import('../../../../src/engine/trader-check.js'),
    import('../../../../src/engine/pay-check.js'),
    import('../../../../src/engine/solana.js'),
    import('../../../../src/engine/resolve.js'),
    import('../../../../src/engine/cg.js'),
    import('../../../../src/engine/run.js'),
  ]).then(([config, goods, trader, pay, solana, resolve, cg, run]) => ({
    loadConfig: config.loadConfig,
    KNOWN_TOKENS: config.KNOWN_TOKENS,
    DEVNET_TOKENS: config.DEVNET_TOKENS,
    checkGoods: goods.checkGoods,
    getGoodsExamples: goods.getGoodsExamples,
    checkTrader: trader.checkTrader,
    checkPayment: pay.checkPayment,
    parseX402: pay.parseX402,
    parseAmount: pay.parseAmount,
    knownToken: pay.knownToken,
    networkOf: pay.networkOf,
    PAY_EXAMPLES: pay.PAY_EXAMPLES,
    isAddress: solana.isAddress,
    TOKEN_PARAMS: resolve.TOKEN_PARAMS,
    Coingecko: cg.Coingecko,
    CgError: cg.CgError,
    Run: run.Run,
  }));

/**
 * Undertow's engine lives outside tessera/, at the root of the repository. An
 * image built from tessera/ alone does not contain it: the endpoints then
 * answer 503, and this says so once, rather than the server failing to start.
 */
export async function loadFactcheckEngine(
  load: () => Promise<FactcheckEngine> = fromRepository,
  warn: (line: string) => void = console.warn,
): Promise<FactcheckEngine | null> {
  try {
    return await load();
  } catch (e) {
    warn(`fact check endpoints are off: Undertow's engine could not be loaded (${e instanceof Error ? e.message : String(e)})`);
    return null;
  }
}

const engine = await loadFactcheckEngine();

/** The recorded Coingecko responses that ship with the repository, for running without a key. */
const RECORDED = fileURLToPath(new URL('../../../../fixtures/recorded', import.meta.url));

/**
 * The engine reads Solana mainnet (receipts, a wallet's age and funder). In
 * Tessera, SOLANA_RPC_URL is the devnet RPC, so the engine gets its own:
 * UNDERTOW_RPC_URL, else the public mainnet endpoint.
 */
const PUBLIC_MAINNET_RPC = 'https://api.mainnet-beta.solana.com';
const MAINNET_RPC = process.env.UNDERTOW_RPC_URL?.trim() || PUBLIC_MAINNET_RPC;

function engineConfig(e: FactcheckEngine): EngineConfig {
  const base = { ...e.loadConfig(), rpcUrl: MAINNET_RPC };
  // Wherever this server is started from, the recordings are found next to the engine.
  return process.env.UNDERTOW_FIXTURES?.trim() ? base : { ...base, fixturesDir: RECORDED };
}

/** A check may take this long; then it is stopped and the caller gets a 504. */
const TIMEOUT_MS = 45_000;
/**
 * Checks that run at once. They spend this server's Coingecko key, which vera's
 * paid fact checks share (factcheck.ts runs 3 of those at a time), so a burst
 * of free checks is turned away rather than queued behind each other.
 */
const MAX_AT_ONCE = 3;

const NOT_INSTALLED = 'fact check is not installed on this server';
const BUSY = 'the fact check is busy; try again in a moment';

/** A request this server will not run: answered with `status` and the reason. */
class Refused extends Error {
  constructor(
    message: string,
    readonly status = 400,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** An error message that is safe to show: short, one line. */
const publicMessage = (e: unknown) => String((e as Error)?.message ?? 'failed').replace(/\s+/g, ' ').slice(0, 300);

/** A call record with its public fields only, whatever else the engine may add to it later. */
function withPublicCalls<T extends { calls: CallRecord[] }>(r: T): T {
  return { ...r, calls: r.calls.map((c) => ({ id: c.id, service: c.service, path: c.path, status: c.status, ms: c.ms, at: c.at, source: c.source })) };
}

/**
 * Every answer leaves through here. The engine never puts a key in an answer;
 * this makes sure: the Coingecko key, and the mainnet RPC URL when it is a
 * private one (those often carry a key), are blanked if they ever show up.
 */
function send(res: Response, status: number, body: unknown, cfg?: EngineConfig): void {
  if (res.headersSent) return;
  let text = JSON.stringify(body) ?? 'null';
  for (const secret of [cfg?.cgKey, cfg && cfg.rpcUrl !== PUBLIC_MAINNET_RPC ? cfg.rpcUrl : null]) {
    if (secret && secret.length >= 8) text = text.split(secret).join('[hidden]');
  }
  res.status(status).type('application/json').send(text.replace(/CG-[A-Za-z0-9]{10,}/g, '[hidden]'));
}

// ------------------------------------------------------------ the input

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const missing = (v: unknown) => v === undefined || v === null || v === '';

function bodyOf(req: Request, shape: string): Record<string, unknown> {
  if (!isRecord(req.body)) throw new Refused(`send a JSON object: ${shape}`);
  return req.body;
}

/** One of `allowed`; `fallback` when it is left out. */
function oneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T, error: string): T {
  if (missing(v)) return fallback;
  if (typeof v === 'string' && (allowed as readonly string[]).includes(v)) return v as T;
  throw new Refused(error);
}

function maxUsdOf(v: unknown): number | null {
  if (missing(v)) return null;
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.trim()) : NaN;
  if (!Number.isFinite(n) || n < 0 || n > 1e12) throw new Refused('maxUsd must be a number of USD, 0 or more');
  return n;
}

function atomicOf(v: unknown): string {
  const s = typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!/^\d+$/.test(s)) throw new Refused('amount must be a whole number of atomic units (digits only); for whole units, send amountWhole');
  if (s.length > 30) throw new Refused('amount has more than 30 digits');
  if (/^0+$/.test(s)) throw new Refused('the amount must be more than 0');
  return s;
}

/** A mint, or a known symbol. On devnet a symbol means the devnet mint that stands for it (Circle's devnet USDC). */
function assetOf(e: FactcheckEngine, v: unknown, network: string | null): string {
  const list = e.KNOWN_TOKENS.map((k) => k.symbol).join(', ');
  const q = typeof v === 'string' ? v.trim().slice(0, 64) : '';
  if (!q) throw new Refused(`asset is required: a Solana mint address, or one of ${list}`);
  if (e.isAddress(q)) return q;
  const k = e.knownToken(q);
  if (!k) throw new Refused(`asset must be a Solana mint address, or one of ${list}`);
  if (e.networkOf(network) === 'devnet') {
    const dev = Object.entries(e.DEVNET_TOKENS).find(([, d]) => d.mainnetMint === k.mint);
    if (dev) return dev[0];
    throw new Refused(`${k.symbol} has no devnet mint Undertow knows; send the devnet mint address`);
  }
  return k.mint;
}

/**
 * Decimals for reading a whole-unit amount. Known tokens carry theirs; anything
 * else asks Coingecko for the token path checkPayment reads first, so a live
 * check serves that call from the engine's cache.
 */
async function decimalsOf(e: FactcheckEngine, mint: string, cfg: EngineConfig, signal: AbortSignal): Promise<number> {
  const dev = e.DEVNET_TOKENS[mint];
  const known = e.KNOWN_TOKENS.find((k) => k.mint === (dev?.mainnetMint ?? mint));
  if (known) return known.decimals;
  if (dev) throw new Refused("this devnet token's decimals are unknown; send amount in atomic units");
  try {
    const t = await new e.Coingecko(cfg, new e.Run(undefined, signal)).get(`/onchain/networks/solana/tokens/${mint}`, e.TOKEN_PARAMS);
    const d = Number(t.data?.data?.attributes?.decimals);
    if (Number.isInteger(d) && d >= 0 && d <= 30) return d;
    throw new Refused("Coingecko has no decimals for this token, so a whole-unit amount can't be read; send amount in atomic units");
  } catch (err) {
    if (err instanceof e.CgError && (err.status === 404 || err.status === 400)) {
      throw new Refused(
        cfg.mode === 'replay'
          ? 'this token is not in the recorded data, and this server has no Coingecko key, so its decimals are unknown; send amount in atomic units, or try one of the examples'
          : 'Coingecko does not know this token on Solana, so its decimals, and the amount in whole units, are unknown; send amount in atomic units, or paste the 402',
      );
    }
    throw err;
  }
}

// ------------------------------------------------------------ the routes

export type FactcheckApiOptions = {
  /** In front of the three checks. server.ts gives each client 20 every 10 minutes. */
  limit: RequestHandler;
  /** Undertow's engine: by default the one at the root of this repository; null when this image has none. */
  engine?: FactcheckEngine | null;
  /** The engine's settings: by default its own (live with COINGECKO_API_KEY, else the recordings), on Solana mainnet. */
  config?: EngineConfig;
  /** A check may take this long (ms) before it is stopped and answered 504. */
  timeoutMs?: number;
  /** Checks that may run at once; one more is answered 503 until a slot is free. */
  maxAtOnce?: number;
  /** Make the goods examples now, so the first visitor does not wait for a live fact check. */
  warm?: boolean;
};

type Work = (cfg: EngineConfig, signal: AbortSignal) => Promise<unknown>;

/**
 * Mounts the four endpoints on `app`, which must already parse JSON bodies
 * (server.ts does, up to 64 kb). Errors are { error } with 400 (bad input),
 * 429 (from `limit`), 502 (the engine failed), 503 (no engine, or busy) or 504
 * (too slow).
 */
export function mountFactcheck(app: IRouter, opts: FactcheckApiOptions): void {
  const e = opts.engine === undefined ? engine : opts.engine;
  const timeoutMs = opts.timeoutMs ?? TIMEOUT_MS;
  const maxAtOnce = opts.maxAtOnce ?? MAX_AT_ONCE;
  const settings = (x: FactcheckEngine) => opts.config ?? engineConfig(x);
  let running = 0;
  if (opts.warm && e) {
    // Make the goods examples now, and look at them every 5 minutes: once they are older than
    // LIVE_EXAMPLES_MS this remakes them in the background, so no visitor waits for a live fact check.
    const warm = () => void e.getGoodsExamples(settings(e)).catch(() => undefined);
    warm();
    setInterval(warm, 5 * 60_000).unref();
  }

  /**
   * One check, stopped after `timeoutMs` or when the caller hangs up. Its slot
   * is given back when the engine has really stopped, not when the answer went
   * out, so checks that overran cannot pile up past the limit.
   */
  async function guarded(what: string, res: Response, cfg: EngineConfig, work: Work): Promise<void> {
    if (running >= maxAtOnce) {
      res.setHeader('Retry-After', '20');
      return send(res, 503, { error: BUSY }, cfg);
    }
    running += 1;
    const stop = new AbortController();
    const late = new Error(`the check took longer than ${timeoutMs / 1000} s and was stopped; try again in a minute`);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        stop.abort(late);
        reject(late);
      }, timeoutMs);
    });
    // A caller that went away does not keep spending Coingecko calls.
    const hungUp = () => {
      if (!res.writableEnded) stop.abort(new Error('the caller went away'));
    };
    res.on('close', hungUp);
    const done = (async () => work(cfg, stop.signal))();
    try {
      send(res, 200, await Promise.race([done, deadline]), cfg);
    } catch (err) {
      if (err instanceof Refused) send(res, err.status, { error: err.message, ...err.extra }, cfg);
      else if (stop.signal.reason === late) send(res, 504, { error: late.message }, cfg);
      else if (!stop.signal.aborted) {
        console.warn(`[factcheck] ${what}: ${publicMessage(err).slice(0, 160)}`);
        send(res, 502, { error: publicMessage(err) }, cfg);
      }
      // Otherwise the caller hung up: there is nobody to answer.
    } finally {
      clearTimeout(timer);
      res.off('close', hungUp);
      const free = () => {
        running -= 1;
      };
      done.then(free, free);
    }
  }

  /** The engine is there, the input is read (a 400 if not), then the check runs. */
  const route =
    (what: string, prepare: (x: FactcheckEngine, req: Request) => Work): RequestHandler =>
    async (req, res) => {
      if (!e) return send(res, 503, { error: NOT_INSTALLED });
      let work: Work;
      try {
        work = prepare(e, req);
      } catch (err) {
        if (err instanceof Refused) return send(res, err.status, { error: err.message, ...err.extra });
        throw err;
      }
      await guarded(what, res, settings(e), work);
    };

  // The three checks in the order a deal happens.
  // 1. The other side: the seller a buyer is about to pay, or the buyer a seller is about to serve.
  app.get(
    '/api/factcheck/trader/:wallet',
    opts.limit,
    route('trader', (x, req) => {
      const wallet = String(req.params.wallet ?? '').trim();
      if (!x.isAddress(wallet)) throw new Refused('that is not a Solana address');
      const party = oneOf(req.query.party, ['seller', 'buyer'] as const, 'seller', 'party must be "seller" or "buyer"');
      return async (cfg, signal) => withPublicCalls(await x.checkTrader(wallet, { party, config: cfg, signal }));
    }),
  );

  // 2. The payment: what a buyer is asked to pay (payer), or what a seller is offered (payee).
  // The same input as Undertow's own POST /api/pay.
  app.post(
    '/api/factcheck/payment',
    opts.limit,
    route('payment', (x, req) => {
      const b = bodyOf(req, '{ x402 } or { asset, amount, payTo?, maxUsd?, role?, network? }');
      const role = oneOf(b.role, ['payer', 'payee'] as const, 'payer', 'role must be "payer" or "payee"');
      const maxUsd = maxUsdOf(b.maxUsd);

      // A pasted 402: check the Solana option at `index`, and say how many there were.
      if (b.x402 !== undefined && b.x402 !== null) {
        const parsed = x.parseX402(b.x402);
        const notes = parsed.notes ?? [];
        if (parsed.error || !parsed.inputs.length) throw new Refused(parsed.error ?? 'this 402 offers no Solana payment', 400, { notes });
        const options = parsed.inputs.length;
        const index = missing(b.index) ? 0 : Number(b.index);
        if (!Number.isInteger(index) || index < 0 || index >= options) {
          throw new Refused(options === 1 ? 'index must be 0: this 402 has one Solana payment option' : `index must be 0 to ${options - 1}: this 402 has ${options} Solana payment options`);
        }
        const picked = parsed.inputs[index] as PaymentCheckInput;
        return async (cfg, signal) => ({
          ...withPublicCalls(await x.checkPayment({ ...picked, maxUsd, role, config: cfg, signal })),
          options,
          index,
          x402Notes: notes,
        });
      }

      // Filled in by hand
      const network = missing(b.network) ? null : String(b.network).trim().slice(0, 100);
      const asset = assetOf(x, b.asset, network);
      const payTo = missing(b.payTo) ? '' : String(b.payTo).trim();
      if (payTo && !x.isAddress(payTo)) throw new Refused('payTo must be a Solana address');
      const hasAtomic = !missing(b.amount);
      const hasWhole = !missing(b.amountWhole);
      if (hasAtomic && hasWhole) throw new Refused('send amount (atomic units) or amountWhole, not both');
      if (!hasAtomic && !hasWhole) throw new Refused('send amount (atomic units, digits only) or amountWhole (whole units)');
      const atomic = hasAtomic ? atomicOf(b.amount) : null;
      const whole = b.amountWhole;
      if (hasWhole && typeof whole !== 'string' && typeof whole !== 'number') throw new Refused('amountWhole must be a number');

      return async (cfg, signal) => {
        let amount = atomic;
        if (amount === null) {
          const decimals = await decimalsOf(x, asset, cfg, signal);
          try {
            amount = x.parseAmount(whole as string | number, decimals);
          } catch (err) {
            throw new Refused(publicMessage(err));
          }
          if (/^0+$/.test(amount)) throw new Refused('the amount must be more than 0');
        }
        return withPublicCalls(await x.checkPayment({ asset, amount, payTo: payTo || null, maxUsd, role, network, config: cfg, signal }));
      };
    }),
  );

  // 3. The goods: what a seller delivered, checked by the buyer before releasing the money,
  // or by the seller before sending it. The verdict and claims are the same; the advice is not.
  app.post(
    '/api/factcheck/goods',
    opts.limit,
    route('goods', (x, req) => {
      const b = bodyOf(req, '{ deliverable, sku?, input?, role? }');
      const { deliverable } = b;
      if (deliverable === undefined || deliverable === null) throw new Refused('deliverable is required: the JSON the seller delivered, or is about to deliver');
      const role = oneOf(b.role, ['buyer', 'seller'] as const, 'buyer', 'role must be "buyer" or "seller"');
      if (!missing(b.sku) && (typeof b.sku !== 'string' || b.sku.length > 64)) throw new Refused('sku must be the skill id the goods were sold under, such as "token-check"');
      const sku = typeof b.sku === 'string' && b.sku ? b.sku : null;
      if (b.input !== undefined && b.input !== null && !isRecord(b.input)) throw new Refused('input must be a JSON object: the order input, such as { "token": "TRUMP" }');
      const input = isRecord(b.input) ? b.input : undefined;
      return async (cfg, signal) => withPublicCalls(await x.checkGoods(deliverable, { role, sku, input, config: cfg, signal }));
    }),
  );

  // The examples the page offers in each mode, by stable id. Without a key they come from the
  // recorded data, built once and kept; with one, example 1 is one live fact check shared by every
  // visitor and refreshed in the background every 10 minutes (goods-check.ts, LIVE_EXAMPLES_MS).
  // Either way the server-wide limit is enough.
  app.get('/api/factcheck/examples', async (_req, res) => {
    if (!e) return send(res, 503, { error: NOT_INSTALLED });
    const cfg = settings(e);
    try {
      send(res, 200, { goods: await e.getGoodsExamples(cfg), pay: e.PAY_EXAMPLES }, cfg);
    } catch (err) {
      console.warn(`[factcheck] examples: ${publicMessage(err).slice(0, 160)}`);
      send(res, 502, { error: publicMessage(err) }, cfg);
    }
  });
}
