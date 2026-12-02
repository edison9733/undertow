/**
 * The token fact check, sold end to end on a local validator running the real
 * escrow program: no network, no facilitator, no Coingecko key (the engine
 * replays the recorded responses that ship in fixtures/recorded, and the
 * merchant is told it may sell them: FACTCHECK_SELL_RECORDED=1).
 *
 * What it proves:
 *   - a request that names no real token is refused before any order is opened;
 *   - a paid order is answered with a complete fact check whose sha256 is the
 *     delivery hash committed on-chain, computed here by the engine's own
 *     hasher, not the merchant's;
 *   - a paid order the merchant has no data for is refunded in full, with
 *     nothing delivered and nothing kept on file;
 *   - eight buyers at once, on two tokens, each get their own order delivered,
 *     and buyers of the same token share one check;
 *   - asking twice for one order runs the work once;
 *   - a buyer who disputes a valid fact check loses the dispute to the same
 *     validity test the merchant ran before delivering.
 *
 *   npm run build:program && npm run test:factcheck
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { lamports } from '@solana/kit';
import { getCreateAccountInstruction } from '@solana-program/system';
import { getInitializeMint2Instruction, getMintSize, getMintToInstruction, TOKEN_PROGRAM_ADDRESS } from '@solana-program/token';
import { bytesEqual, getInitializeInstructionAsync, hashJson, programDataAddress, sha256, TESSERA_PROGRAM_ADDRESS, toHex, type Params } from '@tessera/sdk';
import { clientForSigner, generateKeypairBytes, log, REPO_ROOT, sleep, tokenHelpers, type Cluster } from './lib.js';

// Set before the merchant code is loaded: it reads these once, at import.
const dataDir = mkdtempSync(join(tmpdir(), 'tessera-factcheck-data-'));
process.env.TESSERA_DATA_DIR = dataDir;
process.env.FACTCHECK_SELL_RECORDED = '1';
delete process.env.COINGECKO_API_KEY;
delete process.env.UNDERTOW_DATA;
delete process.env.UNDERTOW_FIXTURES;
const { OrderState, openDispute, payDirect, readOrder, resolveDispute, usdcBalance } = await import('../apps/agents/src/chain.js');
const { loadEvidence, MerchantAgent } = await import('../apps/agents/src/merchant.js');
const { factCheckHash, factCheckProblem } = await import('../../src/engine/fact-check.js');

const PORT = 18987;
const LOCAL: Cluster = { rpcUrl: `http://127.0.0.1:${PORT}` };
const USDC = 1_000_000n;
const CLAUDIA = '2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM';
const PARAMS: Params = {
  periodSecs: 2,
  // Long enough for a New buyer to dispute before the hold ends.
  holdSecs: [30, 20, 10, 0],
  tierScore: [100, 300, 500],
  tierPeriods: [1, 2, 3],
  creditFull: USDC,
  pairCap: USDC,
  tenureFull: 4,
  diversityFull: 20,
  reviewPrior: USDC / 100n,
  minOrder: 1_000n,
  deliverSecs: 60,
  unpaidSecs: 60,
  reviewSecs: 60,
  complaintSecs: 90,
  instantBase: USDC / 2n,
  instantFeePct: 100,
  pairHistoryMin: 2,
  pairAgeSecs: 2,
  penaltyDisputeBps: 2500,
  penaltyExpiredBps: 1000,
  penaltyDecayBps: 100,
};

let failures = 0;
let passed = 0;
const check = (label: string, ok: boolean, detail = '') => {
  if (ok) {
    passed += 1;
    log.ok(label);
  } else {
    failures += 1;
    console.log(`   FAIL ${label} ${detail}`);
  }
};
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

const so = resolve(REPO_ROOT, 'target/deploy/tessera.so');
if (!existsSync(so)) throw new Error('target/deploy/tessera.so is missing: run `npm run build:program` first');
const role = async () => clientForSigner((await generateKeypairBytes()).signer, LOCAL);
const deployer = await role();
const ledger = mkdtempSync(join(tmpdir(), 'tessera-factcheck-ledger-'));
const validator = spawn(
  'solana-test-validator',
  ['--reset', '--quiet', '--ledger', ledger, '--rpc-port', String(PORT), '--faucet-port', String(PORT + 1001), '--gossip-port', String(PORT + 2000), '--dynamic-port-range', `${PORT + 2001}-${PORT + 2100}`, '--upgradeable-program', TESSERA_PROGRAM_ADDRESS, so, deployer.identity.address],
  { stdio: 'ignore' },
);

try {
  let healthy = false;
  for (let i = 0; i < 120 && !healthy; i += 1) {
    try {
      const r = await fetch(LOCAL.rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getHealth' }) });
      healthy = ((await r.json()) as { result?: string }).result === 'ok';
    } catch {
      // not up yet
    }
    if (!healthy) await sleep(500);
  }
  if (!healthy) throw new Error('the local validator did not become healthy');

  const [ops, arbiter, treasury, veraKey] = await Promise.all([role(), role(), role(), role()]);
  const buyers = await Promise.all(Array.from({ length: 10 }, role));
  for (const c of [deployer, ops, arbiter, veraKey, ...buyers]) await ops.rpc.requestAirdrop(c.identity.address, lamports(10_000_000_000n)).send();
  for (let i = 0; i < 60; i += 1) {
    if ((await ops.rpc.getBalance(buyers.at(-1)!.identity.address).send()).value > 0n) break;
    await sleep(250);
  }

  const mintSigner = (await generateKeypairBytes()).signer;
  const space = BigInt(getMintSize());
  await ops.sendTransaction([
    getCreateAccountInstruction({ payer: ops.identity, newAccount: mintSigner, lamports: await ops.rpc.getMinimumBalanceForRentExemption(space).send(), space, programAddress: TOKEN_PROGRAM_ADDRESS }),
    getInitializeMint2Instruction({ mint: mintSigner.address, decimals: 6, mintAuthority: ops.identity.address, freezeAuthority: null }),
  ]);
  const mint = mintSigner.address;
  const tok = tokenHelpers(ops, mint);
  for (const b of buyers) {
    await ops.sendTransaction([await tok.ensureAtaIx(b.identity.address)]);
    await ops.sendTransaction([getMintToInstruction({ mint, token: await tok.ata(b.identity.address), mintAuthority: ops.identity, amount: 5n * USDC })]);
  }
  await deployer.sendTransaction([
    await getInitializeInstructionAsync({ authority: deployer.identity, mint, arbiter: arbiter.identity.address, treasury: treasury.identity.address, programData: await programDataAddress(), feeBps: 100, params: PARAMS }),
  ]);
  log.ok('local validator, test mint, escrow config and ten funded buyers ready');

  const vera = new MerchantAgent('vera', 'Vera: test', veraKey, ops);
  const service = vera.service('token-check');
  const quoteFor = (buyer: (typeof buyers)[number], token: unknown, client: string) =>
    vera.quote({ buyer: buyer.identity.address, sku: 'token-check', input: token === undefined ? {} : { token }, resourceUrl: 'http://localhost/test', client });

  // ---------------------------------------------------------------- 1. refused before an order exists
  log.step('A request that names no real token costs nobody anything');
  {
    const solBefore = (await ops.rpc.getBalance(ops.identity.address).send()).value;
    const bad: Array<[string, unknown]> = [
      ['no token', undefined],
      ['an empty token', ''],
      ['a number', 5],
      ['a path', '../../etc/passwd'],
      ['a URL', 'https://evil.example/x'],
      ['spaces', 'TRUMP; DROP'],
      ['65 characters', 'x'.repeat(65)],
      ['an object', { mint: 'TRUMP' }],
    ];
    for (const [name, token] of bad) {
      const err = await quoteFor(buyers[0]!, token, 'bad-input').then(
        () => '',
        (e) => message(e),
      );
      check(`refused: ${name}`, /input\.token|input\.may only|input\./.test(err), `got "${err}"`);
    }
    check('no order was opened for any of them', vera.quotes.size === 0, `${vera.quotes.size} quotes open`);
    check('and the merchant fronted no rent', (await ops.rpc.getBalance(ops.identity.address).send()).value === solBefore);
  }

  // ---------------------------------------------------------------- 2. a paid order is answered, and the hash on-chain is the answer's
  log.step('A paid order gets a complete fact check, committed on-chain');
  const buyer = buyers[0]!;
  const quote = await quoteFor(buyer, 'TRUMP', 'buyer-0');
  const opened = await readOrder(ops, quote.terms.order);
  check('the quote opened an escrow order for the price of a fact check', opened?.state === OrderState.AwaitingPayment && opened.amount === service.price && opened.buyer === buyer.identity.address);
  check('the order commits to the request (sku and token)', opened !== null && bytesEqual(opened.requestHash, await hashJson({ sku: 'token-check', input: { token: 'TRUMP' } })));
  const before = await usdcBalance(ops, buyer.identity.address, mint);
  await payDirect(buyer, quote.terms.order, opened!, quote.terms.vault);
  check('the buyer paid the price into the escrow vault', before - (await usdcBalance(ops, buyer.identity.address, mint)) === service.price);
  const f = await vera.fulfil(quote.terms.order);
  const delivered = await readOrder(ops, quote.terms.order);
  check('the merchant delivered, and the money is held for a New buyer', f.state === 'Delivered' && delivered?.state === OrderState.Delivered, f.state);
  const problem = factCheckProblem(f.deliverable, 'TRUMP');
  check('what was delivered is a valid fact check for TRUMP', problem === undefined, problem);
  const fc = f.deliverable as { verdict: { label: string }; volume: { realBps: number; botBps: number; roundTripBps: number; trades: number }; sources: { mode: string; coingeckoCalls: number; recordedAt: string | null }; checkedAt: string };
  check('it says it is recorded data, and when it was recorded', fc.sources.mode === 'replay' && typeof fc.sources.recordedAt === 'string');
  check('its three volume shares add up to 100%', fc.volume.realBps + fc.volume.botBps + fc.volume.roundTripBps === 10_000 && fc.volume.trades > 0);
  // Hash it the way a buyer would: after a trip over the wire, with the engine's hasher.
  const overTheWire = JSON.parse(JSON.stringify(f.deliverable)) as unknown;
  const engineHash = await factCheckHash(overTheWire);
  check('the delivery hash on-chain is the sha256 of the fact check, by the engine\'s own hasher', delivered !== null && toHex(delivered.deliveryHash) === engineHash && f.deliveryHash === engineHash);
  const tampered = { ...(overTheWire as Record<string, unknown>), verdict: { level: 'clear', label: 'Clear', reasons: [] } };
  check('a fact check altered after delivery no longer matches the chain', (await factCheckHash(tampered)) !== engineHash);
  const kept = loadEvidence().filter((e) => e.order === quote.terms.order);
  check('the delivery is on file for the arbiter, once', kept.length === 1 && kept[0]!.sku === 'token-check' && toHex(await hashJson(kept[0]!.deliverable)) === engineHash);
  log.info(`TRUMP: ${fc.verdict.label}, ${fc.volume.realBps / 100}% real volume, ${fc.sources.coingeckoCalls} Coingecko calls (recorded ${fc.sources.recordedAt})`);

  // ---------------------------------------------------------------- 3. asking twice runs the work once
  log.step('Asking for the same order again');
  {
    const again = await Promise.all([vera.fulfil(quote.terms.order), vera.fulfil(quote.terms.order)]);
    check('returns the same delivery', again.every((x) => x.deliveryHash === f.deliveryHash && x.deliverTx === f.deliverTx));
    check('and writes no second record', loadEvidence().filter((e) => e.order === quote.terms.order).length === 1);
  }

  // ---------------------------------------------------------------- 4. no data: refunded, nothing delivered
  log.step('A paid order the merchant has no data for is refunded in full');
  {
    const b = buyers[1]!;
    const q = await quoteFor(b, 'NOTRECORDEDXYZ', 'buyer-1');
    const o = await readOrder(ops, q.terms.order);
    const start = await usdcBalance(ops, b.identity.address, mint);
    await payDirect(b, q.terms.order, o!, q.terms.vault);
    const err = await vera.fulfil(q.terms.order).then(
      () => '',
      (e) => message(e),
    );
    const after = await readOrder(ops, q.terms.order);
    check('the merchant says why it cannot answer', /recorded data|No Solana pools/i.test(err), `got "${err}"`);
    check('the order is refunded, not delivered', after?.state === OrderState.Refunded, after ? OrderState[after.state] : 'gone');
    check('the buyer has every unit back', (await usdcBalance(ops, b.identity.address, mint)) === start);
    check('no hash was committed and nothing is on file', after !== null && after.deliveryHash.every((x) => x === 0) && loadEvidence().every((e) => e.order !== q.terms.order));
    check('the quote is closed on the merchant\'s side', !vera.quotes.has(q.terms.order));
  }

  // ---------------------------------------------------------------- 5. eight buyers at once, two tokens
  log.step('Eight buyers at once, on two tokens');
  {
    const crowd = buyers.slice(2, 10);
    const tokens = crowd.map((_, i) => (i % 2 === 0 ? 'TRUMP' : CLAUDIA));
    const t0 = Date.now();
    const results = await Promise.all(
      crowd.map(async (b, i) => {
        const q = await quoteFor(b, tokens[i], `crowd-${i}`);
        const o = await readOrder(ops, q.terms.order);
        await payDirect(b, q.terms.order, o!, q.terms.vault);
        const done = await vera.fulfil(q.terms.order);
        return { order: q.terms.order, token: tokens[i]!, done, chain: await readOrder(ops, q.terms.order) };
      }),
    );
    log.info(`eight orders quoted, paid and delivered in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    check('every order was delivered', results.every((r) => r.done.state === 'Delivered' && r.chain?.state === OrderState.Delivered));
    check('every delivery is a valid fact check for the token that buyer asked about', results.every((r) => factCheckProblem(r.done.deliverable, r.token) === undefined));
    const hashes = await Promise.all(results.map((r) => factCheckHash(JSON.parse(JSON.stringify(r.done.deliverable)))));
    check('every on-chain hash is its own delivery\'s', results.every((r, i) => r.chain !== null && toHex(r.chain.deliveryHash) === hashes[i]));
    check('eight different orders', new Set(results.map((r) => r.order)).size === 8);
    const madeAt = (token: string) => new Set(results.filter((r) => r.token === token).map((r) => (r.done.deliverable as { checkedAt: string }).checkedAt));
    check('buyers of the same token shared one check', madeAt('TRUMP').size === 1 && madeAt(CLAUDIA).size === 1);
    check('and the two tokens got different answers', new Set(hashes).size === 2);
    check('each order has its own record for the arbiter', results.every((r) => loadEvidence().filter((e) => e.order === r.order).length === 1));
  }

  // ---------------------------------------------------------------- 6. a dispute over a valid fact check
  log.step('A buyer disputes a valid fact check');
  {
    const o = (await readOrder(ops, quote.terms.order))!;
    await openDispute(buyer, quote.terms.order, o, await sha256('the verdict was not what I hoped for'));
    const disputed = (await readOrder(ops, quote.terms.order))!;
    check('the dispute is open and the money stays in escrow', disputed.state === OrderState.Disputed);
    // The arbiter's test, as apps/agents/src/server.ts runs it: is what is on file the thing committed, for the thing ordered, and valid?
    const { match } = await vera.evidenceFor(quote.terms.order, disputed.deliveryHash);
    const asked = match !== undefined && bytesEqual(await hashJson({ sku: match.sku, input: match.input }), disputed.requestHash);
    const valid = match !== undefined && vera.service(match.sku).valid(match.deliverable, match.input);
    check('the record on file is the delivery that was committed, for the request that was made', match !== undefined && asked);
    check('the arbiter finds it valid', valid);
    check('and would not, had it answered another token', match !== undefined && !vera.service(match.sku).valid(match.deliverable, { token: 'BONK' }));
    const merchantBefore = await usdcBalance(ops, veraKey.identity.address, mint);
    await resolveDispute(arbiter, quote.terms.order, disputed, asked && valid ? 10_000 : 0);
    const resolved = (await readOrder(ops, quote.terms.order))!;
    check('the dispute is resolved for the merchant', resolved.state === OrderState.Resolved && resolved.refunded === 0n);
    check('who is paid the price less the 1% fee', (await usdcBalance(ops, veraKey.identity.address, mint)) - merchantBefore === service.price - service.price / 100n);
  }
} catch (e) {
  failures += 1;
  console.log(`   FAIL stopped on an unexpected error: ${(e as Error).stack ?? e}`);
} finally {
  validator.kill('SIGKILL');
  await sleep(300);
  rmSync(ledger, { recursive: true, force: true });
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'}: token fact check through escrow (${passed} checks passed${failures ? `, ${failures} failed` : ''})`);
process.exit(failures === 0 ? 0 : 1);
