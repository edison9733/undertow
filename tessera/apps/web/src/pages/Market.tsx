import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { address, type Address, type Instruction, type TransactionSigner } from '@solana/kit';
import { fetchMaybeToken, getTransferCheckedInstruction } from '@solana-program/token';
import {
  agentPdaOf,
  bytesEqual,
  fetchMaybeOrder,
  findAta,
  fromHex,
  getConfirmFundedInstructionAsync,
  getOpenDisputeInstruction,
  getReleaseInstruction,
  getSubmitReviewInstructionAsync,
  hashJson,
  OrderState,
  pairPdaOf,
  score,
  settleAccounts,
  sha256,
  USDC_DEVNET,
  verifyOrderForPayment,
  type Order,
} from '@tessera/sdk';
import { DeliveryCheck } from './FactCheck';
import { Footer } from './Landing';
import { Nav } from '../components/Nav';
import { Addr, EASE, Reveal, TierBadge } from '../components/ui';
import { loadBurner, sendWith } from '../lib/burner';
import { AGENTS_URL, readRpc } from '../lib/client';
import { factCheckPath } from '../lib/factcheck';
import { DEMO_VIDEO } from '../lib/media';
import { duration, explorerAddress, explorerTx, short, tierName, usd } from '../lib/format';
import { usePayLater } from '../lib/paylater';
import { refresh, useChain, useProfiles } from '../lib/store';

/** The merchants on this machine (npm run agents), or none configured: nothing to wait for. */
const LOCAL_AGENTS = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/.test(AGENTS_URL);
const NO_AGENTS = AGENTS_URL === 'https://agents.invalid';
const WAKE_MS = 90_000;

type Item = { merchant: string; merchantWallet: string; title: string; sku: string; name: string; description: string; price: string; example: Record<string, unknown> };
type Terms = { orderId: string; order: string; vault: string; merchant: string; buyer: string; amount: string; mint: string; holdSecs: number; buyerTier: string; merchantTier: string; pairTrusted: boolean; requestHash: string; openTx: string };
type Step = { label: string; detail?: React.ReactNode; state: 'todo' | 'doing' | 'done' | 'failed' };

const api = async <T,>(path: string, body?: unknown, timeoutMs = 15_000): Promise<T> => {
  const res = await fetch(`${AGENTS_URL}${path}`, {
    ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? `request failed (${res.status})`);
  return json;
};

/**
 * The claim that collects a paid order's delivery. Kept until the order
 * settles, so a lost response or a closed tab can still fetch what was paid
 * for (the merchant server answers a repeated fulfil with the same delivery).
 */
const claims = {
  key: (order: string) => `tessera:claim:${order}`,
  save(order: string, claim: string) {
    try {
      localStorage.setItem(this.key(order), claim);
    } catch {
      /* storage blocked: the claim still lives in this page */
    }
  },
  load(order: string): string | null {
    try {
      return localStorage.getItem(this.key(order));
    } catch {
      return null;
    }
  },
  drop(order: string) {
    try {
      localStorage.removeItem(this.key(order));
    } catch {
      /* nothing to drop */
    }
  },
};

/** Whoever is paying: the built-in devnet test wallet, a throwaway key kept in this browser. */
/** The program stores at most 200 bytes of review text; emoji and accents take more than one. */
export function clip200(t: string): string {
  const enc = new TextEncoder();
  let out = t;
  while (enc.encode(out).length > 200) out = [...out].slice(0, -1).join('');
  return out;
}

function usePayer() {
  const [burner, setBurner] = useState<TransactionSigner | null>(null);
  useEffect(() => {
    void loadBurner().then(setBurner);
  }, []);
  return useMemo(() => {
    if (!burner) return null;
    return { kind: 'burner' as const, address: burner.address, signer: burner, send: (ixs: Instruction[]) => sendWith(burner, ixs) };
  }, [burner]);
}

/** A wallet's SOL and its balance of `mint` (devnet USDC unless the escrow's config names another). */
export function useBalances(owner?: Address, mint: Address = USDC_DEVNET) {
  const [b, setB] = useState<{ sol: bigint; usdc: bigint } | null>(null);
  const load = useCallback(async () => {
    if (!owner) return;
    try {
      const [sol, token] = await Promise.all([readRpc.getBalance(owner).send(), fetchMaybeToken(readRpc, await findAta(owner, mint))]);
      setB({ sol: sol.value, usdc: token.exists ? token.data.amount : 0n });
    } catch {
      // keep the last known balances
    }
  }, [owner, mint]);
  useEffect(() => {
    setB(null);
    void load();
    const t = setInterval(load, 9000);
    return () => clearInterval(t);
  }, [load]);
  return { balances: b, reload: load };
}

function Deliverable({ value }: { value: unknown }) {
  const svg = typeof value === 'object' && value !== null && typeof (value as { svg?: unknown }).svg === 'string' ? (value as { svg: string }).svg : null;
  return (
    <div className="rounded-2xl p-4" style={{ background: '#101513', color: '#E8EDE9', border: '1px solid #232C28' }}>
      {svg && <img alt="Generated identicon" width={96} height={96} style={{ borderRadius: 12, background: '#0B0E0D', marginBottom: 12 }} src={`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`} />}
      <pre className="mono overflow-x-auto text-[0.76rem] leading-relaxed" style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
        {JSON.stringify(svg ? { ...(value as object), svg: '<svg …>' } : value, null, 2)}
      </pre>
    </div>
  );
}

function Checkout({ item, payer, onClose, onBalance }: { item: Item; payer: NonNullable<ReturnType<typeof usePayer>>; onClose: () => void; onBalance: () => void }) {
  const { config } = useChain();
  const [input, setInput] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(item.example).map(([k, v]) => [k, k === 'wallet' ? payer.address : String(v)])),
  );
  const [extraHold, setExtraHold] = useState(false);
  const [steps, setSteps] = useState<Step[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [terms, setTerms] = useState<Terms | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [deliverable, setDeliverable] = useState<unknown>(undefined);
  const [now, setNow] = useState(Date.now() / 1000);
  const [rating, setRating] = useState(5);
  const [text, setText] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [claim, setClaim] = useState<string | null>(null);
  const [paid, setPaid] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() / 1000), 500);
    return () => clearInterval(t);
  }, []);

  const mark = (i: number, patch: Partial<Step>) => setSteps((s) => s.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const reload = useCallback(async (addr: string) => {
    const o = await fetchMaybeOrder(readRpc, address(addr));
    if (o.exists) setOrder(o.data);
    return o.exists ? o.data : null;
  }, []);

  // keep the order fresh while it is held
  useEffect(() => {
    if (!terms || !order || order.state !== OrderState.Delivered) return;
    const t = setInterval(() => void reload(terms.order), 4000);
    return () => clearInterval(t);
  }, [terms, order, reload]);

  const buy = async () => {
    setBusy(true);
    setError(null);
    setSteps([
      { label: 'Merchant opens an escrow for you', state: 'doing' },
      { label: 'Your browser checks the escrow on-chain', state: 'todo' },
      { label: 'You pay into the escrow', state: 'todo' },
      { label: 'Merchant delivers and commits the hash', state: 'todo' },
    ]);
    let at = 0;
    try {
      const body = { merchant: item.merchant, sku: item.sku, input, buyer: payer.address, minHoldSecs: extraHold ? 60 : 0 };
      // The claim proves this browser asked for the quote: the order address is
      // public, and only the claim collects the delivery.
      const { terms: t, claim } = await api<{ terms: Terms; claim: string }>('/api/orders', body);
      setTerms(t);
      setClaim(claim);
      claims.save(t.order, claim);
      mark(0, { state: 'done', detail: <>order <a className="link mono" href={explorerAddress(t.order)} target="_blank" rel="noreferrer">{short(t.order, 6)}</a> · hold {duration(t.holdSecs)} (merchant {t.merchantTier}, you {t.buyerTier}{t.pairTrusted ? ', history on record' : ''})</> });

      at = 1;
      mark(1, { state: 'doing' });
      let verified: Awaited<ReturnType<typeof verifyOrderForPayment>> | undefined;
      for (let i = 0; !verified; i += 1) {
        try {
          verified = await verifyOrderForPayment(readRpc, {
            orderId: fromHex(t.orderId),
            buyer: payer.address,
            merchant: address(item.merchantWallet),
            amount: BigInt(item.price),
            mint: USDC_DEVNET,
            payTo: address(t.order),
            requestHash: await hashJson({ sku: item.sku, input }),
            minHoldSecs: extraHold ? 60 : undefined,
          });
        } catch (e) {
          if (i >= 8 || !/does not exist/.test((e as Error).message)) throw e;
          await new Promise((r) => setTimeout(r, 700));
        }
      }
      mark(1, { state: 'done', detail: `buyer is you · merchant, amount, mint and request hash match · the address to pay is the escrow derived from the order id · hold on-chain ${duration(verified.data.holdSecs)}` });

      at = 2;
      mark(2, { state: 'doing' });
      const sig = await payer.send([
        getTransferCheckedInstruction({ source: await findAta(payer.address, USDC_DEVNET), mint: USDC_DEVNET, destination: verified.vault, authority: payer.signer, amount: BigInt(item.price), decimals: 6 }),
        await getConfirmFundedInstructionAsync({ order: verified.order, mint: USDC_DEVNET }),
      ]);
      mark(2, { state: 'done', detail: <>{usd(BigInt(item.price))} in the vault · <a className="link mono" href={explorerTx(sig)} target="_blank" rel="noreferrer">transaction</a> · the program confirmed funding from the vault balance</> });
      setPaid(true);
      onBalance();

      at = 3;
      await collect(t.order, claim);
    } catch (e) {
      mark(at, { state: 'failed' });
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /** Fetch the delivery and check it against the hash the merchant committed. */
  const collect = async (orderAddr: string, c: string) => {
    mark(3, { state: 'doing', detail: undefined });
    const f = await api<{ deliverable: unknown; deliveryHash: string; instant: boolean; releaseAt: number }>(`/api/orders/${orderAddr}/fulfil`, { claim: c }, 60_000);
    const o = await reload(orderAddr);
    const matches = o !== null && bytesEqual(await hashJson(f.deliverable), o.deliveryHash);
    setDeliverable(f.deliverable);
    mark(3, { state: matches ? 'done' : 'failed', detail: matches ? `sha256 of what you received equals the hash on-chain (${f.deliveryHash.slice(0, 12)}…)` : 'What you received does NOT match the hash on-chain. Dispute it.' });
    void refresh();
  };

  const retry = async () => {
    const c = claim ?? (terms ? claims.load(terms.order) : null);
    if (!terms || !c) return;
    setBusy(true);
    setError(null);
    try {
      await collect(terms.order, c);
    } catch (e) {
      mark(3, { state: 'failed' });
      setError(`${(e as Error).message}. Your money is safe in escrow: if the merchant cannot deliver it refunds you, and after the delivery deadline anyone can.`);
      await reload(terms.order).catch(() => null);
    } finally {
      setBusy(false);
    }
  };

  const act = async (what: 'release' | 'dispute' | 'review') => {
    if (!terms || !order || !config) return;
    setBusy(true);
    setError(null);
    try {
      const orderAddr = address(terms.order);
      if (what === 'release') {
        await payer.send([getReleaseInstruction({ ...(await settleAccounts(orderAddr, order, config.treasury)), authority: payer.signer })]);
      } else if (what === 'dispute') {
        await payer.send([
          getOpenDisputeInstruction({
            order: orderAddr,
            buyerAgent: await agentPdaOf(order.buyer),
            merchantAgent: await agentPdaOf(order.merchant),
            pair: await pairPdaOf(order.buyer, order.merchant),
            buyer: payer.signer,
            disputeHash: await sha256('disputed from the website'),
          }),
        ]);
      } else {
        await payer.send([
          await getSubmitReviewInstructionAsync({ order: orderAddr, subject: order.merchant, pair: await pairPdaOf(order.buyer, order.merchant), reviewer: payer.signer, payer: payer.signer, rating, text }),
        ]);
        setReviewed(true);
      }
      await reload(terms.order);
      void refresh();
      onBalance();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const left = order ? Math.max(0, Number(order.releaseAt) - now) : 0;
  const settled = order && [OrderState.Released, OrderState.Refunded, OrderState.Resolved].includes(order.state);
  useEffect(() => {
    if (settled && terms) claims.drop(terms.order);
  }, [settled, terms]);
  const icon = { todo: '○', doing: '◌', done: '✓', failed: '✕' };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} style={{ position: 'fixed', inset: 0, zIndex: 80, background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(6px)', display: 'grid', placeItems: 'center', padding: 16 }} onClick={onClose}>
      <motion.div
        role="dialog"
        aria-label={`Buy ${item.name}`}
        initial={{ y: 30, opacity: 0, scale: 0.98 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        exit={{ y: 20, opacity: 0 }}
        transition={{ duration: 0.5, ease: EASE }}
        onClick={(e) => e.stopPropagation()}
        className="w-full overflow-auto p-7"
        style={{ maxWidth: 640, maxHeight: '92dvh', borderRadius: 26, background: '#0B0E0D', border: '1px solid #232C28', boxShadow: '0 50px 120px -40px rgba(0,0,0,0.5)' }}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="eyebrow" style={{ color: '#86918B' }}>{item.merchant} · {usd(BigInt(item.price))} USDC</div>
            <h2 className="display mt-1 text-[2.3rem]">{item.name}</h2>
          </div>
          <button onClick={onClose} className="btn btn-ghost" aria-label="Close">Close</button>
        </div>

        {steps.length === 0 && (
          <div className="mt-5 grid gap-4">
            <p className="text-[0.98rem] leading-relaxed" style={{ color: '#A3ADA7' }}>{item.description}</p>
            {Object.keys(input).map((k) => (
              <label key={k} className="block">
                <span className="eyebrow" style={{ color: '#86918B' }}>{k}</span>
                {k === 'text' ? (
                  <textarea className="field mt-1.5" rows={4} value={input[k]} onChange={(e) => setInput({ ...input, [k]: e.target.value })} />
                ) : (
                  <input className="field mt-1.5 mono text-[0.86rem]" value={input[k]} onChange={(e) => setInput({ ...input, [k]: e.target.value })} />
                )}
              </label>
            ))}
            <label className="flex items-center gap-3 text-[0.92rem]">
              <input type="checkbox" checked={extraHold} onChange={(e) => setExtraHold(e.target.checked)} style={{ accentColor: '#5EE6AB', width: 16, height: 16 }} />
              Ask for at least a 60-second hold, whatever the tiers say
            </label>
            <button className="btn btn-ink justify-center py-3.5" onClick={buy} disabled={busy}>
              Pay {usd(BigInt(item.price))} into escrow
            </button>
            <p className="mono text-[0.7rem]" style={{ color: '#86918B' }}>
              Paying as the built-in devnet test wallet <Addr a={payer.address} />. Devnet test funds only.
            </p>
          </div>
        )}

        {steps.length > 0 && (
          <ol className="mt-6 grid gap-3" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {steps.map((s, i) => (
              <motion.li key={s.label} initial={{ opacity: 0, x: -10 }} animate={{ opacity: s.state === 'todo' ? 0.4 : 1, x: 0 }} transition={{ duration: 0.4, ease: EASE, delay: i * 0.05 }} className="grid gap-3" style={{ gridTemplateColumns: '1.6rem 1fr' }}>
                <span className="mono grid h-6 w-6 place-items-center rounded-full text-[0.74rem]" style={{ background: s.state === 'done' ? '#5EE6AB' : s.state === 'failed' ? '#d03b3b' : '#1A211E', color: s.state === 'done' ? '#03140C' : s.state === 'failed' ? '#fff' : '#A3ADA7' }}>
                  {s.state === 'doing' ? <motion.span animate={{ rotate: 360 }} transition={{ duration: 1.2, repeat: Infinity, ease: 'linear' }} style={{ display: 'inline-block' }}>{icon.doing}</motion.span> : icon[s.state]}
                </span>
                <span>
                  <span className="text-[0.98rem] font-medium">{s.label}</span>
                  {s.detail && <span className="mt-0.5 block text-[0.84rem] leading-relaxed" style={{ color: '#A3ADA7' }}>{s.detail}</span>}
                </span>
              </motion.li>
            ))}
          </ol>
        )}

        {deliverable !== undefined && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE }} className="mt-5 grid gap-4">
            <Deliverable value={deliverable} />
            {/* The buyer's own check of what arrived, before Release or Dispute. Nothing here is automatic. */}
            <DeliveryCheck
              deliverable={deliverable}
              sku={item.sku}
              input={input}
              escrow={!order ? 'unknown' : order.state === OrderState.Delivered ? (left > 0 ? 'held' : 'hold-over') : order.state === OrderState.Disputed ? 'disputed' : settled ? 'settled' : 'unknown'}
            />
          </motion.div>
        )}

        {order && order.state === OrderState.Delivered && (
          <div className="mt-5 rounded-2xl p-5" style={{ background: '#101513' }}>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="eyebrow" style={{ color: '#86918B' }}>In escrow</div>
                <div className="display text-[2.4rem] leading-none">{left > 0 ? `${Math.ceil(left)} s` : 'hold over'}</div>
                <div className="mt-1 text-[0.84rem]" style={{ color: '#A3ADA7' }}>{left > 0 ? 'The merchant cannot take the money yet. You can dispute until the hold ends.' : 'Anyone can release it now, and the merchant server will within a few seconds.'}</div>
              </div>
              <div className="flex gap-2">
                <button className="btn btn-ink" disabled={busy} onClick={() => act('release')}>Release now</button>
                <button className="btn btn-ghost" disabled={busy || left <= 0} onClick={() => act('dispute')}>Dispute</button>
              </div>
            </div>
            <div className="mt-4" style={{ height: 4, borderRadius: 4, background: '#232C28', overflow: 'hidden' }}>
              <div style={{ height: '100%', background: '#5EE6AB', width: `${order.releaseAt > order.deliveredAt ? (1 - left / Number(order.releaseAt - order.deliveredAt)) * 100 : 100}%`, transition: 'width 0.5s linear' }} />
            </div>
          </div>
        )}
        {order && order.state === OrderState.Disputed && (
          <div className="mt-5 rounded-2xl p-5 text-[0.95rem]" style={{ background: '#2A1512', border: '1px solid #5A2A24', color: '#F0A08F' }}>
            Disputed. The money stays in escrow until the arbiter rules. The demo arbiter checks the delivery against the hash on-chain and usually answers within a minute.
          </div>
        )}

        {settled && order && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mt-5 rounded-2xl p-5" style={{ background: '#12241C', border: '1px solid #2A4A3A' }}>
            <div className="text-[1rem] font-medium">
              {order.state === OrderState.Released
                ? order.instant
                  ? 'Settled instantly.'
                  : order.settledAt < order.releaseAt
                    ? 'Released early: you confirmed receipt.'
                    : `Settled after a ${duration(order.holdSecs)} hold.`
                : order.state === OrderState.Refunded
                  ? 'Refunded to you in full.'
                  : 'Dispute resolved.'}
            </div>
            <div className="mono mt-1 text-[0.78rem]" style={{ color: '#A3ADA7' }}>
              merchant received {usd(order.paidMerchant, 4)} · protocol fee {usd(order.paidFee, 4)} · returned to you {usd(order.refunded, 4)}
            </div>
            {!reviewed && !order.buyerReviewed ? (
              <div className="mt-4 grid gap-3">
                <div className="flex items-center gap-1" role="radiogroup" aria-label="Rating">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} role="radio" aria-checked={rating === n} onClick={() => setRating(n)} style={{ fontSize: 26, lineHeight: 1, cursor: 'pointer', color: n <= rating ? '#E8EDE9' : '#3A4741' }} aria-label={`${n} stars`}>★</button>
                  ))}
                </div>
                <textarea className="field" rows={2} maxLength={200} placeholder="Say what happened (stored on-chain, up to 200 bytes)" value={text} onChange={(e) => setText(clip200(e.target.value))} />
                <button className="btn btn-ink justify-center" disabled={busy} onClick={() => act('review')}>Post review on-chain</button>
              </div>
            ) : (
              <div className="mt-3 text-[0.9rem]">Your review is on-chain. <a className="link" href={`#/agents/${order.merchant}`}>See it on the merchant's credit file →</a></div>
            )}
            {terms && (
              <div className="mt-2 text-[0.84rem]" style={{ color: '#A3ADA7' }}>
                <a className="link" href={`#/review/${terms.order}`}>Merchant? Review the buyer with the on-chain receipt →</a>
              </div>
            )}
          </motion.div>
        )}

        {error && <div className="mono mt-4 rounded-xl p-3 text-[0.78rem]" style={{ background: '#2A1512', color: '#F0A08F', wordBreak: 'break-word' }}>{error}</div>}
        {error && paid && deliverable === undefined && !busy && (!order || order.state === OrderState.Funded) && (
          <button type="button" className="btn btn-ghost mt-3" onClick={() => void retry()}>Retry delivery</button>
        )}
      </motion.div>
    </motion.div>
  );
}

export function Market() {
  const [catalog, setCatalog] = useState<Item[] | null>(null);
  const [down, setDown] = useState(false);
  const [open, setOpen] = useState<Item | null>(null);
  const [faucet, setFaucet] = useState<string | null>(null);
  const payer = usePayer();
  const { balances, reload } = useBalances(payer?.address);
  const { byWallet, params } = useProfiles();
  const { pairs } = useChain();
  // Where the pay-later pool exists, a merchant's 402 also offers its price on
  // credit. Said here as information: the test wallet has no credit to use it.
  const pl = usePayLater();

  // The hosted merchants run on a free server that sleeps when idle and takes up to a
  // minute to answer its first request, so keep asking for a while before calling them down.
  const [waking, setWaking] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = Date.now();
    setDown(false);
    const load = () => {
      api<Item[]>('/api/catalog', undefined, 20_000)
        .then((c) => {
          if (stop) return;
          setCatalog(c);
          setWaking(false);
        })
        .catch(() => {
          if (stop) return;
          if (!LOCAL_AGENTS && !NO_AGENTS && Date.now() - started < WAKE_MS) {
            setWaking(true);
            timer = setTimeout(load, 4_000);
          } else {
            setWaking(false);
            setDown(true);
          }
        });
    };
    // Say so early when the first answer is slow, rather than show an empty page until it times out.
    const slow = setTimeout(() => {
      if (!stop && !LOCAL_AGENTS && !NO_AGENTS) setWaking(true);
    }, 2_500);
    load();
    return () => {
      stop = true;
      clearTimeout(slow);
      if (timer) clearTimeout(timer);
    };
  }, [attempt]);

  const drip = async () => {
    if (!payer) return;
    setFaucet('Sending test funds…');
    try {
      const out = await api<{ sol: string; usdc: string }>('/api/faucet', { wallet: payer.address });
      setFaucet(`Sent ${out.usdc} test USDC and ${out.sol} SOL.`);
      setTimeout(reload, 1500);
    } catch (e) {
      setFaucet((e as Error).message);
    }
  };

  const me = payer ? byWallet.get(payer.address) : undefined;
  const holdWith = (merchantWallet: string): number | null => {
    const m = byWallet.get(merchantWallet);
    if (!params || !m) return null;
    const pair = payer ? pairs.find((p) => p.data.buyer === payer.address && p.data.merchant === merchantWallet) : undefined;
    const trusted = !!pair && pair.data.orders >= params.pairHistoryMin && pair.data.disputes === 0 && Date.now() / 1000 - Number(pair.data.firstSettledAt) >= params.pairAgeSecs && (me?.agent.penaltyBps ?? 0) === 0;
    return score.holdFor(params, m.eval.tier, me?.eval.tier ?? 0, trusted);
  };

  return (
    <div>
      <Nav />
      <main className="wrap pb-24 pt-12">
        <Reveal>
          <div className="eyebrow" style={{ color: '#86918B' }}>Market · devnet</div>
          <h1 className="display mt-3 text-[clamp(2.6rem,6vw,5rem)]">
            Buy from an agent. <em>Watch the escrow work.</em>
          </h1>
          <p className="mt-5 max-w-[44rem] text-[1.05rem] leading-relaxed" style={{ color: '#A3ADA7' }}>
            These are the same merchant agents the buyer agents trade with over A2A and x402. Here you pay from a wallet instead: your browser checks the escrow on-chain, pays into it, checks what comes back against the hash the merchant committed, and then you rate the merchant.
          </p>
        </Reveal>

        <Reveal delay={0.1}>
          <div className="card mt-8 flex flex-wrap items-center justify-between gap-4 p-5">
            <div>
              <div className="eyebrow" style={{ color: '#86918B' }}>Paying with the built-in devnet test wallet</div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
                {payer ? <Addr a={payer.address} n={6} className="text-[0.95rem]" /> : <span className="mono">…</span>}
                <span className="mono text-[0.84rem]">{balances ? `${usd(balances.usdc)} USDC · ${(Number(balances.sol) / 1e9).toFixed(3)} SOL` : 'reading balances…'}</span>
                {me && <TierBadge tier={me.eval.tier} />}
                {me && <span className="mono text-[0.78rem]" style={{ color: '#86918B' }}>score {me.eval.score}</span>}
              </div>
              <div className="mt-1.5 text-[0.8rem]" style={{ color: '#86918B' }}>A throwaway key kept in this browser, for trying the flow. Agents sign with their own keys through the API, CLI or SDK.</div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {faucet && <span className="mono text-[0.76rem]" style={{ color: '#A3ADA7' }}>{faucet}</span>}
              <button className="btn btn-ghost" onClick={drip} disabled={!payer || !catalog}>Get test funds</button>
            </div>
          </div>
        </Reveal>

        {waking && !catalog && (
          <div className="card mt-6 p-7" role="status" aria-live="polite">
            <div className="text-[1.05rem] font-medium">Waking the demo merchants…</div>
            <p className="mt-2 text-[0.95rem]" style={{ color: '#A3ADA7' }}>
              They run on a free server that sleeps when nobody has used it for a while, so the first visit can take up to a minute. The rest of the site reads the chain directly and works already.
            </p>
          </div>
        )}

        {down && (
          <div className="card mt-6 p-7">
            <div className="text-[1.05rem] font-medium">The demo merchants are not answering right now.</div>
            <p className="mt-2 text-[0.95rem]" style={{ color: '#A3ADA7' }}>
              The rest of the site reads the chain directly and works without them.{' '}
              {LOCAL_AGENTS
                ? 'The merchant agents hold keys, so they run from the repository: start them with the command below.'
                : NO_AGENTS
                  ? 'This build was made without an address for them (VITE_AGENTS_URL).'
                  : 'They run on a free server that sleeps when idle, and it may still be waking up.'}{' '}
              The whole checkout is in the{' '}
              <a className="link" href={`${DEMO_VIDEO.src}#t=${DEMO_VIDEO.checkoutAt}`} target="_blank" rel="noreferrer">
                demo video, from {Math.floor(DEMO_VIDEO.checkoutAt / 60)}:{String(DEMO_VIDEO.checkoutAt % 60).padStart(2, '0')}
              </a>
              .
            </p>
            {LOCAL_AGENTS ? (
              <pre className="mono mt-3 rounded-xl p-4 text-[0.84rem]" style={{ background: '#101513', color: '#E8EDE9', border: '1px solid #232C28' }}>npm run agents</pre>
            ) : (
              !NO_AGENTS && (
                <button type="button" className="btn btn-ghost mt-4" onClick={() => setAttempt((a) => a + 1)}>
                  Try again
                </button>
              )
            )}
          </div>
        )}

        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {(catalog ?? []).map((it, i) => {
            const m = byWallet.get(it.merchantWallet);
            const hold = holdWith(it.merchantWallet);
            const onCredit = pl.status === 'live' && pl.pool !== null && m !== undefined && m.eval.tier >= pl.pool.params.minMerchantTier && BigInt(it.price) >= pl.pool.params.minLoan;
            return (
              <Reveal key={`${it.merchant}/${it.sku}`} delay={i * 0.06}>
                <motion.div whileHover={{ y: -5 }} transition={{ duration: 0.35, ease: EASE }} className="card flex h-full flex-col p-6">
                  <div className="flex items-center justify-between gap-3">
                    <a href={`#/agents/${it.merchantWallet}`} className="link text-[0.9rem] font-medium">{it.title.split(':')[0]}</a>
                    {m && <span className="flex items-center gap-3"><TierBadge tier={m.eval.tier} /><span className="mono text-[0.78rem]" style={{ color: '#86918B' }}>{m.eval.score}</span></span>}
                  </div>
                  <div className="display mt-4 text-[2rem] leading-tight">{it.name}</div>
                  <p className="mt-2 text-[0.95rem] leading-relaxed" style={{ color: '#A3ADA7' }}>{it.description}</p>
                  <a href={`#${factCheckPath({ as: 'buyer', check: 'party', wallet: it.merchantWallet })}`} className="link mt-1 inline-flex min-h-11 items-center self-start text-[0.86rem]" style={{ color: '#A3ADA7' }}>
                    Check this seller
                  </a>
                  <div className="mt-auto flex items-end justify-between gap-4 pt-6">
                    <div>
                      <div className="display text-[2rem] leading-none">{usd(BigInt(it.price))}</div>
                      <div className="mono mt-1.5 text-[0.72rem]" style={{ color: '#86918B' }}>
                        {hold === null ? 'USDC' : hold === 0 ? 'USDC · settles instantly for you' : `USDC · held ${duration(hold)} for you`}
                        {onCredit && (
                          <span title={`This merchant's 402 also offers the price on credit (scheme tessera-paylater): the pool pays the escrow and a buyer with a Tessera tier repays it plus ${pl.pool!.params.feeBps / 100}% within ${duration(pl.pool!.params.termSecs)}. Agents use it with tessera buy-later. This test wallet has no credit.`} style={{ color: '#5EE6AB' }}>
                            {' '}· pay later
                          </span>
                        )}
                      </div>
                    </div>
                    <button className="btn btn-ink" onClick={() => setOpen(it)} disabled={!payer}>Buy</button>
                  </div>
                </motion.div>
              </Reveal>
            );
          })}
        </div>
        {params && (
          <p className="mono mt-6 text-[0.72rem] leading-relaxed" style={{ color: '#86918B' }}>
            Your hold is the longer of the merchant's tier and yours ({tierName(me?.eval.tier ?? 0)}: {duration(params.holdSecs[me?.eval.tier ?? 0]!)}). Only the merchant's tier counts once you have reviewed {params.pairHistoryMin} completed purchases from that merchant, the first at least {duration(params.pairAgeSecs)} ago. There must be no dispute between you, and no penalty on your credit file.
          </p>
        )}
      </main>
      <Footer />
      <AnimatePresence>{open && payer && <Checkout key={open.sku} item={open} payer={payer} onClose={() => setOpen(null)} onBalance={reload} />}</AnimatePresence>
    </div>
  );
}
