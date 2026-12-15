/**
 * Fact check (new in December 2026): before the money moves and before it is
 * released, check what a deal claims against Coingecko's data and Solana
 * mainnet. Two modes, I'm buying and I'm selling, each with the same three
 * checks in the order a deal happens: the other side, the payment, the goods.
 * Each mode checks the other side and words the answer for the person asking.
 *
 * The checks run on the agents server (src/lib/factcheck.ts), which holds the
 * Coingecko key. The Tessera record beside them is read from devnet in the
 * browser, as on the Agents page. Nothing here signs or moves money.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { isAddress } from '@solana/kit';
import { Footer } from './Landing';
import { PayLaterLine, RoleStats } from './Agents';
import { Nav } from '../components/Nav';
import { Addr, Reveal, Stars, TierBadge } from '../components/ui';
import { NETWORK_LABEL } from '../lib/client';
import {
  checkGoods,
  checkPayment,
  checkTrader,
  COINGECKO_API_URL,
  decimalsOf,
  FactCheckError,
  factCheckPath,
  FACTCHECK_LOCAL,
  FACTCHECK_OFF,
  getExamples,
  knownPayToken,
  toAtomic,
  type FactCheckExamples,
  type FactCheckMode,
  type FactCheckStep,
  type GoodsCheck,
  type GoodsClaim,
  type GoodsClaimStatus,
  type GoodsExample,
  type GoodsExampleId,
  type GoodsVerdict,
  type PayDecision,
  type PayExample,
  type PaymentCheck,
  type PaymentRequest,
  type PayLevel,
  type PayRole,
  type Sourced,
  type TraderCheck,
  type TraderParty,
} from '../lib/factcheck';
import { short } from '../lib/format';
import { go, Link, usePath } from '../lib/router';
import { useChain, useProfiles } from '../lib/store';

// ---------------------------------------------------------------- the two modes and three steps

/** Who is asking: the hash's `as`. The same two words as the goods check's role. */
type Mode = FactCheckMode;
type StepId = FactCheckStep;
type Query = { as: Mode; check: StepId; wallet: string };

const STEPS: StepId[] = ['party', 'payment', 'goods'];
const STAGE: Record<StepId, string> = { party: 'Before the deal', payment: 'The payment', goods: 'The goods' };
const STEP_NAME: Record<Mode, Record<StepId, string>> = {
  buyer: { party: 'Check the seller', payment: "Check what you're asked to pay", goods: 'Check what was delivered' },
  seller: { party: 'Check the buyer', payment: "Check what you're offered", goods: 'Check your delivery before you send it' },
};
const PURPOSE: Record<Mode, string> = {
  buyer: 'Before you pay and before you release the money, check the seller, the payment and what was delivered.',
  seller: 'Before you accept an order, a payment or send your work, check the buyer, the payment and your delivery.',
};
const STEP_INTRO: Record<Mode, Record<StepId, string>> = {
  buyer: {
    party: 'The agent you would buy from: its Tessera record as a seller, next to its history on Solana mainnet.',
    payment: 'Before you pay: is the token the real one, is the amount inside your limit, and who gets the money.',
    goods: 'Before you release the money from escrow: does what the seller delivered hold up against Coingecko and Solana.',
  },
  seller: {
    party: 'The agent that would pay you: its Tessera record as a buyer, its pay-later limit and what it owes, next to what it holds on Solana mainnet.',
    payment: 'Before you accept: is the token real, what it is worth, and what you can get for it on Jupiter.',
    goods: 'Before you send your work: the same check a careful buyer will run on it.',
  },
};

/** Each mode checks the other side: a buyer checks a seller, a seller checks a buyer. */
const partyOf = (m: Mode): TraderParty => (m === 'buyer' ? 'seller' : 'buyer');
const payRoleOf = (m: Mode): PayRole => (m === 'buyer' ? 'payer' : 'payee');

const GOODS_WORD: Record<Mode, Record<GoodsVerdict, string>> = {
  buyer: { holds: 'Release', partly: 'Read first', false: 'Dispute while in escrow', 'nothing-to-check': 'Nothing to check' },
  seller: { holds: 'Deliver', partly: 'Fix first', false: "Don't deliver this", 'nothing-to-check': 'Nothing to check' },
};
const GOODS_VERDICT: Record<GoodsVerdict, string> = { holds: 'they hold up', partly: 'partly true', false: 'false', 'nothing-to-check': 'nothing to check' };
const GOODS_TONE: Record<GoodsVerdict, Tone> = { holds: 'good', partly: 'warn', false: 'bad', 'nothing-to-check': 'none' };
const PAY_WORD: Record<PayRole, Record<PayDecision, string>> = {
  payer: { pay: 'Pay', escrow: 'Pay through escrow', block: "Don't pay" },
  payee: { pay: 'Accept', escrow: 'Accept with a margin', block: 'Refuse' },
};
const PAY_TONE: Record<PayDecision, Tone> = { pay: 'good', escrow: 'warn', block: 'bad' };

/** The goods examples in seller mode, worded for the seller; buyer mode uses the server's labels. */
const SELLER_GOODS_LABEL: Partial<Record<GoodsExampleId, string>> = {
  'as-delivered': 'Your delivery, as you would send it',
  'two-changed': "A delivery with two wrong numbers: what a buyer's check catches",
};
const goodsLabel = (e: GoodsExample, m: Mode) => (m === 'seller' ? (SELLER_GOODS_LABEL[e.id] ?? e.label) : e.label);

// ---------------------------------------------------------------- the hash: #/factcheck?as=buyer&check=party&wallet=...

function readQuery(path: string): Query {
  const p = new URLSearchParams(path.split('?')[1] ?? '');
  const c = p.get('check');
  return {
    as: p.get('as') === 'seller' ? 'seller' : 'buyer',
    check: c === 'payment' || c === 'goods' ? c : 'party',
    wallet: (p.get('wallet') ?? '').trim().slice(0, 64),
  };
}

/**
 * The mode, step and wallet live in the hash, so a link can open any of them
 * and Back returns to the one before. Read and written through the router.
 */
function useQuery(): [Query, (patch: Partial<Query>) => void] {
  const routed = usePath();
  const q = useMemo(() => readQuery(routed), [routed]);
  const set = useCallback(
    (patch: Partial<Query>) => {
      const next = factCheckPath({ ...q, ...patch });
      if (window.location.hash === `#${next}`) return;
      // The router scrolls to the top for a new page. A mode, a step or a wallet is not one, so the reader stays put.
      const y = window.scrollY;
      window.addEventListener('hashchange', () => window.scrollTo({ top: y, behavior: 'instant' }), { once: true });
      go(next);
    },
    [q],
  );
  return [q, set];
}

// ---------------------------------------------------------------- requests

type Async<T> = { status: 'idle' } | { status: 'busy' } | { status: 'done'; value: T } | { status: 'error'; message: string };

/** One check at a time per slot: a new run stops the one before it, and leaving the page stops it too. */
function useCheck<T>() {
  const [state, setState] = useState<Async<T>>({ status: 'idle' });
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => () => ctl.current?.abort(), []);
  const run = useCallback((fn: (signal: AbortSignal) => Promise<T>) => {
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    setState({ status: 'busy' });
    fn(c.signal).then(
      (value) => {
        if (!c.signal.aborted) setState({ status: 'done', value });
      },
      (e: unknown) => {
        if (!c.signal.aborted) setState({ status: 'error', message: e instanceof Error ? e.message : String(e) });
      },
    );
  }, []);
  const reset = useCallback(() => {
    ctl.current?.abort();
    setState({ status: 'idle' });
  }, []);
  return [state, run, reset] as const;
}

type ExamplesState = { status: 'loading' | 'waking' | 'ok' | 'error'; data: FactCheckExamples | null; message?: string; code?: number };
const WAKE_MS = 90_000;

/** The examples: the payment ones at once, the goods ones when the server has made them. A server that sleeps when idle is asked for a while. */
function useExamples(): ExamplesState {
  const [s, setS] = useState<ExamplesState>({ status: 'loading', data: null });
  useEffect(() => {
    const ctl = new AbortController();
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      getExamples(ctl.signal).then(
        (data) => setS({ status: 'ok', data }),
        (e: unknown) => {
          if (ctl.signal.aborted) return;
          const code = e instanceof FactCheckError ? e.status : 0;
          if (code === 0 && !FACTCHECK_OFF && !FACTCHECK_LOCAL && Date.now() - started < WAKE_MS) {
            setS((s) => ({ status: 'waking', data: s.data }));
            timer = setTimeout(load, 4_000);
          } else setS((s) => ({ status: 'error', data: s.data, message: e instanceof Error ? e.message : String(e), code }));
        },
      );
    };
    if (!FACTCHECK_OFF) getExamples(ctl.signal, 'payments').then((data) => setS((s) => (s.data ? s : { ...s, data })), () => undefined);
    load();
    return () => {
      ctl.abort();
      if (timer) clearTimeout(timer);
    };
  }, []);
  return s;
}

// ---------------------------------------------------------------- formatting

const USD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
const USD_COMPACT = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 2 });

function money(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return 'not available';
  const a = Math.abs(n);
  if (a >= 100_000) return USD_COMPACT.format(n);
  if (a > 0 && a < 0.01) return `${n < 0 ? '-' : ''}$${a.toPrecision(2)}`;
  return USD.format(n);
}
const signedMoney = (n: number | null) => (n !== null && n > 0 ? `+${money(n)}` : money(n));

function unitPrice(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return 'not available';
  if (n >= 1) return `$${n.toLocaleString('en-US', { maximumFractionDigits: n >= 1000 ? 2 : 4 })}`;
  if (n >= 1e-6) return `$${n.toPrecision(4)}`;
  return `$${n.toExponential(2)}`;
}
const amountOf = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: n >= 100 ? 2 : 6 });
const pct = (x: number) => `${Math.round(x * 100)}%`;

function day(iso: string | null): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  return Number.isNaN(t) ? '' : new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
function clock(iso: string): string {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? '' : new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

const solscanToken = (mint: string) => `https://solscan.io/token/${mint}`;

// ---------------------------------------------------------------- shared result parts

type Tone = 'good' | 'warn' | 'bad' | 'none';
const TONE: Record<Tone, { bg: string; border: string; ink: string }> = {
  good: { bg: '#12241C', border: '#2A4A3A', ink: '#5EE6AB' },
  warn: { bg: '#2A2210', border: '#5A4A1F', ink: '#F5BE55' },
  bad: { bg: '#2A1512', border: '#5A2A24', ink: '#F0A08F' },
  none: { bg: '#101513', border: '#232C28', ink: '#E8EDE9' },
};

/** The big line: what to do, in the asker's words, then the engine's advice. */
function Verdict({ tone, eyebrow, word, advice, extra }: { tone: Tone; eyebrow: string; word: string; advice: string; extra?: ReactNode }) {
  const t = TONE[tone];
  return (
    <div role="status" className="rounded-2xl p-5" style={{ background: t.bg, border: `1px solid ${t.border}` }}>
      <div className="eyebrow fc-break" style={{ color: '#A3ADA7' }}>{eyebrow}</div>
      <div className="display mt-2 text-[clamp(1.9rem,6vw,2.8rem)] leading-none" style={{ color: t.ink }}>{word}</div>
      <p className="mt-3 text-[1rem] leading-relaxed" style={{ color: '#E8EDE9' }}>
        {advice}
        {extra ? <> {extra}</> : null}
      </p>
    </div>
  );
}

const CLAIM: Record<GoodsClaimStatus, { icon: string; label: string; color: string }> = {
  confirmed: { icon: '✓', label: 'confirmed', color: '#5EE6AB' },
  differs: { icon: '≠', label: 'differs', color: '#F5BE55' },
  false: { icon: '✕', label: 'false', color: '#f06a6a' },
  'not-found': { icon: '?', label: 'not found', color: '#ec835a' },
  'not-checked': { icon: '–', label: 'not checked', color: '#86918B' },
};
const LEVEL: Record<PayLevel, { icon: string; label: string; color: string }> = {
  ok: { icon: '✓', label: 'ok', color: '#5EE6AB' },
  warn: { icon: '!', label: 'warn', color: '#F5BE55' },
  block: { icon: '✕', label: 'block', color: '#f06a6a' },
};

/** A status as a symbol and a word, never colour alone. */
function Chip({ icon, label, color }: { icon: string; label: string; color: string }) {
  return (
    <span className="mono inline-flex items-center gap-1.5 whitespace-nowrap text-[0.74rem]" style={{ color }}>
      <span aria-hidden className="inline-block w-3 text-center">{icon}</span>
      {label}
    </span>
  );
}

function CallIds({ ids, calls }: { ids: string[]; calls: Sourced['calls'] }) {
  if (!ids.length) return null;
  const paths = ids.map((id) => {
    const c = calls.find((x) => x.id === id);
    return c ? `${id}: ${c.service} ${c.path} (${c.status})` : id;
  });
  return (
    <span title={paths.join('\n')}>
      {ids.length === 1 ? 'call' : 'calls'} {ids.join(', ')}
    </span>
  );
}

/** Where the answer's data came from: live or recorded, the Coingecko attribution, and every call behind it. */
function SourceLine({ r }: { r: Sourced }) {
  const live = r.dataMode === 'live';
  return (
    <div className="grid gap-1">
      <p className="mono text-[0.74rem] leading-relaxed" style={{ color: '#86918B' }}>
        <span style={{ color: live ? '#5EE6AB' : '#F5BE55' }} title={live ? 'Read from Coingecko and Solana for this answer.' : 'This server has no Coingecko key, so it replays responses recorded on that date and makes no Solana calls.'}>
          {live ? 'Live data' : `Recorded data${r.recordedAt ? `, ${day(r.recordedAt)}` : ''}`}
        </span>
        {' · '}checked {clock(r.checkedAt)}
        {' · '}
        <a className="link" href={COINGECKO_API_URL} target="_blank" rel="noreferrer">
          On-chain data powered by Coingecko API
        </a>
      </p>
      {r.calls.length > 0 && (
        <details className="fc-details">
          <summary className="mono text-[0.74rem]" style={{ color: '#86918B' }}>
            {r.calls.length} {r.calls.length === 1 ? 'call' : 'calls'} behind this answer
          </summary>
          <ul className="mono mt-1 grid gap-1 text-[0.7rem]" style={{ listStyle: 'none', padding: 0, margin: 0, color: '#A3ADA7' }}>
            {r.calls.map((c) => (
              <li key={c.id} className="fc-break">
                <span style={{ color: '#E8EDE9' }}>{c.id}</span> {c.service} {c.path} · {c.status} · {c.source}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Busy({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="mono mt-6 text-[0.84rem]" style={{ color: '#A3ADA7' }}>
      <span className="fc-pulse" aria-hidden>◌</span> {children}
    </p>
  );
}

function Failed({ message }: { message: string }) {
  return (
    <div role="alert" className="mono mt-6 rounded-xl p-3 text-[0.8rem] fc-break" style={{ background: '#2A1512', color: '#F0A08F' }}>
      {message}
    </div>
  );
}

/** `amounts`: the value is a number that must stay on one line, so a long label wraps instead. */
function Facts({ rows, amounts = false }: { rows: Array<[string, ReactNode] | null | false>; amounts?: boolean }) {
  const shown = rows.filter((r): r is [string, ReactNode] => Array.isArray(r));
  if (!shown.length) return null;
  return (
    <dl className={`mono grid content-start gap-x-4 gap-y-2 text-[0.82rem] ${amounts ? 'grid-cols-[minmax(0,1fr)_auto]' : 'grid-cols-[minmax(0,auto)_minmax(0,1fr)]'}`}>
      {shown.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className={amounts ? 'fc-break' : undefined} style={{ color: '#86918B' }}>{k}</dt>
          <dd className={`${amounts ? 'whitespace-nowrap' : 'fc-break'} m-0 text-right`}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

// ---------------------------------------------------------------- the goods

function tally(claims: GoodsClaim[]): string {
  const order: GoodsClaimStatus[] = ['confirmed', 'differs', 'false', 'not-found', 'not-checked'];
  const parts = order.map((s) => [s, claims.filter((c) => c.status === s).length] as const).filter(([, n]) => n > 0);
  return `${claims.length} ${claims.length === 1 ? 'claim' : 'claims'}${parts.length ? `: ${parts.map(([s, n]) => `${n} ${CLAIM[s].label}`).join(', ')}` : ''}`;
}

function ClaimList({ claims, calls }: { claims: GoodsClaim[]; calls: Sourced['calls'] }) {
  if (!claims.length) return <p className="text-[0.9rem]" style={{ color: '#A3ADA7' }}>Nothing in this delivery could be checked.</p>;
  return (
    <ul className="grid" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
      {claims.map((c) => (
        <li key={c.id} className="grid gap-x-4 gap-y-1 py-3.5 sm:grid-cols-[7.5rem_minmax(0,1fr)]" style={{ borderTop: '1px solid #1A211E' }}>
          <Chip {...CLAIM[c.status]} />
          <div className="min-w-0">
            <div className="fc-break text-[0.95rem] font-medium">
              {c.claim}
              {c.found && c.status !== 'confirmed' && (
                <span className="mono text-[0.78rem] font-normal" style={{ color: '#86918B' }}>
                  {' '}· found: {c.found}
                </span>
              )}
            </div>
            <p className="fc-break mt-0.5 text-[0.88rem] leading-relaxed" style={{ color: '#A3ADA7' }}>{c.text}</p>
            <div className="mono mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[0.7rem]" style={{ color: '#86918B' }}>
              <span>{c.kind}</span>
              {c.link && (
                <a className="link" href={c.link} target="_blank" rel="noreferrer">
                  {c.link.includes('/tx/') ? 'the transaction on Solscan' : 'on Solscan'}
                </a>
              )}
              <CallIds ids={c.callIds} calls={calls} />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function GoodsResult({ r, mode, extra, compact = false }: { r: GoodsCheck; mode: Mode; extra?: ReactNode; compact?: boolean }) {
  return (
    <div className="grid gap-4">
      <Verdict tone={GOODS_TONE[r.verdict]} eyebrow={`The goods · ${GOODS_VERDICT[r.verdict]}`} word={GOODS_WORD[mode][r.verdict]} advice={r.advice} extra={extra} />
      {r.token && (
        <p className="mono fc-break text-[0.78rem]" style={{ color: '#A3ADA7' }}>
          token {r.token.symbol ?? ''}
          {r.token.name ? ` (${r.token.name})` : ''} ·{' '}
          <a className="link" href={solscanToken(r.token.mint)} target="_blank" rel="noreferrer">
            {short(r.token.mint, 6)}
          </a>
        </p>
      )}
      {compact ? (
        <details className="fc-details">
          <summary className="text-[0.9rem]">{tally(r.claims)}</summary>
          <ClaimList claims={r.claims} calls={r.calls} />
        </details>
      ) : (
        <div>
          <div className="eyebrow" style={{ color: '#86918B' }}>{tally(r.claims)}</div>
          <div className="mt-2">
            <ClaimList claims={r.claims} calls={r.calls} />
          </div>
        </div>
      )}
      <SourceLine r={r} />
    </div>
  );
}

/** Where the order's money is, so a false verdict says what the buyer can still do about it. */
export type EscrowState = 'held' | 'hold-over' | 'disputed' | 'settled' | 'unknown';
const IF_FALSE: Record<EscrowState, string | null> = {
  held: 'Use the Dispute button below while the hold lasts.',
  'hold-over': 'The hold on this order has ended, so it can no longer be disputed.',
  disputed: 'You have disputed this order: the money stays in escrow until the arbiter rules.',
  settled: 'This order has settled, so it can no longer be disputed.',
  unknown: null,
};

/**
 * The Market checkout's step after delivery: the buyer's own check of what
 * arrived, before Release or Dispute. It reads and never acts; the buyer decides.
 */
export function DeliveryCheck({ deliverable, sku, input, escrow }: { deliverable: unknown; sku: string; input: unknown; escrow: EscrowState }) {
  const [state, run] = useCheck<GoodsCheck>();
  const busy = state.status === 'busy';
  return (
    <section aria-label="Fact check of this delivery" className="rounded-2xl p-4" style={{ background: '#101513', border: '1px solid #232C28' }}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-[1_1_16rem]">
          <div className="eyebrow" style={{ color: '#86918B' }}>Fact check · Coingecko and Solana</div>
          <p className="mt-1 text-[0.86rem] leading-relaxed" style={{ color: '#A3ADA7' }}>
            Check what this delivery claims before you release the money. The check reads and does not touch the escrow.
          </p>
        </div>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => run((signal) => checkGoods({ deliverable, sku, input, role: 'buyer' }, signal))}>
          {busy ? 'Checking…' : state.status === 'done' ? 'Check again' : 'Fact-check this delivery'}
        </button>
      </div>
      {busy && <Busy>Checking the delivery with Coingecko and Solana…</Busy>}
      {state.status === 'error' && <Failed message={state.message} />}
      {state.status === 'done' && (
        <div className="mt-4">
          <GoodsResult
            r={state.value}
            mode="buyer"
            compact
            extra={state.value.verdict === 'false' ? IF_FALSE[escrow] : null}
          />
        </div>
      )}
    </section>
  );
}

type GoodsPick = { id: GoodsExampleId; sku: string | null; input: unknown; note: string | null };

function GoodsStep({ mode, examples, making, text, setText, pick, setPick, state, run }: {
  mode: Mode;
  examples: GoodsExample[];
  /** The server is still making the examples. */
  making: boolean;
  text: string;
  setText: (t: string) => void;
  pick: GoodsPick | null;
  setPick: (p: GoodsPick | null) => void;
  state: Async<GoodsCheck>;
  run: (fn: (signal: AbortSignal) => Promise<GoodsCheck>) => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const busy = state.status === 'busy';

  const check = (deliverable: unknown, p: GoodsPick | null) => {
    setProblem(null);
    run((signal) => checkGoods({ deliverable, role: mode, ...(p ? { sku: p.sku, input: p.input } : {}) }, signal));
  };
  const submit = () => {
    const t = text.trim();
    if (!t) return setProblem('Paste a delivery, or pick an example.');
    if (t.length > 60_000) return setProblem('This delivery is over 60,000 characters. The server reads at most 64 kB.');
    let deliverable: unknown = t;
    try {
      deliverable = JSON.parse(t);
    } catch {
      // plain text: the check finds nothing in it to test, and says so
    }
    check(deliverable, pick);
  };
  const pickExample = (e: GoodsExample) => {
    const p: GoodsPick = { id: e.id, sku: e.sku, input: e.input, note: e.note };
    setText(typeof e.deliverable === 'string' ? e.deliverable : JSON.stringify(e.deliverable, null, 2));
    setPick(p);
    check(e.deliverable, p);
  };

  return (
    <div>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label className="block">
          <span className="eyebrow" style={{ color: '#86918B' }}>{mode === 'buyer' ? 'What the seller delivered (JSON or text)' : 'Your delivery (JSON or text)'}</span>
          <textarea
            className="field mono mt-1.5 text-[0.78rem] leading-relaxed"
            rows={9}
            spellCheck={false}
            value={text}
            placeholder={'{ "kind": "undertow.token-fact-check", "token": { "mint": "…" }, … }'}
            onChange={(e) => {
              setText(e.target.value);
              // An example's sku and input describe that example, not an edited one.
              if (pick) setPick(null);
            }}
            aria-describedby={problem ? 'fc-goods-problem' : undefined}
          />
        </label>
        {pick?.note && (
          <p className="text-[0.88rem]" style={{ color: '#F5BE55' }}>
            {pick.note}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn btn-ink" disabled={busy}>
            {busy ? 'Checking…' : mode === 'buyer' ? 'Check the delivery' : 'Check my delivery'}
          </button>
          {problem && (
            <span id="fc-goods-problem" role="alert" className="text-[0.86rem]" style={{ color: '#F0A08F' }}>
              {problem}
            </span>
          )}
        </div>
      </form>

      {examples.length > 0 && (
        <div className="mt-5">
          <div className="eyebrow" style={{ color: '#86918B' }}>Or check an example</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {examples.map((e) => (
              <button key={e.id} type="button" className="fc-chip" aria-pressed={pick?.id === e.id} disabled={busy} onClick={() => pickExample(e)}>
                {goodsLabel(e, mode)}
              </button>
            ))}
          </div>
        </div>
      )}

      {making && examples.length === 0 && <Busy>Making a live example to try: a real fact check of a token, from Coingecko and Solana. It can take up to 20 seconds…</Busy>}

      {busy && <Busy>Checking every claim with Coingecko and Solana…</Busy>}
      {state.status === 'error' && <Failed message={state.message} />}
      {state.status === 'done' && (
        <div className="mt-8">
          <GoodsResult
            r={state.value}
            mode={mode}
            extra={mode === 'buyer' && state.value.verdict === 'false' ? 'On Tessera, the Dispute button on the order stays open until the hold ends.' : null}
          />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the other side

/** The half of the Tessera credit file that fits the mode: a seller's record as a seller, a buyer's as a buyer. */
function TesseraRecord({ wallet, mode }: { wallet: string; mode: Mode }) {
  const { byWallet, params } = useProfiles();
  const { status } = useChain();
  const p = byWallet.get(wallet);
  const party = partyOf(mode);
  const heading = `On Tessera · its record as a ${party} · ${NETWORK_LABEL}`;

  if (!p || !params) {
    return (
      <section className="card p-6" aria-label="Tessera record">
        <div className="eyebrow" style={{ color: '#86918B' }}>{heading}</div>
        <p className="mt-3 text-[0.95rem] leading-relaxed" style={{ color: '#E8EDE9' }} role="status">
          {status === 'loading'
            ? `Reading Tessera's credit files from ${NETWORK_LABEL}…`
            : status === 'error' && !params
              ? `Tessera's credit files could not be read from ${NETWORK_LABEL} right now.`
              : 'This wallet has no Tessera credit file. It has never bought or sold on Tessera, so it scores 0 and is New.'}
        </p>
      </section>
    );
  }

  const a = p.agent;
  const side = party === 'seller' ? a.asMerchant : a.asBuyer;
  return (
    <section aria-label="Tessera record">
      <div className="eyebrow" style={{ color: '#86918B' }}>{heading}</div>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div className="card p-6">
          <div className="display text-[2.2rem] leading-none fc-break">{p.name}</div>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <TierBadge tier={p.eval.tier} />
            <span className="mono text-[0.84rem]">score {p.eval.score}</span>
            {party === 'seller' && <Stars value={p.stars} />}
          </div>
          <p className="mt-4 text-[0.9rem] leading-relaxed" style={{ color: '#A3ADA7' }}>
            {side.orders === 0
              ? party === 'seller'
                ? 'It has not sold anything on Tessera yet.'
                : 'It has not bought anything on Tessera yet.'
              : party === 'seller'
                ? `${side.orders} ${side.orders === 1 ? 'order' : 'orders'} sold on Tessera, ${side.disputes} disputed, ${side.disputesLost} lost.`
                : `${side.orders} ${side.orders === 1 ? 'order' : 'orders'} bought on Tessera, ${side.disputes} disputed, ${side.disputesLost} lost.`}
          </p>
          {a.penaltyBps > 0 && (
            <p className="mt-2 text-[0.86rem]" style={{ color: '#f06a6a' }}>
              ! Standing penalty: {(a.penaltyBps / 100).toFixed(0)}% off the score from a lost dispute or missed delivery.
            </p>
          )}
          <div className="mono mt-4 flex flex-wrap gap-x-5 gap-y-1 text-[0.76rem]" style={{ color: '#A3ADA7' }}>
            <span>wallet <Addr a={wallet} n={6} /></span>
            <Link to={`/agents/${wallet}`} className="link inline-flex min-h-11 items-center">its whole credit file</Link>
          </div>
        </div>
        <RoleStats title={party === 'seller' ? 'As a merchant' : 'As a buyer'} s={side} />
      </div>
      {party === 'buyer' && <PayLaterLine wallet={wallet} tier={p.eval.tier} score={p.eval.score} />}
    </section>
  );
}

/** Mainnet facts about the wallet, from the server. Kept per wallet and side, so moving between steps asks once. */
function MainnetFacts({ wallet, party, cache }: { wallet: string; party: TraderParty; cache: Map<string, TraderCheck> }) {
  const key = `${wallet}|${party}`;
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState<{ key: string; s: Async<TraderCheck> }>({ key: '', s: { status: 'idle' } });
  useEffect(() => {
    const hit = cache.get(key);
    if (hit) return void setState({ key, s: { status: 'done', value: hit } });
    const c = new AbortController();
    setState({ key, s: { status: 'busy' } });
    checkTrader(wallet, party, c.signal).then(
      (value) => {
        cache.set(key, value);
        if (!c.signal.aborted) setState({ key, s: { status: 'done', value } });
      },
      (e: unknown) => {
        if (!c.signal.aborted) setState({ key, s: { status: 'error', message: e instanceof Error ? e.message : String(e) } });
      },
    );
    return () => c.abort();
  }, [key, nonce, wallet, party, cache]);
  const s: Async<TraderCheck> = state.key === key ? state.s : { status: 'busy' };
  const again = () => {
    cache.delete(key);
    setNonce((n) => n + 1);
  };

  return (
    <section className="card p-6" aria-label="Solana mainnet facts">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="eyebrow" style={{ color: '#86918B' }}>On Solana mainnet · Coingecko and Solana</div>
        {(s.status === 'done' || s.status === 'error') && (
          <button type="button" className="link inline-flex min-h-11 items-center text-[0.8rem]" onClick={again}>
            Check again
          </button>
        )}
      </div>
      {s.status === 'busy' && <Busy>Reading this wallet from Coingecko and Solana…</Busy>}
      {s.status === 'error' && <Failed message={s.message} />}
      {s.status === 'done' && <TraderResult r={s.value} />}
    </section>
  );
}

function TraderResult({ r }: { r: TraderCheck }) {
  if (!r.found) {
    return (
      <div className="mt-4 grid gap-4">
        <div className="grid gap-2" role="status">
          {r.notes.map((n) => (
            <p key={n} className="text-[0.98rem] leading-relaxed" style={{ color: '#E8EDE9' }}>{n}</p>
          ))}
        </div>
        <p className="mono text-[0.76rem]">
          <a className="link" href={r.link} target="_blank" rel="noreferrer">This wallet on Solscan</a>
        </p>
        <SourceLine r={r} />
      </div>
    );
  }
  return (
    <div className="mt-4 grid gap-6">
      {r.points.length > 0 && (
        <div role="status">
          <div className="text-[1rem] font-medium">{r.party === 'seller' ? 'What matters when you buy from it' : 'What matters when you sell to it'}</div>
          <ul className="mt-2 grid gap-2" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {r.points.map((p) => (
              <li key={p} className="grid grid-cols-[1rem_minmax(0,1fr)] gap-2 text-[0.98rem] leading-relaxed" style={{ color: '#E8EDE9' }}>
                <span aria-hidden style={{ color: '#5EE6AB' }}>›</span>
                <span className="fc-break">{p}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="grid items-start gap-6 md:grid-cols-2">
        <Facts
          rows={[
            ['held on Solana', money(r.holdingsUsd)],
            // signaturesSeen is null when Solana was not read (replay mode, or the RPC failed)
            [
              'on Solana since',
              r.firstSeenAt
                ? day(r.firstSeenAt)
                : r.signaturesSeen === null
                  ? 'not read'
                  : r.moreThanLimit
                    ? 'before its last 1,000 transactions'
                    : r.signaturesSeen === 0
                      ? 'no transactions'
                      : 'not known',
            ],
            ['transactions', r.signaturesSeen === null ? 'not read' : r.moreThanLimit ? 'more than 1,000' : r.signaturesSeen.toLocaleString('en-US')],
            [
              'funded by',
              r.funder ? (
                <a className="link" href={`https://solscan.io/account/${r.funder}`} target="_blank" rel="noreferrer">
                  {short(r.funder, 4)}
                </a>
              ) : r.signaturesSeen === null ? (
                'not read'
              ) : (
                'not known'
              ),
            ],
            ['realized PnL', signedMoney(r.realizedPnlUsd)],
            ['unrealized PnL', signedMoney(r.unrealizedPnlUsd)],
            r.tokensTraded !== null && ['tokens traded', r.tokensTraded.toLocaleString('en-US')],
          ]}
        />
        {r.topHoldings.length > 0 && (
          <div>
            <div className="eyebrow" style={{ color: '#86918B' }}>Largest holdings</div>
            <div className="mt-2">
              <Facts
                amounts
                rows={r.topHoldings.map((h): [string, ReactNode] => [
                  `${h.symbol}${h.amount !== null ? ` ${amountOf(h.amount)}` : ''}`,
                  <a key={h.mint} className="link" href={solscanToken(h.mint)} target="_blank" rel="noreferrer" title={h.mint}>
                    {money(h.valueUsd)}
                  </a>,
                ])}
              />
            </div>
          </div>
        )}
      </div>
      {r.longTail.length > 0 && (
        <div>
          <div className="eyebrow" style={{ color: '#86918B' }}>Who really trades what it holds · Undertow's quick check</div>
          <ul className="mt-2 grid" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {r.longTail.map((h) => (
              <li key={h.mint} className="py-2.5 text-[0.88rem]" style={{ borderTop: '1px solid #1A211E' }}>
                <span className="font-medium">{h.symbol}</span>{' '}
                <span className="mono text-[0.78rem]" style={{ color: '#86918B' }}>{money(h.valueUsd)}</span>
                <span className="fc-break block" style={{ color: '#A3ADA7' }}>
                  {h.error
                    ? h.error
                    : `${h.verdictLabel ?? 'no verdict'}${h.realShare !== null ? ` · ${pct(h.realShare)} of its volume is real` : ''}${h.topFinding ? ` · ${h.topFinding}` : ''}`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {r.recentTx.length > 0 && (
        <div>
          <div className="eyebrow" style={{ color: '#86918B' }}>Its latest transactions</div>
          <ul className="mono mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[0.78rem]" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {r.recentTx.map((t) => (
              <li key={t.signature}>
                <a className="link inline-flex min-h-11 items-center" href={t.url} target="_blank" rel="noreferrer">
                  {short(t.signature, 6)}
                  {t.at ? ` · ${day(t.at)}` : ''}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
      {r.notes.length > 0 && (
        <ul className="grid gap-1 text-[0.82rem]" style={{ listStyle: 'none', padding: 0, margin: 0, color: '#86918B' }}>
          {r.notes.map((n) => (
            <li key={n} className="fc-break">{n}</li>
          ))}
        </ul>
      )}
      <p className="mono text-[0.76rem]">
        <a className="link" href={r.link} target="_blank" rel="noreferrer">This wallet on Solscan</a>
      </p>
      <SourceLine r={r} />
    </div>
  );
}

function PartyStep({ mode, wallet, draft, setDraft, submit, examples, cache }: {
  mode: Mode;
  wallet: string;
  draft: string;
  setDraft: (w: string) => void;
  submit: (w: string) => void;
  examples: FactCheckExamples | null;
  cache: Map<string, TraderCheck>;
}) {
  const { profiles } = useProfiles();
  const party = partyOf(mode);
  const [problem, setProblem] = useState<string | null>(null);
  // Agents on Tessera that have the side being checked, as quick picks.
  const picks = useMemo(() => profiles.filter((p) => (party === 'seller' ? p.role === 'merchant' : p.role === 'buyer') || p.role === 'both').slice(0, 5), [profiles, party]);
  // A mainnet wallet with a long trading record: the one the payment example pays.
  const mainnet = examples?.payments.find((e) => e.id === 'usdc')?.input.payTo ?? null;
  const valid = wallet !== '' && isAddress(wallet);

  const checkWallet = (w: string) => {
    const t = w.trim();
    if (!isAddress(t)) return setProblem('That is not a Solana address.');
    setProblem(null);
    setDraft(t);
    submit(t);
  };

  return (
    <div>
      <form
        className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          checkWallet(draft);
        }}
      >
        <label className="block min-w-0">
          <span className="eyebrow" style={{ color: '#86918B' }}>{party === 'seller' ? "The seller's wallet" : "The buyer's wallet"}</span>
          <input
            className="field mono mt-1.5 text-[0.86rem]"
            value={draft}
            spellCheck={false}
            autoComplete="off"
            placeholder="A Solana address"
            onChange={(e) => setDraft(e.target.value)}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? 'fc-party-problem' : undefined}
          />
        </label>
        <button type="submit" className="btn btn-ink justify-center py-3.5">{STEP_NAME[mode].party}</button>
      </form>
      {problem && (
        <p id="fc-party-problem" role="alert" className="mt-2 text-[0.86rem]" style={{ color: '#F0A08F' }}>
          {problem}
        </p>
      )}
      {(picks.length > 0 || mainnet) && (
        <div className="mt-4">
          <div className="eyebrow" style={{ color: '#86918B' }}>{party === 'seller' ? 'Or pick a seller' : 'Or pick a buyer'}</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {picks.map((p) => (
              <button key={p.wallet} type="button" className="fc-chip" aria-pressed={wallet === p.wallet} onClick={() => checkWallet(p.wallet)}>
                {p.name} <span className="mono text-[0.7rem]" style={{ opacity: 0.7 }}>on Tessera</span>
              </button>
            ))}
            {mainnet && (
              <button type="button" className="fc-chip" aria-pressed={wallet === mainnet} onClick={() => checkWallet(mainnet)}>
                A mainnet wallet with a trading record
              </button>
            )}
          </div>
        </div>
      )}

      {wallet !== '' && !valid && <Failed message="The wallet in this link is not a Solana address." />}
      {valid && (
        <div className="mt-8 grid gap-6">
          <h2 className="display fc-break text-[clamp(1.7rem,4vw,2.4rem)]" title={wallet}>
            {party === 'seller' ? 'The seller' : 'The buyer'} <span className="mono text-[0.5em] font-normal" style={{ color: '#A3ADA7' }}>{short(wallet, 6)}</span>
          </h2>
          <TesseraRecord wallet={wallet} mode={mode} />
          <MainnetFacts wallet={wallet} party={party} cache={cache} />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the payment

type PayForm = { how: 'form' | 'paste'; x402: string; asset: string; amount: string; decimals: string; payTo: string; maxUsd: string };
const PAY_FORM: PayForm = { how: 'form', x402: '', asset: 'USDC', amount: '', decimals: '6', payTo: '', maxUsd: '' };

/** The request the form describes, or what is wrong with it. */
function paymentRequest(f: PayForm, role: PayRole): { req: PaymentRequest } | { problem: string } {
  const payer = role === 'payer';
  let maxUsd: number | null = null;
  if (payer && f.maxUsd.trim()) {
    const n = Number(f.maxUsd.trim());
    if (!Number.isFinite(n) || n < 0) return { problem: 'Your limit must be a number of USD, 0 or more.' };
    maxUsd = n;
  }
  if (f.how === 'paste') {
    const t = f.x402.trim();
    if (!t) return { problem: 'Paste the 402 response body.' };
    let x402: unknown = t;
    try {
      x402 = JSON.parse(t);
    } catch {
      // sent as text: the server says what is wrong with it
    }
    return { req: { x402, role, ...(maxUsd !== null ? { maxUsd } : {}) } };
  }
  const q = f.asset.trim();
  const known = knownPayToken(q);
  const mint = known?.mint ?? q;
  if (!known && !isAddress(mint)) return { problem: 'The token must be a Solana mint address, or USDC, USDT, PYUSD or SOL.' };
  const d = known ? known.decimals : /^\d{1,2}$/.test(f.decimals.trim()) ? Number(f.decimals.trim()) : NaN;
  if (!Number.isInteger(d) || d > 30) return { problem: "Give this token's decimals: a whole number from 0 to 30." };
  const atomic = toAtomic(f.amount, d);
  if (atomic === null || /^0+$/.test(atomic)) return { problem: `The amount must be a number of tokens above 0, with at most ${d} decimals.` };
  const payTo = payer ? f.payTo.trim() : '';
  if (payTo && !isAddress(payTo)) return { problem: 'Pay to must be a Solana address.' };
  return {
    req: { asset: mint, amount: atomic, role, network: known?.network ?? 'solana', ...(payTo ? { payTo } : {}), ...(maxUsd !== null ? { maxUsd } : {}) },
  };
}

function PaymentResult({ r }: { r: PaymentCheck }) {
  const sym = r.asset.symbol ?? short(r.asset.mint);
  const amount = r.amount.whole !== null ? `${amountOf(r.amount.whole)} ${sym}` : `${r.amount.atomic} atomic units of ${sym}`;
  const payer = r.role === 'payer';
  const eyebrow = `${payer ? 'Asked to pay' : 'Offered'} ${amount}${r.amount.paperUsd !== null ? `, worth ${money(r.amount.paperUsd)}` : ''}`;
  // Under the big word, say why: the engine's advice alone ("Do not pay.") would only repeat it.
  const against = r.reasons.filter((x) => x.level === (r.decision === 'block' ? 'block' : 'warn')).map((x) => x.text);
  const why =
    r.decision === 'pay'
      ? `Every rule below passed. ${r.advice}`
      : r.decision === 'escrow'
        ? `${r.advice} ${against[0] ?? ''}`.trim()
        : against.join(' ') || r.advice;
  return (
    <div className="grid gap-5">
      <Verdict tone={PAY_TONE[r.decision]} eyebrow={eyebrow} word={PAY_WORD[r.role][r.decision]} advice={why} />
      {r.options !== undefined && r.options > 1 && (
        <p className="text-[0.86rem]" style={{ color: '#A3ADA7' }}>
          This 402 offers {r.options} Solana payment options. This is option {(r.index ?? 0) + 1}.
        </p>
      )}
      {r.x402Notes && r.x402Notes.length > 0 && (
        <ul className="grid gap-1 text-[0.84rem]" style={{ listStyle: 'none', padding: 0, margin: 0, color: '#A3ADA7' }}>
          {r.x402Notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <div className="grid items-start gap-6 md:grid-cols-2">
        <Facts
          rows={[
            [
              'token',
              <a key="t" className="link" href={solscanToken(r.asset.mint)} target="_blank" rel="noreferrer" title={r.asset.mint}>
                {sym}
                {r.asset.name ? ` (${r.asset.name})` : ''} · {short(r.asset.mint, 4)}
              </a>,
            ],
            ['network', r.network === 'devnet' ? 'Solana devnet' : r.network === 'mainnet' ? 'Solana mainnet' : 'not stated'],
            ['price', unitPrice(r.asset.priceUsd)],
            ['worth', money(r.amount.paperUsd)],
            (r.amount.exitUsd !== null || !payer) && ['sells on Jupiter for', r.amount.exitUsd !== null ? `${money(r.amount.exitUsd)}${r.amount.haircut !== null && r.amount.haircut > 0.01 ? ` (${pct(r.amount.haircut)} less)` : ''}` : 'no quote'],
            payer && r.amount.maxUsd !== null && ['your limit', money(r.amount.maxUsd)],
            r.volume !== null && ['real volume', `${r.volume.verdictLabel}${r.volume.realShare !== null ? ` · ${pct(r.volume.realShare)} real` : ''}`],
          ]}
        />
        {payer && r.recipient && (
          <div>
            <div className="eyebrow" style={{ color: '#86918B' }}>Who gets the money</div>
            <div className="mt-2">
              <Facts
                rows={[
                  [
                    'recipient',
                    <a key="r" className="link" href={`https://solscan.io/account/${r.recipient.address}`} target="_blank" rel="noreferrer" title={r.recipient.address}>
                      {short(r.recipient.address, 4)}
                    </a>,
                  ],
                  r.recipient.firstSeenAt !== null && ['on Solana since', day(r.recipient.firstSeenAt)],
                  r.recipient.signaturesSeen !== null && ['transactions', r.recipient.moreThanLimit ? 'more than 1,000' : r.recipient.signaturesSeen.toLocaleString('en-US')],
                  r.recipient.holdingsUsd !== null && ['holds', money(r.recipient.holdingsUsd)],
                  r.recipient.realizedPnlUsd !== null && ['realized PnL', signedMoney(r.recipient.realizedPnlUsd)],
                ]}
              />
              {r.recipient.note && <p className="fc-break mt-2 text-[0.82rem]" style={{ color: '#86918B' }}>{r.recipient.note}</p>}
            </div>
          </div>
        )}
      </div>
      <div>
        <div className="eyebrow" style={{ color: '#86918B' }}>The rules behind it</div>
        <ul className="mt-2 grid" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {r.reasons.map((x, i) => (
            <li key={`${x.rule}-${i}`} className="grid gap-x-4 gap-y-1 py-3 sm:grid-cols-[7.5rem_minmax(0,1fr)]" style={{ borderTop: '1px solid #1A211E' }}>
              <span className="flex items-center gap-3">
                <span className="mono text-[0.72rem]" style={{ color: '#86918B' }}>{x.rule}</span>
                <Chip {...LEVEL[x.level]} />
              </span>
              <div className="min-w-0">
                <p className="fc-break text-[0.9rem] leading-relaxed" style={{ color: '#E8EDE9' }}>{x.text}</p>
                {x.callIds.length > 0 && (
                  <div className="mono mt-0.5 text-[0.7rem]" style={{ color: '#86918B' }}>
                    <CallIds ids={x.callIds} calls={r.calls} />
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>
      <p className="text-[0.82rem]" style={{ color: '#86918B' }}>{r.note}</p>
      <SourceLine r={r} />
    </div>
  );
}

function PaymentStep({ mode, examples, form, setForm, partyWallet, state, run }: {
  mode: Mode;
  examples: PayExample[];
  form: PayForm;
  setForm: (f: PayForm) => void;
  partyWallet: string;
  state: Async<PaymentCheck>;
  run: (fn: (signal: AbortSignal) => Promise<PaymentCheck>) => void;
}) {
  const role = payRoleOf(mode);
  const payer = role === 'payer';
  const [problem, setProblem] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const busy = state.status === 'busy';
  const known = knownPayToken(form.asset);
  const set = (patch: Partial<PayForm>) => {
    setForm({ ...form, ...patch });
    setPicked(null);
  };
  const mine = examples.filter((e) => e.role === role);

  const submit = () => {
    const out = paymentRequest(form, role);
    if ('problem' in out) return setProblem(out.problem);
    setProblem(null);
    run((signal) => checkPayment(out.req, signal));
  };
  const pickExample = (e: PayExample) => {
    const d = decimalsOf(e.amountWhole, e.input.amount);
    setForm({
      ...form,
      how: 'form',
      asset: e.input.asset,
      amount: e.amountWhole,
      decimals: d === null ? form.decimals : String(d),
      payTo: e.input.payTo ?? '',
      maxUsd: e.input.maxUsd === null || e.input.maxUsd === undefined ? '' : String(e.input.maxUsd),
    });
    setPicked(e.id);
    setProblem(null);
    run((signal) => checkPayment({ ...e.input, role: e.role }, signal));
  };

  return (
    <div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="How to give the payment">
        <button type="button" className="fc-chip" aria-pressed={form.how === 'form'} onClick={() => set({ how: 'form' })}>
          Fill in the payment
        </button>
        <button type="button" className="fc-chip" aria-pressed={form.how === 'paste'} onClick={() => set({ how: 'paste' })}>
          Paste a 402 response
        </button>
      </div>
      <form
        className="mt-4 grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {form.how === 'paste' ? (
          <label className="block">
            <span className="eyebrow" style={{ color: '#86918B' }}>The 402 response body, or one of its payment requirements</span>
            <textarea className="field mono mt-1.5 text-[0.78rem] leading-relaxed" rows={8} spellCheck={false} value={form.x402} placeholder={'{ "x402Version": 1, "accepts": [ { "scheme": "exact", "network": "solana", … } ] }'} onChange={(e) => set({ x402: e.target.value })} />
          </label>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block min-w-0">
              <span className="eyebrow" style={{ color: '#86918B' }}>Token</span>
              <input className="field mono mt-1.5 text-[0.86rem]" value={form.asset} spellCheck={false} autoComplete="off" placeholder="USDC, or a mint address" onChange={(e) => set({ asset: e.target.value })} />
            </label>
            <label className="block min-w-0">
              <span className="eyebrow" style={{ color: '#86918B' }}>Amount, in tokens</span>
              <input className="field mono mt-1.5 text-[0.86rem]" value={form.amount} inputMode="decimal" autoComplete="off" placeholder="0.40" onChange={(e) => set({ amount: e.target.value })} />
            </label>
            {!known && (
              <label className="block min-w-0">
                <span className="eyebrow" style={{ color: '#86918B' }}>Decimals of this token</span>
                <input className="field mono mt-1.5 text-[0.86rem]" value={form.decimals} inputMode="numeric" autoComplete="off" onChange={(e) => set({ decimals: e.target.value })} />
              </label>
            )}
            {payer && (
              <label className="block min-w-0">
                <span className="eyebrow" style={{ color: '#86918B' }}>Pay to (optional)</span>
                <input className="field mono mt-1.5 text-[0.86rem]" value={form.payTo} spellCheck={false} autoComplete="off" placeholder="The seller's wallet" onChange={(e) => set({ payTo: e.target.value })} />
              </label>
            )}
          </div>
        )}
        {payer && (
          <label className="block max-w-[22rem]">
            <span className="eyebrow" style={{ color: '#86918B' }}>Your limit for this payment, in USD (optional)</span>
            <input className="field mono mt-1.5 text-[0.86rem]" value={form.maxUsd} inputMode="decimal" autoComplete="off" placeholder="1.00" onChange={(e) => set({ maxUsd: e.target.value })} />
          </label>
        )}
        {payer && form.how === 'form' && partyWallet && isAddress(partyWallet) && form.payTo.trim() !== partyWallet && (
          <button type="button" className="link inline-flex min-h-11 items-center justify-self-start text-left text-[0.84rem]" style={{ color: '#A3ADA7' }} onClick={() => set({ payTo: partyWallet })}>
            Pay to the seller you checked, {short(partyWallet, 4)}
          </button>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn btn-ink" disabled={busy}>
            {busy ? 'Checking…' : payer ? 'Check this payment' : 'Check this offer'}
          </button>
          {problem && (
            <span role="alert" className="text-[0.86rem]" style={{ color: '#F0A08F' }}>
              {problem}
            </span>
          )}
        </div>
      </form>

      {mine.length > 0 && (
        <div className="mt-5">
          <div className="eyebrow" style={{ color: '#86918B' }}>Or check an example</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {mine.map((e) => (
              <button key={e.id} type="button" className="fc-chip" aria-pressed={picked === e.id} disabled={busy} onClick={() => pickExample(e)}>
                {e.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {busy && <Busy>Checking the token, its price and the other side with Coingecko…</Busy>}
      {state.status === 'error' && <Failed message={state.message} />}
      {state.status === 'done' && (
        <div className="mt-8">
          <PaymentResult r={state.value} />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the page

function ModeSwitch({ mode, onChange }: { mode: Mode; onChange: (m: Mode) => void }) {
  return (
    <fieldset className="fc-seg">
      <legend className="sr-only">Which side of the deal you are on</legend>
      {(['buyer', 'seller'] as const).map((m) => (
        <label key={m}>
          <input type="radio" name="fc-mode" value={m} checked={mode === m} onChange={() => onChange(m)} />
          <span className="fc-dot" aria-hidden />
          {m === 'buyer' ? "I'm buying" : "I'm selling"}
        </label>
      ))}
    </fieldset>
  );
}

function StepTabs({ mode, active, onChange }: { mode: Mode; active: StepId; onChange: (s: StepId) => void }) {
  const refs = useRef<Record<StepId, HTMLButtonElement | null>>({ party: null, payment: null, goods: null });
  const move = (to: StepId) => {
    onChange(to);
    refs.current[to]?.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    const i = STEPS.indexOf(active);
    const to =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? STEPS[(i + 1) % STEPS.length]
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? STEPS[(i + STEPS.length - 1) % STEPS.length]
          : e.key === 'Home'
            ? STEPS[0]
            : e.key === 'End'
              ? STEPS[STEPS.length - 1]
              : undefined;
    if (!to) return;
    e.preventDefault();
    move(to);
  };
  return (
    <div role="tablist" aria-label={mode === 'buyer' ? 'The checks when you buy, in deal order' : 'The checks when you sell, in deal order'} className="fc-tabs" onKeyDown={onKey}>
      {STEPS.map((s, i) => (
        <button
          key={s}
          ref={(el) => {
            refs.current[s] = el;
          }}
          id={`fc-tab-${s}`}
          type="button"
          role="tab"
          aria-selected={active === s}
          aria-controls="fc-panel"
          tabIndex={active === s ? 0 : -1}
          className="fc-tab"
          onClick={() => onChange(s)}
        >
          <span className="fc-stage">
            {i + 1} · {STAGE[s]}
          </span>
          <span className="fc-name">{STEP_NAME[mode][s]}</span>
        </button>
      ))}
    </div>
  );
}

export function FactCheck() {
  const [q, setQuery] = useQuery();
  const mode = q.as;
  const ex = useExamples();
  const examples = ex.data;

  // What was typed stays when the mode changes: the other side's wallet, the pasted delivery, the payment.
  const [draft, setDraft] = useState(q.wallet);
  useEffect(() => setDraft(q.wallet), [q.wallet]);
  const [goodsText, setGoodsText] = useState('');
  const [goodsPick, setGoodsPick] = useState<GoodsPick | null>(null);
  const [payForm, setPayForm] = useState<PayForm>(PAY_FORM);
  const traders = useRef(new Map<string, TraderCheck>()).current;

  // An answer is worded for one side, so a new mode starts without one.
  const [goods, runGoods, resetGoods] = useCheck<GoodsCheck>();
  const [pay, runPay, resetPay] = useCheck<PaymentCheck>();
  const setMode = (m: Mode) => {
    if (m === mode) return;
    resetGoods();
    resetPay();
    setQuery({ as: m });
  };

  const off = FACTCHECK_OFF || (ex.status === 'error' && ex.code === 503);

  return (
    <div>
      <Nav />
      <main className="wrap pb-24 pt-12">
        <Reveal>
          <div className="eyebrow" style={{ color: '#86918B' }}>Undertow's fact check · new in December 2026 · Coingecko API and Solana</div>
          <h1 className="display mt-3 text-[clamp(2.6rem,6vw,5rem)]">
            Check the deal <em>before the money moves.</em>
          </h1>
          <p className="mt-5 max-w-[44rem] text-[1.05rem] leading-relaxed" style={{ color: '#A3ADA7' }}>
            Agents buy goods from agents they have never met. Before the money is released, check what was delivered, who you are dealing with and the payment itself, against Coingecko's data and Solana.
          </p>
          <p className="mt-4 max-w-[44rem] text-[0.92rem] leading-relaxed" style={{ color: '#86918B' }}>
            <strong style={{ color: '#A3ADA7', fontWeight: 600 }}>What is new:</strong> Undertow, the engine behind these checks, and this page, built from 2 December 2026 for Coingecko's Long Tail hackathon. Tessera, the website and escrow around it, was built before that, from 5 October to 1 November 2026.{' '}
            <a className="link" href="https://github.com/edison9733/undertow#what-is-new-and-what-came-before" target="_blank" rel="noreferrer">The exact list</a>
          </p>
        </Reveal>

        <div className="mt-10">
          <ModeSwitch mode={mode} onChange={setMode} />
          <p className="mt-4 max-w-[44rem] text-[1rem] leading-relaxed" style={{ color: '#E8EDE9' }}>{PURPOSE[mode]}</p>
        </div>

        {(off || ex.status === 'waking') && (
          <div className="card mt-6 p-5 text-[0.95rem]" role="status" style={{ color: '#A3ADA7' }}>
            {ex.status === 'waking'
              ? 'Waking the agents server that runs the checks. It sleeps when nobody has used it for a while, so a visit after a quiet spell can take up to a minute.'
              : FACTCHECK_OFF
                ? `This build of the site has no address for the agents server (VITE_AGENTS_URL), so the checks cannot run here. The Tessera records still read from ${NETWORK_LABEL}.`
                : `${ex.message ?? 'The fact check is not installed on this server.'} The Tessera records still read from ${NETWORK_LABEL}.`}
          </div>
        )}

        <div className="mt-6">
          <StepTabs mode={mode} active={q.check} onChange={(s) => setQuery({ check: s })} />
        </div>

        <div role="tabpanel" id="fc-panel" aria-labelledby={`fc-tab-${q.check}`} className="card mt-4 p-5 md:p-8">
          <p className="max-w-[48rem] text-[1rem] leading-relaxed" style={{ color: '#A3ADA7' }}>{STEP_INTRO[mode][q.check]}</p>
          {ex.status === 'error' && !off && (
            <p className="mono mt-2 text-[0.74rem]" style={{ color: '#86918B' }}>
              The examples could not be loaded: {ex.message}
            </p>
          )}
          <div className="mt-6">
            {q.check === 'party' && (
              <PartyStep mode={mode} wallet={q.wallet} draft={draft} setDraft={setDraft} submit={(w) => setQuery({ wallet: w })} examples={examples} cache={traders} />
            )}
            {q.check === 'payment' && (
              <PaymentStep mode={mode} examples={examples?.payments ?? []} form={payForm} setForm={setPayForm} partyWallet={mode === 'buyer' ? q.wallet : ''} state={pay} run={runPay} />
            )}
            {q.check === 'goods' && (
              <GoodsStep mode={mode} examples={examples?.goods ?? []} making={ex.status === 'loading'} text={goodsText} setText={setGoodsText} pick={goodsPick} setPick={setGoodsPick} state={goods} run={runGoods} />
            )}
          </div>
        </div>

        <p className="mono mt-6 text-[0.72rem] leading-relaxed" style={{ color: '#86918B' }}>
          The checks read and never sign or move money. Mainnet facts come from the{' '}
          <a className="link" href={COINGECKO_API_URL} target="_blank" rel="noreferrer">
            Coingecko API
          </a>{' '}
          and Solana mainnet; Tessera records come from {NETWORK_LABEL}, read in your browser. The checks run on Undertow:{' '}
          <a className="link" href="/workbench">its workbench</a> has the token reports, the live scan and the swap guard, and{' '}
          <a className="link" href="https://github.com/edison9733/undertow" target="_blank" rel="noreferrer">the code</a> is on GitHub.
        </p>
      </main>
      <Footer />
    </div>
  );
}
