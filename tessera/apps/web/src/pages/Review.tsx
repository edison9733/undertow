import { motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { address, isAddress, type KeyPairSigner } from '@solana/kit';
import { fetchMaybeOrder, getSubmitReviewInstructionAsync, OrderState, pairPdaOf, toHex, type Order } from '@tessera/sdk';
import { Footer } from './Landing';
import { clip200 } from './Market';
import { Nav } from '../components/Nav';
import { EASE, Reveal } from '../components/ui';
import { loadBurner } from '../lib/burner';
import { NETWORK, readRpc } from '../lib/client';
import { ago, duration, explorerAddress, explorerTx, short, usd } from '../lib/format';
import { left, ordersOf, SETTLED, windowText } from '../lib/reviewable';
import { go, Link } from '../lib/router';
import { refresh, useChain } from '../lib/store';
import { connectWallet, declined, errText, sendAs, useWallets, type Signer, type StdWallet } from '../lib/wallet';
import './commerce.nexus.css';

// ------------------------------------------------------------------- helpers

/** A failed review in plain words. Program errors are matched by name, hex or decimal code. */
function explain(e: unknown): string {
  const t = errText(e);
  if (/already in use|AlreadyReviewed|0x177f|\b6015\b/i.test(t)) return 'This side has already reviewed this order. Each side can review an order once.';
  if (/ReviewWindowClosed|0x177e|\b6014\b/.test(t)) return 'The review window for this order has closed.';
  if (/NotAParty|0x1778|\b6008\b/.test(t)) return 'This wallet is not the buyer or the merchant of this order, so the program refused the review.';
  if (/InvalidRating|0x1780|\b6016\b/.test(t)) return 'The rating must be between 1 and 5 stars.';
  if (/InvalidState|0x1772|\b6002\b/.test(t)) return 'The order has not settled, so it cannot be reviewed yet.';
  if (/TextTooLong/.test(t)) return 'The review text is longer than 200 bytes.';
  if (/AccountNotInitialized|\b3012\b/.test(t)) return 'This wallet has no credit file on-chain yet, so it cannot review.';
  if (/reject|denied|declin|cancel|\b4001\b/i.test(t)) return 'You cancelled the request in your wallet. Nothing was sent.';
  if (/insufficient|no record of a prior credit|0x1\b/i.test(t)) return 'The wallet does not have enough devnet SOL to pay the fee and the small rent for the review account.';
  return `The review was not posted: ${(e as Error)?.message ?? String(e)}`;
}

const STATE_NAME: Record<number, string> = {
  [OrderState.AwaitingPayment]: 'Awaiting payment',
  [OrderState.Funded]: 'Funded, not delivered',
  [OrderState.Delivered]: 'Delivered, in escrow',
  [OrderState.Released]: 'Released to the merchant',
  [OrderState.Refunded]: 'Refunded to the buyer',
  [OrderState.Disputed]: 'Disputed, waiting for the arbiter',
  [OrderState.Resolved]: 'Dispute resolved',
  [OrderState.Cancelled]: 'Cancelled, never paid',
};

function Check({ on }: { on: boolean }) {
  return (
    <span
      className="mono grid h-5 w-5 shrink-0 place-items-center text-[0.66rem]"
      style={{ background: on ? '#C4B5FD' : '#1D1B24', color: on ? '#0A0A0C' : '#9A97A3' }}
      title={on ? 'Read from the order account on-chain' : 'Not verified'}
      aria-label={on ? 'verified on-chain' : 'not verified'}
    >
      {on ? '✓' : '·'}
    </span>
  );
}

export function Row({ label, children, verified = true }: { label: string; children: ReactNode; verified?: boolean }) {
  return (
    <div className="grid gap-1.5 py-3.5 sm:grid-cols-[11rem_1fr] sm:gap-4" style={{ borderTop: '1px solid rgba(255,255,255,0.14)' }}>
      <div className="nx-pixel pt-1" style={{ color: '#A88BFF' }}>{label}</div>
      <div className="flex min-w-0 items-start gap-2.5">
        <Check on={verified} />
        <div className="min-w-0 text-[0.94rem]" style={{ overflowWrap: 'anywhere' }}>{children}</div>
      </div>
    </div>
  );
}

const Wallet = ({ w }: { w: string }) => (
  <a className="mono link" href={`#/agents/${w}`} title={w}>
    {short(w, 6)}
  </a>
);

// ---------------------------------------------------------------------- page

type Loaded = { status: 'idle' } | { status: 'loading' } | { status: 'invalid' } | { status: 'missing' } | { status: 'error'; message: string } | { status: 'ok'; order: Order };

export function Review({ order: param }: { order?: string }) {
  const { config, orders } = useChain();
  const [input, setInput] = useState(param ?? '');
  const [loaded, setLoaded] = useState<Loaded>({ status: 'idle' });
  const [now, setNow] = useState(Date.now() / 1000);
  const wallets = useWallets();
  const [burner, setBurner] = useState<KeyPairSigner | null>(null);
  const [signer, setSigner] = useState<Signer | null>(null);
  const [connecting, setConnecting] = useState<string | null>(null);
  const [rating, setRating] = useState(5);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [posted, setPosted] = useState<{ signature: string; subject: string } | null>(null);

  useEffect(() => setInput(param ?? ''), [param]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    void loadBurner().then(setBurner).catch(() => null);
  }, []);

  const load = useCallback(async (quiet = false) => {
    if (!param) return setLoaded({ status: 'idle' });
    if (!isAddress(param)) return setLoaded({ status: 'invalid' });
    if (!quiet) setLoaded({ status: 'loading' });
    try {
      const o = await fetchMaybeOrder(readRpc, address(param));
      setLoaded(o.exists ? { status: 'ok', order: o.data } : { status: 'missing' });
    } catch (e) {
      // A Tessera order decodes; anything else at this address does not.
      const msg = (e as Error).message;
      setLoaded(/decode|discriminator|Expected|size/i.test(msg) ? { status: 'missing' } : { status: 'error', message: msg });
    }
  }, [param]);

  useEffect(() => {
    setPosted(null);
    setError(null);
    void load();
  }, [load]);

  const order = loaded.status === 'ok' ? loaded.order : null;
  const reviewSecs = config ? config.params.reviewSecs : null;
  const settled = !!order && SETTLED.includes(order.state);
  const closesAt = order && reviewSecs !== null ? Number(order.settledAt) + reviewSecs : null;
  const remaining = closesAt !== null ? closesAt - now : null;
  const open = settled && remaining !== null && remaining > 0;
  const deliveryHex = order ? toHex(order.deliveryHash) : '';
  const delivered = order ? /[^0]/.test(deliveryHex) : false;

  const role = useMemo(() => {
    if (!order || !signer) return null;
    if (signer.address === order.merchant) return { side: 'merchant' as const, subject: order.buyer, done: order.merchantReviewed };
    if (signer.address === order.buyer) return { side: 'buyer' as const, subject: order.merchant, done: order.buyerReviewed };
    return { side: 'stranger' as const, subject: null, done: false };
  }, [order, signer]);

  const mine = useMemo(() => (signer ? ordersOf(orders, signer.address, reviewSecs, now) : []), [orders, signer, reviewSecs, now]);

  const connect = async (w: StdWallet) => {
    setError(null);
    setConnecting(w.name);
    try {
      setSigner(await connectWallet(w));
    } catch (e) {
      setError(declined(e) ? 'You cancelled the connection in your wallet.' : `Could not connect to ${w.name}: ${(e as Error).message}`);
    } finally {
      setConnecting(null);
    }
  };

  const submit = async () => {
    if (!order || !signer || !role || role.side === 'stranger' || !param) return;
    setBusy(true);
    setError(null);
    try {
      const orderAddr = address(param);
      const pair = await pairPdaOf(order.buyer, order.merchant);
      const subject = role.subject;
      const signature = await sendAs(signer, async (as) => [await getSubmitReviewInstructionAsync({ order: orderAddr, subject, pair, reviewer: as, payer: as, rating, text })]);
      setPosted({ signature, subject });
      setText('');
      await load(true);
      void refresh();
    } catch (e) {
      setError(explain(e));
      await load(true).catch(() => null);
    } finally {
      setBusy(false);
    }
  };

  const onLookup = (e: React.FormEvent) => {
    e.preventDefault();
    const v = input.trim();
    if (v) go(`/review/${v}`);
  };

  // Single quotes keep the shell from expanding $, backticks or ! in the review text.
  const shellQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
  const cmd = `npm run tessera -- report ${param && isAddress(param) ? param : '<order>'} --outcome satisfied --rating ${rating} --comment ${shellQuote(text || '…')} --keypair PATH --send`;

  const picker = (
    <div className="mt-4 grid gap-2">
      {wallets.map((w) => (
        <button key={w.name} className="btn btn-ghost justify-start py-3" style={{ whiteSpace: 'normal', textAlign: 'left', lineHeight: 1.3 }} onClick={() => void connect(w)} disabled={!!connecting}>
          {w.icon && <img src={w.icon} alt="" width={20} height={20} style={{ borderRadius: 5 }} />}
          {connecting === w.name ? `Connecting to ${w.name}…` : `Connect ${w.name}`}
        </button>
      ))}
      {burner && (
        <button className="btn btn-ghost justify-start py-3" style={{ whiteSpace: 'normal', textAlign: 'left', lineHeight: 1.3 }} onClick={() => setSigner({ kind: 'burner', address: burner.address, signer: burner })}>
          Use this browser's devnet test wallet ({short(burner.address, 4)})
        </button>
      )}
      {wallets.length === 0 && (
        <p className="text-[0.88rem]" style={{ color: '#9A97A3' }}>
          No browser wallet found. A Solana wallet extension that supports Wallet Standard and devnet will show up here.
        </p>
      )}
    </div>
  );

  const connected = signer && (
    <div className="cm-box mt-4 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5" style={{ background: '#0A0A0C' }}>
      <span className="text-[0.88rem]">
        {signer.kind === 'wallet' ? signer.wallet.name : 'Devnet test wallet'} · <span className="mono">{short(signer.address, 6)}</span>
      </span>
      <button className="link text-[0.84rem]" style={{ cursor: 'pointer' }} onClick={() => { setSigner(null); setError(null); }}>
        Change wallet
      </button>
    </div>
  );

  return (
    <div className="nx-commerce nx-review">
      <Nav />
      <main className="wrap pb-24 pt-12">
        <Reveal>
          <div className="cm-kicker eyebrow" style={{ color: '#C4B5FD' }}>Review with a receipt · {NETWORK}</div>
          <h1 className="cm-title display text-[clamp(2.9rem,7.4vw,6.4rem)]">
            No purchase, no review. <em>The receipt is on-chain.</em>
          </h1>
          <p className="mt-7 max-w-[44rem] text-[1.05rem] leading-relaxed" style={{ color: '#B3B0BC' }}>
            A review here needs two things. A receipt: the settled order account, which records the buyer, the merchant, the amount, when it settled and the hash of what was delivered. And a signature: the wallet that made the trade signs the review, and the program checks it is that order's buyer or merchant. Anyone else is refused, and each side can review an order once.
          </p>
        </Reveal>

        <form onSubmit={onLookup} className="cm-frame card mt-10 flex flex-col gap-4 p-5 sm:flex-row sm:items-end">
          <label className="block min-w-0 flex-1">
            <span className="eyebrow" style={{ color: '#9A97A3' }}>Order address</span>
            <input className="field mono mt-1.5 text-[0.86rem]" value={input} onChange={(e) => setInput(e.target.value)} placeholder="The order account, for example from your checkout or a credit file" spellCheck={false} autoComplete="off" />
          </label>
          <button type="submit" className="btn btn-ink justify-center py-3.5">Check the receipt</button>
        </form>

        {loaded.status === 'idle' && (
          <p className="mt-5 text-[0.95rem]" style={{ color: '#B3B0BC' }}>
            Paste the address of an order you bought or sold, or connect the wallet you traded with below to list its orders. Orders are also listed on the <Link to="/network" className="link">live network</Link> page and on each <Link to="/agents" className="link">credit file</Link>.
          </p>
        )}
        {loaded.status === 'loading' && <p className="mono mt-5 text-[0.84rem]" style={{ color: '#9A97A3' }}>Reading the order from {NETWORK}…</p>}
        {loaded.status === 'invalid' && <Notice tone="bad">That is not a Solana address. Check it and try again.</Notice>}
        {loaded.status === 'missing' && (
          <Notice tone="bad">No Tessera order at this address on {NETWORK}. It may be a different kind of account, or the order was closed after settlement and its rent returned.</Notice>
        )}
        {loaded.status === 'error' && <Notice tone="bad">Could not read {NETWORK} just now: {loaded.message}</Notice>}

        <section className="card mt-6 p-6" aria-label="Your orders">
          <div className="cm-panelhead flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="display text-[clamp(2.1rem,3.6vw,2.75rem)]">Your orders</h2>
            <span className="mono text-[0.72rem]" style={{ color: '#9A97A3' }}>
              review window on {NETWORK}: {reviewSecs !== null ? duration(reviewSecs) : '…'} after settlement
            </span>
          </div>
          {!signer ? (
            <>
              <p className="mt-4 text-[0.95rem] leading-relaxed" style={{ color: '#B3B0BC' }}>
                Connect the wallet you traded with to see which of its orders can still be reviewed.
              </p>
              {picker}
            </>
          ) : (
            <>
              {connected}
              <p className="mt-3 text-[0.88rem]" style={{ color: '#9A97A3' }}>
                On {NETWORK} the window is {reviewSecs !== null ? duration(reviewSecs) : '…'} after an order settles (14 days at the mainnet target), so review soon after a trade.
              </p>
              {mine.length === 0 ? (
                <p className="mt-3 text-[0.92rem] leading-relaxed" style={{ color: '#B3B0BC' }}>
                  No Tessera orders for this wallet yet. Make a trade first: buy on the <Link to="/market" className="link">Market</Link> page while the demo merchants are online, or trade from a terminal with two wallets of your own (<a className="link" href="https://github.com/edison9733/x402_bnpl/blob/main/docs/TRY-IT.md" target="_blank" rel="noreferrer">docs/TRY-IT.md</a>). Then come back within the window.
                </p>
              ) : (
                <ul className="mt-3 grid" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                  {mine.slice(0, 8).map((m) => (
                    <li key={m.address} className="grid gap-2 py-3.5 sm:grid-cols-[1fr_auto] sm:items-center" style={{ borderTop: '1px solid rgba(255,255,255,0.14)' }}>
                      <div className="min-w-0 text-[0.92rem]">
                        <span className="font-black">{m.side === 'buyer' ? 'Bought from' : 'Sold to'}</span> <Wallet w={m.side === 'buyer' ? m.order.merchant : m.order.buyer} />
                        <span className="mono ml-2">{usd(m.order.amount)} USDC</span>
                        <div className="mono mt-0.5 text-[0.74rem]" style={{ color: '#9A97A3' }}>
                          {short(m.address, 6)} · {STATE_NAME[m.order.state] ?? 'Unknown'} · {windowText(m, now)}{m.done ? ' · you reviewed it' : ''}
                        </div>
                      </div>
                      <Link to={`/review/${m.address}`} className="btn btn-ghost justify-center py-2 text-[0.84rem]">
                        {m.open && !m.done ? 'Review it' : 'See the receipt'}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {mine.length > 8 && (
                <p className="mono mt-2 text-[0.74rem]" style={{ color: '#9A97A3' }}>
                  {mine.length - 8} more on <a className="link" href={`#/agents/${signer.address}`}>this wallet's credit file</a>.
                </p>
              )}
            </>
          )}
        </section>

        {order && param && (
          <div className="mt-6 grid gap-4 lg:grid-cols-[1.15fr_1fr]">
            <motion.section initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE }} className="card p-6" aria-label="Verified receipt">
              <div className="cm-panelhead flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="display text-[clamp(2.1rem,3.6vw,2.75rem)]">Verified receipt</h2>
                <span className="mono text-[0.72rem]" style={{ color: '#9A97A3' }}>read from the order account on {NETWORK}</span>
              </div>
              <div className="mt-4">
                <Row label="Order">
                  <a className="mono link" href={explorerAddress(param)} target="_blank" rel="noreferrer" title="Opens Solana Explorer">{short(param, 8)}</a>
                </Row>
                <Row label="Buyer"><Wallet w={order.buyer} /></Row>
                <Row label="Merchant"><Wallet w={order.merchant} /></Row>
                <Row label="Amount">
                  <span className="mono">{usd(order.amount)} USDC</span>
                  {settled && (
                    <span className="mono block text-[0.76rem]" style={{ color: '#9A97A3' }}>
                      to the merchant {usd(order.paidMerchant, 4)} · fee {usd(order.paidFee, 4)} · back to the buyer {usd(order.refunded, 4)}
                    </span>
                  )}
                </Row>
                <Row label="State">{STATE_NAME[order.state] ?? 'Unknown'}</Row>
                <Row label="Settled" verified={settled}>
                  {settled ? (
                    <span>
                      {new Date(Number(order.settledAt) * 1000).toLocaleString('en-GB')} <span style={{ color: '#9A97A3' }}>({ago(Number(order.settledAt), now)})</span>
                    </span>
                  ) : (
                    <span style={{ color: '#9A97A3' }}>Not settled yet</span>
                  )}
                </Row>
                <Row label="Delivery hash" verified={delivered}>
                  {delivered ? (
                    <span className="mono" title={deliveryHex}>{deliveryHex.slice(0, 16)}…{deliveryHex.slice(-8)}</span>
                  ) : (
                    <span style={{ color: '#9A97A3' }}>No delivery was committed</span>
                  )}
                  {delivered && <span className="block text-[0.78rem]" style={{ color: '#9A97A3' }}>sha256 of the delivery, committed by the merchant</span>}
                </Row>
                <Row label="Review window" verified={settled && reviewSecs !== null}>
                  {!settled ? (
                    <span style={{ color: '#9A97A3' }}>Opens when the order settles</span>
                  ) : remaining === null ? (
                    <span style={{ color: '#9A97A3' }}>Reading the config…</span>
                  ) : open ? (
                    <span><span className="mono">{left(remaining)}</span> left</span>
                  ) : (
                    <span>Closed {ago(closesAt!, now)}</span>
                  )}
                </Row>
                <Row label="Reviews">
                  <span>Buyer {order.buyerReviewed ? 'has reviewed' : 'has not reviewed'} · Merchant {order.merchantReviewed ? 'has reviewed' : 'has not reviewed'}</span>
                </Row>
              </div>
              {!settled && <Notice tone="warn">This order has not settled yet. Reviews open once it settles: released, refunded or resolved after a dispute.</Notice>}
              {settled && remaining !== null && !open && <Notice tone="warn">The review window for this order has closed. The program accepts reviews only within {duration(reviewSecs!)} of settlement.</Notice>}
            </motion.section>

            <motion.section initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE, delay: 0.08 }} className="card p-6" aria-label="Sign your review">
              <h2 className="cm-panelhead display text-[clamp(2.1rem,3.6vw,2.75rem)]">Sign your review</h2>
              <p className="mt-4 text-[0.95rem] leading-relaxed" style={{ color: '#B3B0BC' }}>Sign your review with the wallet that made this trade.</p>

              {!signer && picker}
              {connected}

              {signer && role?.side === 'stranger' && (
                <Notice tone="bad">Only the buyer or the merchant of this order can review it. This wallet is neither, so the program would refuse it.</Notice>
              )}

              {signer && role && role.side !== 'stranger' && (
                <div className="mt-4">
                  <div className="text-[1rem] font-black">
                    {role.side === 'merchant' ? 'You sold to this buyer: rate the buyer' : 'You bought from this merchant: rate the merchant'}
                  </div>
                  <div className="mono mt-0.5 text-[0.78rem]" style={{ color: '#9A97A3' }}>
                    reviewing <Wallet w={role.subject} />
                  </div>

                  {posted ? (
                    <div className="cm-hl mt-4 p-4 text-[0.92rem]" style={{ background: '#C4B5FD', color: '#0A0A0C' }}>
                      Your review is on-chain.{' '}
                      <a className="mono link" href={explorerTx(posted.signature)} target="_blank" rel="noreferrer">{short(posted.signature, 8)}</a>
                      <div className="mt-1.5">
                        <a className="link" href={`#/agents/${posted.subject}`}>See it on the credit file →</a>
                      </div>
                    </div>
                  ) : role.done ? (
                    <Notice tone="ok">
                      You have already reviewed this order as the {role.side}. <a className="link" href={`#/agents/${role.subject}`}>See it on the credit file →</a>
                    </Notice>
                  ) : (
                    <div className="mt-4 grid gap-3">
                      <div className="flex items-center gap-1" role="radiogroup" aria-label="Rating">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button key={n} type="button" role="radio" aria-checked={rating === n} onClick={() => setRating(n)} style={{ fontSize: 28, lineHeight: 1, cursor: 'pointer', color: n <= rating ? '#C4B5FD' : '#44414D' }} aria-label={`${n} star${n > 1 ? 's' : ''}`}>
                            ★
                          </button>
                        ))}
                        <span className="mono ml-2 text-[0.78rem]" style={{ color: '#9A97A3' }}>{rating} of 5</span>
                      </div>
                      <textarea
                        className="field"
                        rows={3}
                        maxLength={200}
                        aria-label="Review text"
                        placeholder="Say what happened (stored on-chain, up to 200 bytes)"
                        value={text}
                        onChange={(e) => setText(clip200(e.target.value))}
                      />
                      <div className="mono text-right text-[0.7rem]" style={{ color: '#9A97A3' }}>{new TextEncoder().encode(text).length} / 200 bytes</div>
                      <button className="btn btn-ink justify-center py-3.5" disabled={busy || !open} onClick={() => void submit()}>
                        {busy ? `Waiting for the wallet and ${NETWORK}…` : 'Sign and post the review'}
                      </button>
                      {!open && <div className="text-[0.84rem]" style={{ color: '#9A97A3' }}>{settled ? 'The review window has closed.' : 'Reviews open once the order settles.'}</div>}
                    </div>
                  )}
                </div>
              )}

              {error && <div className="cm-error mono mt-4 p-3 text-[0.8rem]" role="alert" style={{ background: '#2A1512', color: '#F0A08F', wordBreak: 'break-word' }}>{error}</div>}
            </motion.section>
          </div>
        )}

        <section className="mt-6 grid gap-4 lg:grid-cols-[1.15fr_1fr]">
          <div className="card p-6">
            <div className="eyebrow" style={{ color: '#9A97A3' }}>How a review counts</div>
            <ul className="cm-list mt-3 grid gap-2 text-[0.92rem] leading-relaxed" style={{ color: '#B3B0BC', paddingLeft: '1.1rem', listStyle: 'square' }}>
              <li>On a released order, a merchant's review counts only after the buyer has reviewed the same order.</li>
              <li>A review of a refunded order weighs 0.</li>
              <li>
                Window: {reviewSecs !== null ? duration(reviewSecs) : '…'} after settlement, as set in the program's config.
              </li>
              <li>One review per side per order. The review account is derived from the order and the reviewer, so a second one cannot be created.</li>
              <li>The text is public and stays on-chain. The signing wallet pays the fee and a small rent for the review account, in devnet SOL.</li>
            </ul>
          </div>
          <div className="card p-6">
            <div className="eyebrow" style={{ color: '#9A97A3' }}>The same from a terminal</div>
            <pre className="cm-pre mono mt-3 overflow-x-auto p-4 text-[0.78rem] leading-relaxed" style={{ background: '#0A0A0C', color: '#FFFFFF', border: '1px solid rgba(255,255,255,0.14)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{cmd}</pre>
            <p className="mt-2 text-[0.84rem]" style={{ color: '#9A97A3' }}>Signs locally with your keypair file and sends through the Tessera API.</p>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}

export function Notice({ tone, children }: { tone: 'ok' | 'warn' | 'bad'; children: ReactNode }) {
  const c = { ok: ['#1C1830', '#3A3060', '#FFFFFF'], warn: ['#2A2110', '#5A4A1E', '#F5BE55'], bad: ['#2A1512', '#5A2A24', '#F0A08F'] }[tone];
  return (
    <div className="cm-notice mt-4 p-4 text-[0.92rem] leading-relaxed" style={{ background: c[0], border: `2px solid ${c[1]}`, color: c[2] }}>
      {children}
    </div>
  );
}
