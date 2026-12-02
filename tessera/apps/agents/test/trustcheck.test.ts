/**
 * The buyer's payment check, with no chain and no network: Coingecko is a
 * fake behind fetch, and the engine runs in live mode against it. A devnet
 * USDC quote under the buyer's limit goes on; over it, the purchase stops
 * before anything is signed; without Undertow's engine the check is off.
 *
 *   npm run test:trustcheck
 */
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type { PaymentRequirements } from '@x402/core/types';
import { SOLANA_DEVNET, USDC_DEVNET } from '@tessera/sdk';
import { DEVNET_USDC_MINT, loadConfig, USDC_MINT, type EngineConfig } from '../../../../src/engine/config.js';
import type { PaymentCheck } from '../../../../src/engine/pay-check.js';
import { actOnPaymentCheck, type PaymentVerdict } from '../src/buyer.js';
import { loadPayCheckEngine, makePaymentCheck, paymentCheckFromEnv, paymentCheckWith, type PayCheckEngine } from '../src/trustcheck.js';

const liveConfig: EngineConfig = {
  ...loadConfig({ UNDERTOW_DATA: 'replay' } as NodeJS.ProcessEnv),
  mode: 'live',
  cgKey: 'test-key-not-real',
  cgBase: 'https://coingecko.invalid/api/v3',
  rpcUrl: 'https://rpc.invalid',
};

/** An order's vault, as a Tessera quote names it in payTo (made up). */
const ORDER = '7Np41oeYqPefeNQEHSv1UDhYrehxin3NStELsSKCT4K2';
const quote = (amount: string): PaymentRequirements => ({
  scheme: 'exact',
  network: SOLANA_DEVNET,
  asset: USDC_DEVNET,
  amount,
  payTo: ORDER,
  maxTimeoutSeconds: 60,
  extra: {},
});

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Mainnet USDC on a fake Coingecko; anything else asked for fails the test. Returns every URL asked for. */
function fakeCoingecko(): string[] {
  const seen: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    seen.push(url);
    const u = new URL(url);
    if (u.hostname !== 'coingecko.invalid') throw new Error(`unexpected request ${url}`);
    const p = u.pathname.replace(/^\/api\/v3/, '');
    if (p === '/simple/token_price/solana' && u.searchParams.get('contract_addresses') === USDC_MINT) {
      return json(200, { [USDC_MINT]: { usd: 0.999547, last_updated_at: 1796213105 } });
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
    return json(404, { errors: [{ status: '404', title: 'Not Found' }] });
  }) as typeof fetch;
  return seen;
}

test("Tessera's devnet USDC is the mint the engine values as mainnet USDC", () => {
  assert.equal(USDC_DEVNET, DEVNET_USDC_MINT);
});

test('devnet USDC 0.40 under a 1 USD limit: pay, and the purchase goes on', async () => {
  const seen = fakeCoingecko();
  const lines: string[] = [];
  const hook = makePaymentCheck({ maxUsd: 1, log: (l) => lines.push(l), config: liveConfig });
  assert.ok(hook, 'the engine is in this repository, so the hook is on');
  const r = (await hook(quote('400000'))) as PaymentCheck;
  assert.equal(r.decision, 'pay');
  assert.equal(r.advice, 'Pay.');
  assert.equal(r.role, 'payer');
  assert.equal(r.network, 'devnet');
  assert.ok(r.reasons.every((x) => x.level === 'ok'), JSON.stringify(r.reasons));
  assert.equal(r.reasons.find((x) => x.rule === 'PAY-4')?.text, 'Under your $1.00 limit: this payment is $0.40.');
  assert.match(r.reasons.find((x) => x.rule === 'PAY-12')?.text ?? '', /devnet USDC.*valued as mainnet USDC/);
  assert.equal(r.amount.whole, 0.4);
  // The order's vault is on devnet: Coingecko indexes mainnet only, so it is not looked up.
  assert.equal(r.recipient?.address, ORDER);
  assert.equal(r.recipient?.checked, false);
  assert.ok(seen.length > 0 || r.calls.some((c) => c.source === 'cache'), 'Coingecko was asked');
  assert.ok(seen.every((u) => u.startsWith('https://coingecko.invalid/') && !u.includes('/wallets/') && !u.includes(DEVNET_USDC_MINT)), seen.join('\n'));
  assert.ok(r.calls.every((c) => c.service === 'coingecko'));
  assert.doesNotMatch(JSON.stringify(r), /test-key-not-real/);
  assert.deepEqual(lines, ['payment check: 0.4 USDC ($0.40) against a $1.00 limit: pay']);
  // What the buyer does with it: nothing to say, nothing stopped.
  const said: string[] = [];
  actOnPaymentCheck(r, (l) => said.push(l));
  assert.deepEqual(said, []);
});

test('devnet USDC 0.40 over a 0.10 limit: block, and the buyer stops before signing', async () => {
  fakeCoingecko();
  const lines: string[] = [];
  const hook = makePaymentCheck({ maxUsd: 0.1, log: (l) => lines.push(l), config: liveConfig });
  assert.ok(hook);
  const r = (await hook(quote('400000'))) as PaymentCheck;
  assert.equal(r.decision, 'block');
  assert.equal(r.advice, 'Do not pay.');
  const block = r.reasons.find((x) => x.level === 'block');
  assert.equal(block?.rule, 'PAY-4');
  assert.deepEqual(lines, ['payment check: 0.4 USDC ($0.40) against a $0.10 limit: block']);
  assert.throws(
    () => actOnPaymentCheck(r, () => assert.fail('a block is not logged, it is thrown')),
    (e: Error) => e.message === 'payment check: This payment is worth $0.40, over your $0.10 limit.',
  );
});

test("without Undertow's engine the hook is off, and that is said once", async () => {
  const warned: string[] = [];
  const missing = await loadPayCheckEngine(() => Promise.reject(new Error("Cannot find module '../../../../src/engine/pay-check.js'")), (l) => warned.push(l));
  assert.equal(missing, null);
  assert.equal(warned.length, 1);
  assert.match(warned[0]!, /^payment check is off: Undertow's engine could not be loaded \(Cannot find module/);
  assert.equal(paymentCheckWith(missing, { maxUsd: 1 }), null);
  assert.equal(paymentCheckWith(missing, { maxUsd: 1, log: () => assert.fail('nothing to log') }), null);
  assert.equal(warned.length, 1);
});

test('escrow goes on and says why; an answer the buyer does not know stops it', () => {
  const escrow: PaymentVerdict = {
    decision: 'escrow',
    advice: 'Pay only through escrow, so the money waits until the work is delivered (Tessera does this on Solana).',
    reasons: [
      { level: 'ok', text: 'Fine.' },
      { level: 'warn', text: 'The prices differ by 6.0%.' },
    ],
  };
  const said: string[] = [];
  actOnPaymentCheck(escrow, (l) => said.push(l));
  assert.deepEqual(said, ["payment check: pay only through escrow. The prices differ by 6.0%. This payment waits in Tessera's escrow until the delivery is checked, so it goes on."]);
  actOnPaymentCheck(null, () => assert.fail('no answer, nothing to say'));
  assert.throws(() => actOnPaymentCheck({ decision: 'allow', advice: '', reasons: [] }, () => undefined), /^Error: payment check: an answer this buyer does not know \("allow"\)$/);
  assert.throws(() => actOnPaymentCheck({ decision: 'block', advice: 'Do not pay.', reasons: [] }, () => undefined), /^Error: payment check: Do not pay\.$/);
});

test('a check that cannot run refuses the purchase', async () => {
  const real = (await loadPayCheckEngine())!;
  const broken: PayCheckEngine = { ...real, checkPayment: () => Promise.reject(new Error('The asset must be a Solana mint address.')) };
  const hook = paymentCheckWith(broken, { maxUsd: 1, config: liveConfig });
  assert.ok(hook);
  await assert.rejects(hook(quote('400000')), /^Error: payment check could not run: The asset must be a Solana mint address\.$/);
  assert.throws(() => paymentCheckWith(real, { maxUsd: 0, config: liveConfig }), /limit above 0 USD/);
});

test('BUYER_MAX_USD: unset is off; a value that is not a positive number stops the script', () => {
  assert.equal(paymentCheckFromEnv(undefined, {}), null);
  assert.equal(paymentCheckFromEnv(undefined, { BUYER_MAX_USD: '  ' }), null);
  for (const bad of ['abc', '0', '-1', 'Infinity', '1O']) {
    assert.throws(() => paymentCheckFromEnv(undefined, { BUYER_MAX_USD: bad }), /BUYER_MAX_USD must be a positive number of USD/, bad);
  }
  assert.equal(typeof paymentCheckFromEnv(undefined, { BUYER_MAX_USD: '0.5' }), 'function');
});
