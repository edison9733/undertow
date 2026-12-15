/**
 * The fact check on the agents server: the routes in factcheck-routes.ts, with
 * Undertow's engine loaded from the root of this repository and its settings.
 * (New in December 2026, built for the Long Tail hackathon.)
 */
import { fileURLToPath } from 'node:url';
import type { IRouter } from 'express';
import type { EngineConfig } from '../../../../src/engine/config.js';
import { mountFactcheckRoutes, PUBLIC_MAINNET_RPC, type FactcheckEngine, type FactcheckRouteOptions } from './factcheck-routes.js';

export type { FactcheckEngine } from './factcheck-routes.js';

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
const MAINNET_RPC = process.env.UNDERTOW_RPC_URL?.trim() || PUBLIC_MAINNET_RPC;

function engineConfig(e: FactcheckEngine): EngineConfig {
  const base = { ...e.loadConfig(), rpcUrl: MAINNET_RPC };
  // Wherever this server is started from, the recordings are found next to the engine.
  return process.env.UNDERTOW_FIXTURES?.trim() ? base : { ...base, fixturesDir: RECORDED };
}

export type FactcheckApiOptions = Omit<FactcheckRouteOptions, 'engine' | 'settings'> & {
  /** Undertow's engine: by default the one at the root of this repository; null when this image has none. */
  engine?: FactcheckEngine | null;
  /** The engine's settings: by default its own (live with COINGECKO_API_KEY, else the recordings), on Solana mainnet. */
  config?: EngineConfig;
};

/** Mounts the four endpoints on `app`, which must already parse JSON bodies (server.ts does, up to 64 kb). */
export function mountFactcheck(app: IRouter, opts: FactcheckApiOptions): void {
  const { engine: given, config, ...rest } = opts;
  mountFactcheckRoutes(app, { ...rest, engine: given === undefined ? engine : given, settings: (e) => config ?? engineConfig(e) });
}
