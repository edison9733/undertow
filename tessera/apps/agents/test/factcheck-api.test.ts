/**
 * The fact-check endpoints, on a bare express app with no chain and no keys:
 * the routes are mounted as server.ts mounts them, Coingecko and Solana are a
 * fake behind fetch (or the recorded responses, which make no call at all),
 * and nothing here starts the agents server.
 *
 *   npm run test:factcheck-api
 */
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import express, { type RequestHandler } from 'express';
import { SOLANA_DEVNET, USDC_DEVNET } from '@tessera/sdk';
import { loadConfig, SOL_MINT, USDC_MINT, type EngineConfig } from '../../../../src/engine/config.js';
import { GOODS_ADVICE, GOODS_ATTRIBUTION, TWO_CHANGED_NOTE, type GoodsCheck, type GoodsExample } from '../../../../src/engine/goods-check.js';
import { ADVICE, PAY_EXAMPLES, type PaymentCheck, type PayExample } from '../../../../src/engine/pay-check.js';
import { NO_MAINNET_HISTORY_NOTE, type TraderCheck } from '../../../../src/engine/trader-check.js';
import { loadFactcheckEngine, mountFactcheck, type FactcheckApiOptions, type FactcheckEngine } from '../src/factcheck-api.js';

const RECORDED = fileURLToPath(new URL('../../../../fixtures/recorded', import.meta.url));
/** The recordings, as a server with no Coingecko key runs. */
const replayConfig: EngineConfig = {
  ...loadConfig({ UNDERTOW_DATA: 'replay', UNDERTOW_FIXTURES: RECORDED } as unknown as NodeJS.ProcessEnv),
  rpcUrl: 'https://rpc.invalid',
};
/** A live config pointed at nowhere: every request goes through the fetch the test puts in place. */
const liveConfig: EngineConfig = { ...replayConfig, mode: 'live', cgKey: 'test-key-not-real', cgBase: 'https://coingecko.invalid/api/v3', rpcUrl: 'https://rpc.invalid' };

const TOK = `Tok${'1'.repeat(40)}`;
const TRADER = `Trad${'1'.repeat(40)}`;
const FUNDER = `Fund${'1'.repeat(40)}`;
const DEVNET_AGENT = `Dev${'1'.repeat(40)}`;
const STUCK = `Stuck${'1'.repeat(39)}`;
/** An order's vault, as a Tessera quote names it in payTo (made up). */
const ORDER = '7Np41oeYqPefeNQEHSv1UDhYrehxin3NStELsSKCT4K2';
const B58 = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const DAY = 86_400;

const real = (await loadFactcheckEngine())!;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const NOT_FOUND = { errors: [{ status: '404', title: 'Not Found' }] };

// The test's own requests to the local server go through the real fetch; the engine's go through the fake.
const realFetch = globalThis.fetch;
const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  globalThis.fetch = realFetch;
  for (const close of closers.splice(0)) await close();
});

type Answer = { status: number; text: string; body: any; headers: Headers };

/** The routes on a bare express app, mounted as server.ts mounts them, on a free local port. */
async function serve(opts: Partial<FactcheckApiOptions> = {}) {
  const app = express();
  app.use(express.json({ limit: '64kb', inflate: false }));
  mountFactcheck(app, { limit: (_req, _res, next) => next(), config: liveConfig, ...opts });
  app.use((_req, res) => void res.status(404).json({ error: 'not found' }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  closers.push(
    () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  );
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: 'GET' | 'POST', path: string, body?: unknown): Promise<Answer> => {
    const r = await realFetch(base + path, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    return { status: r.status, text, body: JSON.parse(text), headers: r.headers };
  };
  return { get: (path: string) => call('GET', path), post: (path: string, body?: unknown) => call('POST', path, body) };
}

/** Any request the engine makes fails the test: for checks that must run on the recordings alone, or not at all. */
function noNetwork(): string[] {
  const seen: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    seen.push(String(input instanceof Request ? input.url : input));
    throw new Error('no network in this test');
  }) as typeof fetch;
  return seen;
}

/**
 * A fake Coingecko and Solana. TOK is a token at 2 USD; TRADER a wallet first
 * seen 19 days ago with 20 transactions, funded by FUNDER, holding USDC and
 * SOL, with a realized profit; any other wallet has no mainnet history; USDC
 * trades at its peg.
 */
function fakeNetwork(): string[] {
  const seen: string[] = [];
  const now = Math.floor(Date.now() / 1000);
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    seen.push(url);
    const u = new URL(url);
    if (u.hostname === 'coingecko.invalid') {
      const p = u.pathname.replace(/^\/api\/v3/, '');
      if (p === '/simple/token_price/solana' && u.searchParams.get('contract_addresses') === USDC_MINT) {
        return json(200, { [USDC_MINT]: { usd: 0.999547, last_updated_at: now } });
      }
      if (p === `/onchain/networks/solana/tokens/${USDC_MINT}`) {
        return json(200, {
          data: {
            id: `solana_${USDC_MINT}`,
            attributes: { address: USDC_MINT, name: 'USD Coin', symbol: 'USDC', decimals: 6, price_usd: '0.99847', total_reserve_in_usd: '250000000', volume_usd: { h24: '900000000' } },
            relationships: { top_pools: { data: [] } },
          },
          included: [],
        });
      }
      if (p === `/onchain/networks/solana/tokens/${USDC_MINT}/info`) {
        return json(200, { data: { attributes: { mint_authority: 'no', freeze_authority: 'no', is_honeypot: 'no', gt_score: 90 } } });
      }
      if (p === `/onchain/networks/solana/tokens/${TOK}`) {
        return json(200, {
          data: {
            id: `solana_${TOK}`,
            attributes: { address: TOK, name: 'Tok Token', symbol: 'TOK', decimals: 6, price_usd: '2', total_reserve_in_usd: '50000', volume_usd: { h24: '120000' } },
            relationships: { top_pools: { data: [] } },
          },
          included: [],
        });
      }
      const w = /^\/onchain\/wallets\/([^/]+)\/(balances|pnl)$/.exec(p);
      if (w) {
        if (w[1] !== TRADER) return w[2] === 'balances' ? json(200, { data: { attributes: { total_value_usd: '0', balances: [] } } }) : json(404, NOT_FOUND);
        if (w[2] === 'balances') {
          return json(200, {
            data: {
              attributes: {
                total_value_usd: '5000.2',
                balances: [
                  { address: USDC_MINT, symbol: 'USDC', token_type: 'spl', balance: '3000', value_usd: '3000.2', total_reserve_in_usd: '300000000' },
                  { address: SOL_MINT, symbol: 'SOL', token_type: 'spl', balance: '20', value_usd: '2000', total_reserve_in_usd: '16000000000' },
                ],
              },
            },
          });
        }
        return json(200, { data: { attributes: { total_realized_pnl_usd: '12500.4', total_unrealized_pnl_usd: '-300', total_tokens: 17 } } });
      }
      return json(404, NOT_FOUND);
    }
    if (u.hostname === 'rpc.invalid') {
      const rpc = JSON.parse(String(init?.body ?? '{}'));
      if (rpc.method === 'getSignaturesForAddress') {
        if (rpc.params?.[0] !== TRADER) return json(200, { jsonrpc: '2.0', id: 1, result: [] });
        const limit = rpc.params?.[1]?.limit ?? 1000;
        const list = Array.from({ length: Math.min(limit, 20) }, (_, i) => ({ signature: `${'7'.repeat(80)}${B58[i]}x`, blockTime: now - i * DAY, err: null }));
        return json(200, { jsonrpc: '2.0', id: 1, result: list });
      }
      if (rpc.method === 'getTransaction') {
        return json(200, {
          jsonrpc: '2.0',
          id: 1,
          result: { blockTime: now - 19 * DAY, meta: { err: null, innerInstructions: [] }, transaction: { message: { accountKeys: [], instructions: [{ program: 'system', parsed: { type: 'transfer', info: { source: FUNDER, destination: TRADER, lamports: 1 } } }] } } },
        });
      }
      return json(200, { jsonrpc: '2.0', id: 1, result: null });
    }
    throw new Error(`unexpected request ${url}`);
  }) as typeof fetch;
  return seen;
}

/** What every check answer must carry, and must not. */
function wellFormed(a: Answer) {
  assert.equal(a.status, 200, a.text);
  assert.doesNotMatch(a.text, /test-key-not-real/);
  assert.equal(a.body.attribution, GOODS_ATTRIBUTION);
  for (const c of a.body.calls as unknown[]) assert.deepEqual(Object.keys(c as object).sort(), ['at', 'id', 'ms', 'path', 'service', 'source', 'status']);
}

// ------------------------------------------------------------ no engine, no limit

test('without the engine every endpoint answers 503 and says why, and that is said once at start', async () => {
  const warned: string[] = [];
  const missing = await loadFactcheckEngine(() => Promise.reject(new Error("Cannot find module '../../../../src/engine/goods-check.js'")), (l) => warned.push(l));
  assert.equal(missing, null);
  assert.equal(warned.length, 1);
  assert.match(warned[0]!, /^fact check endpoints are off: Undertow's engine could not be loaded \(Cannot find module/);

  const api = await serve({ engine: missing });
  for (const a of [
    await api.post('/api/factcheck/goods', { deliverable: { summary: 'x' } }),
    await api.get(`/api/factcheck/trader/${TRADER}`),
    await api.post('/api/factcheck/payment', { asset: 'USDC', amount: '400000' }),
    await api.get('/api/factcheck/examples'),
  ]) {
    assert.equal(a.status, 503);
    assert.deepEqual(a.body, { error: 'fact check is not installed on this server' });
  }
});

test('the rate limit sits in front of every check, and a refused request never reaches the engine', async () => {
  noNetwork();
  let goodsRuns = 0;
  const counted: FactcheckEngine = {
    ...real,
    checkGoods: (d, o) => {
      goodsRuns += 1;
      return real.checkGoods(d, o);
    },
  };
  // The shape server.ts's perClient limiter answers with: 429, Retry-After and { error }.
  let hits = 0;
  const limit: RequestHandler = (_req, res, next) => {
    hits += 1;
    if (hits <= 2) return next();
    res.setHeader('Retry-After', '600');
    res.status(429).json({ error: 'too many fact checks from this address; try again in 600 s' });
  };
  const api = await serve({ engine: counted, limit });
  const summary = { deliverable: { summary: 'A short comparison of three agent payment APIs.' } };
  assert.equal((await api.post('/api/factcheck/goods', summary)).status, 200);
  assert.equal((await api.post('/api/factcheck/goods', summary)).status, 200);
  for (const a of [
    await api.post('/api/factcheck/goods', summary),
    await api.get(`/api/factcheck/trader/${TRADER}`),
    await api.post('/api/factcheck/payment', { asset: 'USDC', amount: '400000' }),
  ]) {
    assert.equal(a.status, 429);
    assert.equal(a.headers.get('retry-after'), '600');
    assert.match(a.body.error, /^too many fact checks/);
  }
  assert.equal(goodsRuns, 2);
  // The examples make no Coingecko call, so they are not counted against the checks.
  assert.equal((await api.get('/api/factcheck/examples')).status, 200);
  assert.equal(hits, 5);
});

// ------------------------------------------------------------ the recorded data

test('the examples come from the recorded data, by stable id, with no call out', async () => {
  const seen = noNetwork();
  const api = await serve({ config: replayConfig });
  const a = await api.get('/api/factcheck/examples');
  assert.equal(a.status, 200, a.text);
  const goods = a.body.goods as GoodsExample[];
  assert.deepEqual(
    goods.map((g) => g.id),
    ['as-delivered', 'two-changed', 'summary'],
  );
  assert.equal(goods[1]!.note, TWO_CHANGED_NOTE);
  assert.deepEqual(goods[0]!.input, { token: 'TRUMP' });
  assert.equal(goods[0]!.sku, 'token-check');
  assert.deepEqual(
    (a.body.pay as PayExample[]).map((p) => p.id),
    ['usdc', 'over-limit', 'lookalike', 'long-tail'],
  );
  assert.deepEqual(a.body.pay, PAY_EXAMPLES);
  assert.deepEqual(seen, []);
});

test('the payment examples alone come without waiting for the goods examples', async () => {
  const api = await serve({ config: replayConfig });
  const all = (await api.get('/api/factcheck/examples')).body;
  const a = await api.get('/api/factcheck/examples?part=payments');
  assert.equal(a.status, 200);
  assert.deepEqual(a.body, { goods: [], pay: all.pay });
});

test('the goods examples, checked on recorded data as buyer and as seller: same verdict and claims, each its own advice', async () => {
  const seen = noNetwork();
  const api = await serve({ config: replayConfig });
  const goods = (await api.get('/api/factcheck/examples')).body.goods as GoodsExample[];
  const expected = { 'as-delivered': 'holds', 'two-changed': 'false', summary: 'nothing-to-check' } as const;
  // What may differ between two runs of the same check: when it ran, and "made ... ago".
  const strip = (r: GoodsCheck) => ({ ...r, role: '', advice: '', checkedAt: '', claims: r.claims.map((c) => ({ ...c, text: c.text.replace(/made [^.]* ago/, '') })) });
  for (const g of goods) {
    const ask = { deliverable: g.deliverable, sku: g.sku, input: g.input };
    const asBuyer = await api.post('/api/factcheck/goods', ask);
    const asSeller = await api.post('/api/factcheck/goods', { ...ask, role: 'seller' });
    wellFormed(asBuyer);
    wellFormed(asSeller);
    const b = asBuyer.body as GoodsCheck;
    const s = asSeller.body as GoodsCheck;
    assert.equal(b.verdict, expected[g.id], g.id);
    assert.equal(b.role, 'buyer');
    assert.equal(s.role, 'seller');
    assert.equal(b.advice, GOODS_ADVICE.buyer[b.verdict]);
    assert.equal(s.advice, GOODS_ADVICE.seller[s.verdict]);
    assert.deepEqual(strip(s), strip(b), g.id);
    assert.equal(b.dataMode, 'replay');
  }
  assert.deepEqual(seen, []);
});

test('the payment examples on recorded data: the over-limit request is blocked for the payer, the long-tail token checked as payee', async () => {
  const seen = noNetwork();
  const api = await serve({ config: replayConfig });
  const ask = (id: PayExample['id']) => {
    const ex = PAY_EXAMPLES.find((x) => x.id === id)!;
    return api.post('/api/factcheck/payment', { ...ex.input, role: ex.role });
  };
  const usdc = await ask('usdc');
  wellFormed(usdc);
  assert.equal((usdc.body as PaymentCheck).decision, 'pay');
  const over = await ask('over-limit');
  wellFormed(over);
  const r = over.body as PaymentCheck;
  assert.equal(r.decision, 'block');
  assert.equal(r.advice, ADVICE.payer.block);
  assert.deepEqual(
    r.reasons.filter((x) => x.level === 'block').map((x) => x.rule),
    ['PAY-4'],
  );
  const tail = await ask('long-tail');
  wellFormed(tail);
  const t = tail.body as PaymentCheck;
  assert.equal(t.role, 'payee');
  assert.equal(t.dataMode, 'replay');
  assert.equal(t.advice, ADVICE.payee[t.decision]);
  assert.deepEqual(seen, []);
});

// ------------------------------------------------------------ live, on a fake network

test('goods checked live: true numbers hold, a price three times too high is false, and the key never comes back', async () => {
  const seen = fakeNetwork();
  const api = await serve();
  const delivery = (priceUsd: number) => ({ deliverable: { report: 'Tok today', mint: TOK, symbol: 'TOK', priceUsd } });

  const ok = await api.post('/api/factcheck/goods', delivery(2.02));
  wellFormed(ok);
  const g = ok.body as GoodsCheck;
  assert.equal(g.verdict, 'holds');
  assert.equal(g.advice, 'The goods hold up. Release the payment.');
  assert.equal(g.dataMode, 'live');
  assert.deepEqual(g.token, { mint: TOK, symbol: 'TOK', name: 'Tok Token' });
  assert.equal(g.claims.find((c) => c.kind === 'price')?.status, 'confirmed');

  const mine = await api.post('/api/factcheck/goods', { ...delivery(2.02), role: 'seller' });
  wellFormed(mine);
  assert.equal(mine.body.verdict, 'holds');
  assert.equal(mine.body.advice, 'Your delivery holds up against Coingecko and Solana. Deliver it.');
  assert.deepEqual(
    (mine.body as GoodsCheck).claims.map((c) => [c.kind, c.status]),
    g.claims.map((c) => [c.kind, c.status]),
  );

  const tripled = await api.post('/api/factcheck/goods', delivery(6));
  wellFormed(tripled);
  assert.equal(tripled.body.verdict, 'false');
  assert.equal(tripled.body.advice, 'The goods do not hold up. Dispute while the money is still in escrow.');
  assert.equal((tripled.body as GoodsCheck).claims.find((c) => c.kind === 'price')?.status, 'false');
  assert.ok(seen.every((u) => u.startsWith('https://coingecko.invalid/')), seen.join('\n'));
});

test('a seller or buyer checked live: party picks the points; a devnet-only wallet has no mainnet history', async () => {
  fakeNetwork();
  const api = await serve();

  const seller = await api.get(`/api/factcheck/trader/${TRADER}`);
  wellFormed(seller);
  const s = seller.body as TraderCheck;
  assert.equal(s.party, 'seller');
  assert.equal(s.found, true);
  assert.equal(s.holdingsUsd, 5000.2);
  assert.equal(s.funder, FUNDER);
  assert.equal(s.signaturesSeen, 20);
  assert.match(s.points[0]!, /^First seen on Solana mainnet .* with 20 transactions\.$/);
  assert.ok(s.points.some((p) => p.startsWith('Its first SOL came from')), s.points.join('\n'));
  assert.ok(s.points.some((p) => p.startsWith('Realized profit and loss on Solana: +$12')), s.points.join('\n'));

  const buyer = await api.get(`/api/factcheck/trader/${TRADER}?party=buyer`);
  wellFormed(buyer);
  const b = buyer.body as TraderCheck;
  assert.equal(b.party, 'buyer');
  assert.match(b.points[0]!, /^Holds \$5[\d.,]*K? in tokens on Solana mainnet \(Coingecko\)\.$/);
  assert.ok(b.points.some((p) => /^Holds 3,000 USDC on Solana mainnet, worth/.test(p)), b.points.join('\n'));
  assert.deepEqual({ ...b, party: 'seller', points: [], checkedAt: '', calls: [] }, { ...s, points: [], checkedAt: '', calls: [] });

  const agent = await api.get(`/api/factcheck/trader/${DEVNET_AGENT}?party=buyer`);
  wellFormed(agent);
  const d = agent.body as TraderCheck;
  assert.equal(d.found, false);
  assert.deepEqual(d.points, []);
  assert.ok(d.notes.includes(NO_MAINNET_HISTORY_NOTE), d.notes.join('\n'));
});

test('a payment checked live: under the limit pay, over it block; a pasted 402 says which option was checked', async () => {
  const seen = fakeNetwork();
  const api = await serve();

  const under = await api.post('/api/factcheck/payment', { asset: 'USDC', amountWhole: '0.4', network: 'solana-devnet', maxUsd: 1 });
  wellFormed(under);
  const p = under.body as PaymentCheck;
  assert.equal(p.decision, 'pay');
  assert.equal(p.role, 'payer');
  assert.equal(p.network, 'devnet');
  assert.equal(p.asset.mint, USDC_DEVNET);
  assert.equal(p.amount.atomic, '400000');

  const over = await api.post('/api/factcheck/payment', { asset: 'USDC', amount: '400000', network: 'solana-devnet', maxUsd: 0.25 });
  wellFormed(over);
  assert.equal(over.body.decision, 'block');
  assert.equal((over.body as PaymentCheck).reasons.find((x) => x.level === 'block')?.rule, 'PAY-4');

  const offered = await api.post('/api/factcheck/payment', { asset: 'USDC', amount: '400000', network: 'solana-devnet', role: 'payee' });
  wellFormed(offered);
  assert.equal(offered.body.role, 'payee');
  assert.equal(offered.body.advice, ADVICE.payee[(offered.body as PaymentCheck).decision]);

  const pasted = await api.post('/api/factcheck/payment', {
    x402: { x402Version: 2, accepts: [{ scheme: 'exact', network: SOLANA_DEVNET, asset: USDC_DEVNET, amount: '400000', payTo: ORDER, maxTimeoutSeconds: 60, extra: {} }] },
    maxUsd: 1,
  });
  wellFormed(pasted);
  assert.equal(pasted.body.decision, 'pay');
  assert.equal(pasted.body.options, 1);
  assert.equal(pasted.body.index, 0);
  assert.deepEqual(pasted.body.x402Notes, []);
  // The order's vault is on devnet: Coingecko indexes mainnet only, so it is not looked up.
  assert.equal(pasted.body.recipient?.checked, false);
  assert.ok(seen.every((u) => u.startsWith('https://coingecko.invalid/') && !u.includes('/wallets/')), seen.join('\n'));
});

// ------------------------------------------------------------ bad input, slow and busy

test('bad input is a 400 with the reason, and never reaches the engine', async () => {
  const seen = noNetwork();
  const api = await serve();
  const one = { x402Version: 2, accepts: [{ scheme: 'exact', network: SOLANA_DEVNET, asset: USDC_DEVNET, amount: '400000', payTo: ORDER }] };
  const cases: Array<[Promise<Answer>, RegExp]> = [
    [api.post('/api/factcheck/goods'), /^send a JSON object/],
    [api.post('/api/factcheck/goods', [1, 2]), /^send a JSON object/],
    [api.post('/api/factcheck/goods', {}), /^deliverable is required/],
    [api.post('/api/factcheck/goods', { deliverable: null }), /^deliverable is required/],
    [api.post('/api/factcheck/goods', { deliverable: {}, role: 'arbiter' }), /^role must be "buyer" or "seller"$/],
    [api.post('/api/factcheck/goods', { deliverable: {}, role: 'payer' }), /^role must be "buyer" or "seller"$/],
    [api.post('/api/factcheck/goods', { deliverable: {}, input: 'TRUMP' }), /^input must be a JSON object/],
    [api.post('/api/factcheck/goods', { deliverable: {}, sku: 5 }), /^sku must be/],
    [api.get('/api/factcheck/trader/not-a-wallet'), /^that is not a Solana address$/],
    [api.get(`/api/factcheck/trader/${TRADER}?party=arbiter`), /^party must be "seller" or "buyer"$/],
    [api.get(`/api/factcheck/trader/${TRADER}?party=seller&party=buyer`), /^party must be "seller" or "buyer"$/],
    [api.post('/api/factcheck/payment', { asset: 'USDC', amount: '1', role: 'buyer' }), /^role must be "payer" or "payee"$/],
    [api.post('/api/factcheck/payment', {}), /^asset is required/],
    [api.post('/api/factcheck/payment', { asset: 'NOPE', amount: '1' }), /^asset must be a Solana mint address, or one of USDC, USDT, PYUSD, SOL$/],
    [api.post('/api/factcheck/payment', { asset: 'USDC' }), /^send amount \(atomic units, digits only\) or amountWhole/],
    [api.post('/api/factcheck/payment', { asset: 'USDC', amount: '1', amountWhole: '1' }), /not both$/],
    [api.post('/api/factcheck/payment', { asset: 'USDC', amount: '-1' }), /^amount must be a whole number/],
    [api.post('/api/factcheck/payment', { asset: 'USDC', amount: '0' }), /^the amount must be more than 0$/],
    [api.post('/api/factcheck/payment', { asset: 'USDC', amountWhole: '0.0000001' }), /6 decimals/],
    [api.post('/api/factcheck/payment', { asset: 'USDC', amountWhole: { n: 1 } }), /^amountWhole must be a number$/],
    [api.post('/api/factcheck/payment', { asset: 'USDC', amount: '1', payTo: 'nobody' }), /^payTo must be a Solana address$/],
    [api.post('/api/factcheck/payment', { asset: 'USDC', amount: '1', maxUsd: 'lots' }), /^maxUsd must be a number/],
    [api.post('/api/factcheck/payment', { x402: 'not json' }), /not valid JSON/],
    [api.post('/api/factcheck/payment', { x402: one, index: 1 }), /^index must be 0: this 402 has one Solana payment option$/],
  ];
  for (const [answer, error] of cases) {
    const a = await answer;
    assert.equal(a.status, 400, a.text);
    assert.match(a.body.error, error, a.text);
  }
  assert.deepEqual(seen, []);
});

test('a check that runs too long is stopped and answered 504, and its requests are cancelled', async () => {
  let cancelled = 0;
  globalThis.fetch = ((_input: string | URL | Request, init?: RequestInit) =>
    new Promise<Response>((_, reject) =>
      init?.signal?.addEventListener('abort', () => {
        cancelled += 1;
        reject(new DOMException('aborted', 'AbortError'));
      }),
    )) as typeof fetch;
  const api = await serve({ timeoutMs: 100 });
  const a = await api.get(`/api/factcheck/trader/${STUCK}`);
  assert.equal(a.status, 504);
  assert.deepEqual(a.body, { error: 'the check took longer than 0.1 s and was stopped; try again in a minute' });
  assert.ok(cancelled > 0, 'the engine stopped its requests');
});

test('one check more than the server runs at once is a 503; the slot comes back when the check ends', async () => {
  noNetwork();
  let started!: () => void;
  const isRunning = new Promise<void>((resolve) => (started = resolve));
  let finish!: () => void;
  const gate = new Promise<void>((resolve) => (finish = resolve));
  const slow: FactcheckEngine = {
    ...real,
    checkTrader: async (wallet) => {
      started();
      await gate;
      return { address: wallet, calls: [] } as unknown as TraderCheck;
    },
  };
  const api = await serve({ engine: slow, maxAtOnce: 1 });
  const first = api.get(`/api/factcheck/trader/${TRADER}`);
  await isRunning;
  const second = await api.get(`/api/factcheck/trader/${TRADER}`);
  assert.equal(second.status, 503);
  assert.deepEqual(second.body, { error: 'the fact check is busy; try again in a moment' });
  assert.equal(second.headers.get('retry-after'), '20');
  finish();
  assert.equal((await first).status, 200);
  assert.equal((await api.get(`/api/factcheck/trader/${TRADER}`)).status, 200);
});
