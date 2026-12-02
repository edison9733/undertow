/**
 * Token fact check: the one service here with a real, paid data source behind
 * it. (New in December 2026, built for the Long Tail hackathon; the other
 * services in services.ts are the local stand-ins from before.)
 *
 * The answer comes from Undertow's engine at the root of this repository,
 * which reads a Solana token's trades, wallets and holders from the Coingecko
 * on-chain API and re-reads sample trades from Solana. It is sold like every
 * other service: the buyer's x402 payment lands in the order's escrow vault,
 * the answer's hash is committed on-chain before the money moves, and an
 * order this merchant cannot answer (no data, a timeout, an answer that fails
 * its own validation) is refunded, never delivered half-made.
 */
import { fileURLToPath } from 'node:url';
import { toUnits } from '@tessera/sdk';
import type { EngineConfig } from '../../../../src/engine/config.js';
import type { FactCheck } from '../../../../src/engine/fact-check.js';
import type { Service } from './services.js';

/**
 * Undertow's engine lives outside tessera/, at the root of the repository. An
 * image built from tessera/ alone (tessera/Dockerfile) does not contain it: the
 * server then starts without the fact check and says so once, rather than
 * failing to start at all. tessera/Dockerfile.agents builds from the root and
 * has it. The engine needs no npm package for a fact check.
 */
const engine = await Promise.all([import('../../../../src/engine/config.js'), import('../../../../src/engine/fact-check.js')])
  .then(([config, check]) => ({ loadConfig: config.loadConfig, ...check }))
  .catch((e: unknown) => {
    console.warn(`token fact check is off: Undertow's engine could not be loaded (${e instanceof Error ? e.message : String(e)})`);
    return null;
  });

/** The recorded Coingecko responses that ship with the repository, for running without a key. */
const RECORDED = fileURLToPath(new URL('../../../../fixtures/recorded', import.meta.url));

/**
 * The engine reads Solana mainnet (sample trades re-read as receipts). In Tessera,
 * SOLANA_RPC_URL is the devnet RPC, so the engine gets its own: UNDERTOW_RPC_URL,
 * else the public mainnet endpoint.
 */
const MAINNET_RPC = process.env.UNDERTOW_RPC_URL?.trim() || 'https://api.mainnet-beta.solana.com';

function engineConfig(): EngineConfig | null {
  if (!engine) return null;
  const base = { ...engine.loadConfig(), rpcUrl: MAINNET_RPC };
  // Wherever this server is started from, the recordings are found next to the engine.
  return process.env.UNDERTOW_FIXTURES?.trim() ? base : { ...base, fixturesDir: RECORDED };
}

/**
 * Whether this server sells fact checks at all. With a Coingecko key it sells
 * live ones. Without one the engine can only replay recorded responses, and
 * selling a recording as a fresh check would be selling stale data: it is
 * offered only where that is said out loud (FACTCHECK_SELL_RECORDED=1, as the
 * local tests do), and every such answer says "replay" and when it was recorded.
 */
export function tokenCheckOffered(): boolean {
  const cfg = engineConfig();
  return cfg !== null && (cfg.mode !== 'replay' || process.env.FACTCHECK_SELL_RECORDED === '1');
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const tokenOf = (input: unknown): string | undefined => (isRecord(input) && typeof input.token === 'string' ? input.token.trim() : undefined);

/** A check may take this long before the order is refunded instead. Well inside the delivery window. */
const TIMEOUT_MS = 45_000;
/** Checks run this many at a time: each is some twenty Coingecko calls, and the key's rate limit is shared. */
const MAX_AT_ONCE = 3;
/** A paid order waits at most this long for a free slot before it is refunded. */
const MAX_WAIT_MS = 60_000;
/** Buyers asking about the same token share a check while it runs and for this long after (the answer says when it was made). */
const SHARE_MS = 30_000;
const MAX_SHARED = 64;

let running = 0;
const waiting: Array<() => void> = [];

async function slot(): Promise<() => void> {
  if (running >= MAX_AT_ONCE) {
    await new Promise<void>((resolve, reject) => {
      const go = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        const i = waiting.indexOf(go);
        if (i >= 0) waiting.splice(i, 1);
        reject(new Error('the fact-check service is busy; the order is refunded'));
      }, MAX_WAIT_MS);
      waiting.push(go);
    });
  } else {
    running += 1;
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    // Hand the slot straight to whoever waited longest, so `running` never dips and lets a third party jump the queue.
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  };
}

/** A check in progress (done = null) or finished at `done` (ms). */
type Shared = { done: number | null; value: Promise<FactCheck> };
const shared = new Map<string, Shared>();

function check(token: string): Promise<FactCheck> {
  const run = engine?.factCheck;
  if (!run) return Promise.reject(new Error('the fact-check engine is not installed on this server'));
  const now = Date.now();
  for (const [k, e] of shared) if (e.done !== null && now - e.done > SHARE_MS) shared.delete(k);
  const hit = shared.get(token);
  if (hit) return hit.value;
  const value = (async () => {
    const release = await slot();
    try {
      // factCheck settles only once everything it started has stopped, so the slot is free for real.
      return await run(token, { config: engineConfig() ?? undefined, timeoutMs: TIMEOUT_MS });
    } finally {
      release();
    }
  })();
  if (shared.size < MAX_SHARED) {
    const mine: Shared = { done: null, value };
    shared.set(token, mine);
    value.then(
      () => {
        mine.done = Date.now();
      },
      // A check that failed is not shared: the next buyer gets a fresh try.
      () => {
        if (shared.get(token) === mine) shared.delete(token);
      },
    );
  }
  return value;
}

export const tokenCheck: Service = {
  sku: 'token-check',
  name: 'Token fact check',
  description:
    'Who is really trading a Solana token: how much of its volume comes from bots, round trips and real traders, holder and authority checks, ' +
    'and a verdict, each finding with its rule. Read from the Coingecko on-chain API; sample trades are re-read from Solana.',
  tags: ['data', 'token', 'fact-check', 'coingecko', 'trading'],
  price: toUnits('0.40'),
  example: { token: 'TRUMP' },
  listed: tokenCheckOffered,
  rejects(input) {
    if (!engine) return 'this merchant cannot sell fact checks right now: the fact-check engine is not installed on this server';
    if (!tokenCheckOffered()) return 'this merchant is not selling fact checks right now: it has no Coingecko API key';
    if (!isRecord(input) || input.token === undefined) return 'input.token is required: a Solana token mint, a pool address or a ticker';
    const bad = engine.factCheckQueryProblem(input.token);
    return bad ? `input.${bad}` : undefined;
  },
  async run(input) {
    const token = tokenOf(input);
    if (token === undefined) throw new Error('input.token is required');
    return check(token);
  },
  // The arbiter's test, and this merchant's own before it commits a hash: a complete, self-consistent
  // fact check that answers the token that was asked about. Without the engine nothing can be judged
  // valid; a server without it never sold a fact check either.
  valid(output, input) {
    if (!engine) return false;
    if (input === undefined) return engine.factCheckProblem(output) === undefined;
    const token = tokenOf(input);
    // A request that named no token has no valid answer.
    return token !== undefined && engine.factCheckProblem(output, token) === undefined;
  },
};
