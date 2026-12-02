/**
 * The payment check, on the buyer's side: before a buyer agent pays an x402
 * quote, Undertow's engine (at the root of this repository) asks the Coingecko
 * API what the payment really is. Is the asset the real one or a look-alike,
 * what is the amount worth in USD against this buyer's own limit, is a
 * stablecoin holding its peg. (New in December 2026.)
 *
 * Undertow checks before the money moves; Tessera holds it until the work is
 * proven. So a "block" stops the purchase before anything is signed, and an
 * "escrow" answer is what every Tessera purchase does anyway. Devnet USDC has
 * no market of its own: the engine values it as mainnet USDC and says so.
 *
 * It is off unless a buyer is given a limit (BUYER_MAX_USD where buyers are
 * built: buy.ts and swarm.ts).
 */
import { fileURLToPath } from 'node:url';
import type { PaymentRequirements } from '@x402/core/types';
import type { EngineConfig, loadConfig } from '../../../../src/engine/config.js';
import type { usd } from '../../../../src/engine/format.js';
import type { checkPayment, PaymentCheck } from '../../../../src/engine/pay-check.js';
import type { PaymentCheckHook } from './buyer.js';

/** What this file needs from Undertow's engine. */
export type PayCheckEngine = { loadConfig: typeof loadConfig; checkPayment: typeof checkPayment; usd: typeof usd };

const fromRepository = (): Promise<PayCheckEngine> =>
  Promise.all([import('../../../../src/engine/config.js'), import('../../../../src/engine/pay-check.js'), import('../../../../src/engine/format.js')]).then(
    ([config, pay, format]) => ({ loadConfig: config.loadConfig, checkPayment: pay.checkPayment, usd: format.usd }),
  );

/**
 * Undertow's engine lives outside tessera/, at the root of the repository. An
 * image built from tessera/ alone does not contain it: buyers then run without
 * the payment check, and this says so once, rather than failing to start.
 */
export async function loadPayCheckEngine(
  load: () => Promise<PayCheckEngine> = fromRepository,
  warn: (line: string) => void = console.warn,
): Promise<PayCheckEngine | null> {
  try {
    return await load();
  } catch (e) {
    warn(`payment check is off: Undertow's engine could not be loaded (${e instanceof Error ? e.message : String(e)})`);
    return null;
  }
}

const engine = await loadPayCheckEngine();

/** The recorded Coingecko responses that ship with the repository, for running without a key. */
const RECORDED = fileURLToPath(new URL('../../../../fixtures/recorded', import.meta.url));

/** Mainnet for the engine (a recipient's history); in Tessera SOLANA_RPC_URL is the devnet RPC. */
const MAINNET_RPC = process.env.UNDERTOW_RPC_URL?.trim() || 'https://api.mainnet-beta.solana.com';

function engineConfig(e: PayCheckEngine): EngineConfig {
  const base = { ...e.loadConfig(), rpcUrl: MAINNET_RPC };
  // Wherever the buyer is started from, the recordings are found next to the engine.
  return process.env.UNDERTOW_FIXTURES?.trim() ? base : { ...base, fixturesDir: RECORDED };
}

/** A check may take this long; then the purchase is refused, before anything is signed. */
const TIMEOUT_MS = 20_000;

let saidReplay = false;

export type PaymentCheckOptions = {
  /** The most one payment may be worth, in USD. */
  maxUsd: number;
  /** One line per check: what was checked and the answer. */
  log?: (line: string) => void;
  /** The engine's settings; by default its own (live with COINGECKO_API_KEY, else the recordings). */
  config?: EngineConfig;
};

function summary(e: PayCheckEngine, r: PaymentCheck, maxUsd: number): string {
  const { whole, atomic, paperUsd } = r.amount;
  const what =
    whole !== null
      ? `${whole.toLocaleString('en-US', { maximumFractionDigits: Math.min(r.asset.decimals ?? 6, 20) })} ${r.asset.symbol ?? 'tokens'}`
      : `${atomic} atomic units`;
  const worth = paperUsd !== null ? e.usd(paperUsd) : 'no price';
  return `payment check: ${what} (${worth}) against a ${e.usd(maxUsd)} limit: ${r.decision}${r.dataMode === 'replay' ? ', from recorded data' : ''}`;
}

/**
 * The BuyerAgent hook, from a loaded engine, or null when there is none. It
 * checks each quote as the payer: the option's asset, amount, payTo and
 * network, against `maxUsd`. A check that cannot run refuses the purchase:
 * a limit nobody could check is not a limit.
 */
export function paymentCheckWith(e: PayCheckEngine | null, opts: PaymentCheckOptions): PaymentCheckHook | null {
  if (!e) return null;
  const { maxUsd } = opts;
  if (!Number.isFinite(maxUsd) || maxUsd <= 0) throw new Error(`the payment check needs a limit above 0 USD, not ${maxUsd}`);
  const cfg = opts.config ?? engineConfig(e);
  if (cfg.mode === 'replay' && !saidReplay) {
    saidReplay = true;
    console.warn(
      'payment check reads recorded Coingecko data: there is no COINGECKO_API_KEY. A token the recording does not have cannot be valued, ' +
        'so a payment in it is refused under the limit.',
    );
  }
  return async (option: PaymentRequirements) => {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(new Error(`no answer within ${TIMEOUT_MS / 1000} s`)), TIMEOUT_MS);
    let r: PaymentCheck;
    try {
      r = await e.checkPayment({
        asset: option.asset,
        amount: option.amount,
        payTo: option.payTo,
        network: option.network,
        maxUsd,
        role: 'payer',
        config: cfg,
        signal: stop.signal,
      });
    } catch (err) {
      throw new Error(`payment check could not run: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      clearTimeout(timer);
    }
    opts.log?.(summary(e, r, maxUsd));
    return r;
  };
}

/** The hook for a buyer, or null when Undertow's engine is not in this image. */
export function makePaymentCheck(opts: PaymentCheckOptions): PaymentCheckHook | null {
  return paymentCheckWith(engine, opts);
}

/**
 * The hook for a buyer a script builds: on when BUYER_MAX_USD is set, off
 * (null) when it is not. A value that is not a positive number stops the
 * script, so a typo never means "no limit".
 */
export function paymentCheckFromEnv(log?: (line: string) => void, env: NodeJS.ProcessEnv = process.env): PaymentCheckHook | null {
  const raw = env.BUYER_MAX_USD?.trim();
  if (!raw) return null;
  const maxUsd = Number(raw);
  if (!Number.isFinite(maxUsd) || maxUsd <= 0) {
    throw new Error(`BUYER_MAX_USD must be a positive number of USD (the most one payment may be worth), not "${raw.slice(0, 40)}"`);
  }
  return makePaymentCheck({ maxUsd, log });
}
