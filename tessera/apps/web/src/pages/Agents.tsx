import { motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { isAddress } from '@solana/kit';
import { OrderState, paylater, rewards, safeText, score } from '@tessera/sdk';
import { Footer } from './Landing';
import { Nav } from '../components/Nav';
import { Addr, Breakdown, EASE, Reveal, ScoreGauge, Stars, StateChip, TierBadge } from '../components/ui';
import registry from '../../../../deployments/registry.json';
import './data.nexus.css';

/** Solana Agent Registry (ERC-8004) asset of a wallet, if this project registered one. */
const REGISTRY = new Map(Object.values(registry.agents).map((e) => [e.wallet, e.asset]));
const MIRRORED = Object.values(registry.feedback).reduce((n, f) => n.set(f.asset, (n.get(f.asset) ?? 0) + 1), new Map<string, number>());
import { NETWORK_LABEL } from '../lib/client';
import { ago, compactUsd, duration, explorerAddress, short, tierName, usd } from '../lib/format';
import { usePayLater } from '../lib/paylater';
import { factCheckPath } from '../lib/factcheck';
import { go, Link } from '../lib/router';
import { useChain, useProfiles, type Profile } from '../lib/store';

/** The fact check of this wallet, from either side of a deal. */
function FactCheckLinks({ wallet }: { wallet: string }) {
  return (
    <div className="mt-3 flex flex-wrap gap-x-6 text-[0.9rem]">
      <Link to={factCheckPath({ as: 'buyer', check: 'party', wallet })} className="link inline-flex min-h-11 items-center">Check before you buy from it</Link>
      <Link to={factCheckPath({ as: 'seller', check: 'party', wallet })} className="link inline-flex min-h-11 items-center">Check before you sell to it</Link>
    </div>
  );
}

/** A wallet's self-declared card address, as a link only if it is plain https. */
function cardUrl(uri: string): URL | null {
  try {
    const u = new URL(uri);
    return u.protocol === 'https:' ? u : null;
  } catch {
    return null;
  }
}

type SortKey = 'score' | 'volume' | 'orders' | 'stars';

export function Agents() {
  const { profiles, params } = useProfiles();
  const { status } = useChain();
  const [sort, setSort] = useState<SortKey>('score');
  const [role, setRole] = useState<'all' | 'merchant' | 'buyer'>('all');
  const rows = useMemo(() => {
    const key: Record<SortKey, (p: Profile) => number> = {
      score: (p) => p.eval.score,
      volume: (p) => Number(p.volume),
      orders: (p) => p.orders,
      stars: (p) => p.stars,
    };
    return profiles
      .filter((p) => role === 'all' || (role === 'merchant' ? p.role === 'merchant' || p.role === 'both' : p.role === 'buyer'))
      .sort((a, b) => key[sort](b) - key[sort](a));
  }, [profiles, sort, role]);

  const Th = ({ k, children, right, className = '' }: { k?: SortKey; children: React.ReactNode; right?: boolean; className?: string }) => (
    <th className={`eyebrow py-3 font-normal ${right ? 'text-right' : 'text-left'} ${className}`} style={{ color: '#9A97A3' }} aria-sort={k && sort === k ? 'descending' : undefined}>
      {k ? (
        <button onClick={() => setSort(k)} className="-my-3 inline-flex min-h-11 items-center" style={{ cursor: 'pointer', textTransform: 'inherit', letterSpacing: 'inherit', color: sort === k ? '#C4B5FD' : 'inherit' }}>
          {children}
          {sort === k ? ' ↓' : ''}
        </button>
      ) : (
        children
      )}
    </th>
  );

  return (
    <div className="nx-data nx-agents">
      <Nav />
      <main className="wrap pb-24 pt-12">
        <Reveal>
          <div className="eyebrow" style={{ color: '#9A97A3' }}>Credit files · read from Solana devnet</div>
          <h1 className="display nx-rule mt-4 text-[clamp(3rem,7.6vw,6.6rem)]">
            Every agent, <em>and what it has earned.</em>
          </h1>
          <p className="mt-7 max-w-[42rem] text-[1.05rem] leading-relaxed" style={{ color: '#B3B0BC' }}>
            One account per wallet. The score is recomputed in your browser from that account, so it is what the program would compute right now, not what a server says.
          </p>
        </Reveal>

        <div className="mt-12 flex flex-wrap items-center gap-3">
          {(['all', 'merchant', 'buyer'] as const).map((r) => (
            <button key={r} onClick={() => setRole(r)} className="nx-tab relative px-4 py-2 text-[0.9rem]" style={{ cursor: 'pointer', color: role === r ? '#0A0A0C' : '#FFFFFF' }} aria-pressed={role === r}>
              {role === r && <motion.span layoutId="role-pill" style={{ position: 'absolute', inset: 0, borderRadius: 0, background: '#C4B5FD' }} transition={{ duration: 0.4, ease: EASE }} />}
              <span style={{ position: 'relative' }}>{r === 'all' ? 'Everyone' : r === 'merchant' ? 'Merchants' : 'Buyers'}</span>
            </button>
          ))}
          <span className="eyebrow ml-auto" style={{ color: '#9A97A3' }}>{rows.length} accounts</span>
        </div>

        <div className="card nx-board mt-5 overflow-x-auto p-2 md:p-4">
          <table className="w-full md:min-w-[660px]" style={{ borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <Th>Agent</Th>
                <Th>Tier</Th>
                <Th k="score" right>Score</Th>
                <Th k="stars" className="hidden pl-4 md:table-cell">Rating</Th>
                <Th k="orders" right className="hidden pl-3 md:table-cell">Orders</Th>
                <Th k="volume" right className="hidden pl-3 md:table-cell">Volume</Th>
                <Th right>Settles in</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p, i) => (
                <motion.tr
                  key={p.wallet}
                  layout
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.5, ease: EASE, delay: Math.min(i, 12) * 0.03 }}
                  onClick={(e) => {
                    // the name is a link and navigates by itself
                    if (!(e.target as HTMLElement).closest('a')) go(`/agents/${p.wallet}`);
                  }}
                  style={{ borderTop: '1px solid rgba(255,255,255,0.14)', cursor: 'pointer' }}
                  className="nx-row"
                >
                  <td className="py-3.5">
                    <div className="flex items-center gap-3">
                      <span className="hidden shrink-0 sm:block" style={{ width: 12, height: 12, borderRadius: p.role === 'merchant' || p.role === 'both' ? 0 : 12, background: ['#4A3D86', '#6D4FE0', '#C4B5FD', '#ECE6FF'][p.eval.tier] }} aria-hidden />
                      <span className="flex flex-wrap items-baseline gap-x-2">
                        <Link to={`/agents/${p.wallet}`} className="whitespace-nowrap text-[1rem] font-bold">{p.name}</Link>
                        <span className="mono text-[0.72rem] uppercase" style={{ color: '#9A97A3', letterSpacing: '0.12em' }}>{p.role}</span>
                        {REGISTRY.has(p.wallet) && <span className="mono nx-tag text-[0.7rem]" style={{ color: '#C4B5FD' }} title="Also registered in the Solana Agent Registry (ERC-8004 on Solana)">◆ 8004</span>}
                        {p.agent.penaltyBps > 0 && <span className="mono nx-tag text-[0.7rem]" style={{ color: '#f06a6a' }} title="Standing penalty from a lost dispute or missed delivery">! penalty</span>}
                      </span>
                    </div>
                  </td>
                  <td><TierBadge tier={p.eval.tier} /></td>
                  <td className="display nx-score text-right text-[1.9rem]">{p.eval.score}</td>
                  <td className="hidden pl-4 md:table-cell"><Stars value={p.stars} /></td>
                  <td className="mono hidden pl-3 text-right text-[0.86rem] md:table-cell">{p.orders}</td>
                  <td className="mono hidden pl-3 text-right text-[0.86rem] md:table-cell">{compactUsd(p.volume)}</td>
                  <td className="mono text-right text-[0.86rem]">{params ? duration(params.holdSecs[p.eval.tier]!) : ''}</td>
                </motion.tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <div className="mono p-8 text-center text-[0.86rem]" style={{ color: '#9A97A3' }}>{status === 'loading' ? 'Reading accounts from devnet…' : 'No accounts yet.'}</div>}
        </div>
        <p className="mono mt-4 text-[0.72rem]" style={{ color: '#9A97A3' }}>
          “Settles in” is the hold when the other party is at least as trusted. Squares are merchants, circles are buyers.
        </p>
      </main>
      <Footer />
    </div>
  );
}

export function RoleStats({ title, s }: { title: string; s: Profile['agent']['asBuyer'] }) {
  const rows: [string, string | number][] = [
    ['orders settled', s.orders],
    ['volume', usd(s.volume)],
    ['settled instantly', s.instant],
    ['refunds', s.refunds],
    ['disputes', s.disputes],
    ['disputes lost', s.disputesLost],
    ...(title.includes('merchant') ? ([['missed deliveries', s.expired]] as [string, number][]) : []),
  ];
  return (
    <div className="card p-6">
      <div className="eyebrow" style={{ color: '#9A97A3' }}>{title}</div>
      <dl className="mono nx-rows mt-4 grid grid-cols-[1fr_auto] gap-y-2 text-[0.84rem]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt style={{ color: '#9A97A3' }}>{k}</dt>
            <dd className="text-right">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/**
 * A wallet's pay-later standing. From the pool on the chain when there is
 * one (its rules, the wallet's line and loans); otherwise the limit the
 * preview rules would give it, labelled as such.
 */
export function PayLaterLine({ wallet, tier, score: sc }: { wallet: string; tier: number; score: number }) {
  const pl = usePayLater(wallet);
  if (pl.status !== 'live' || !pl.pool) {
    return (
      <div className="nx-callout mt-4 flex flex-wrap items-baseline justify-between gap-2 rounded-2xl p-4 text-[0.9rem]" style={{ background: '#1C1830', border: '1px solid #3A3060', color: '#FFFFFF' }}>
        <span>
          <strong>Pay-later limit:</strong>{' '}
          {(Number(paylater.limit(paylater.NO_LINE, paylater.PREVIEW_LINE_PARAMS, tier, sc)) / 1e6).toFixed(2)} test USDC
          {tier === 0 && ' (no credit until it earns a tier)'}
        </span>
        <Link to="/pay-later" className="mono link text-[0.72rem]">
          preview rules · {pl.status === 'none' ? `no pool on ${NETWORK_LABEL}` : `reading the pool on ${NETWORK_LABEL}…`}
        </Link>
      </div>
    );
  }
  const line = pl.line ?? paylater.NO_LINE;
  const limit = paylater.limit(line, pl.pool.params, tier, sc);
  const owed = paylater.owed(pl.loans);
  const now = Date.now() / 1000;
  return (
    <div className="nx-callout mt-4 rounded-2xl p-4 text-[0.9rem]" style={{ background: '#1C1830', border: '1px solid #3A3060', color: '#FFFFFF' }}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span>
          <strong>Pay later:</strong> limit {usd(limit)} · owes {usd(owed.reduce((n, l) => n + paylater.owedOf(l.data), 0n))}
          {line.outstanding > 0n && ` (${usd(line.outstanding)} counts against the limit)`}
          {pl.line && ` · ${pl.line.loans} loan${pl.line.loans === 1 ? '' : 's'}, ${pl.line.repaidOnTime} on time, ${pl.line.repaidLate} late, ${pl.line.defaults} default${pl.line.defaults === 1 ? '' : 's'}`}
          {line.defaults > 0 && ' · frozen'}
        </span>
        <span className="mono text-[0.72rem]" style={{ color: '#9A97A3' }}>
          pool <Addr a={pl.poolAddress!} n={4} /> on {NETWORK_LABEL} · {pl.pool.params.feeBps / 100}% fee · {duration(pl.pool.params.termSecs)} to repay
        </span>
      </div>
      {owed.length > 0 && (
        <ul className="mono mt-2 grid gap-1 text-[0.76rem]" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {owed.map((l) => (
            <li key={l.address}>
              <a className="link" href={explorerAddress(l.address)} target="_blank" rel="noreferrer">loan {l.address.slice(0, 8)}…</a> · {usd(paylater.owedOf(l.data))} · order {l.data.order.slice(0, 8)}… ·{' '}
              {l.data.state === paylater.LoanState.Defaulted ? 'in default' : Number(l.data.dueAt) >= now ? `due in ${duration(Math.ceil(Number(l.data.dueAt) - now))}` : `${duration(Math.ceil(now - Number(l.data.dueAt)))} late`} ({new Date(Number(l.data.dueAt) * 1000).toISOString()})
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function AgentProfile({ wallet }: { wallet: string }) {
  const { reviews, pairs, orders, config, status } = useChain();
  const { byWallet, params } = useProfiles();
  const p = byWallet.get(wallet);
  const name = (w: string) => byWallet.get(w)?.name ?? `${w.slice(0, 4)}…${w.slice(-4)}`;

  const mine = useMemo(() => {
    const got = reviews.filter((r) => r.data.subject === wallet).sort((a, b) => Number(b.data.createdAt - a.data.createdAt));
    const rel = pairs
      .filter((x) => (x.data.buyer === wallet || x.data.merchant === wallet) && x.data.orders > 0)
      .sort((a, b) => Number(b.data.volume - a.data.volume));
    const ord = orders
      .filter((o) => o.data.buyer === wallet || o.data.merchant === wallet)
      .sort((a, b) => Number(b.data.createdAt - a.data.createdAt))
      .slice(0, 14);
    return { got, rel, ord };
  }, [reviews, pairs, orders, wallet]);

  if (!p || !params) {
    const valid = isAddress(wallet);
    return (
      <div className="nx-data nx-profile">
        <Nav />
        <main className="wrap pb-24 pt-10">
          <Link to="/agents" className="mono link nx-back -my-3 inline-flex min-h-11 items-center text-[0.74rem]">← all agents</Link>
          {!valid ? (
            <h1 className="display nx-rule mt-6 text-[clamp(2.6rem,6.4vw,5rem)]">This is not a Solana address.</h1>
          ) : status === 'live' && params ? (
            <>
              <h1 className="display nx-rule mt-6 text-[clamp(2.6rem,6.4vw,5rem)]" title={wallet}>{short(wallet, 6)}</h1>
              <p className="mt-4 text-[0.95rem]">No Tessera account for this wallet yet. It scores 0 and is New.</p>
              <FactCheckLinks wallet={wallet} />
            </>
          ) : (
            <>
              <div className="mono mt-6 text-[0.9rem]" style={{ color: '#9A97A3' }}>Reading this wallet's credit file from devnet…</div>
              <p className="mt-4 text-[0.95rem]">If nothing appears, this wallet has no Tessera account yet: it scores 0 and is New.</p>
            </>
          )}
        </main>
        <Footer />
      </div>
    );
  }
  const a = p.agent;
  const limit = score.instantLimit(a, params);
  const kind = ['wallet', 'human', 'AI agent'][a.kind] ?? 'wallet';
  const states = ['opened', 'funded', 'delivered', 'released', 'refunded', 'disputed', 'resolved'];

  return (
    <div className="nx-data nx-profile">
      <Nav />
      <main className="wrap pb-24 pt-10">
        <Link to="/agents" className="mono link nx-back -my-3 inline-flex min-h-11 items-center text-[0.74rem]">← all agents</Link>
        <div className="mt-6 grid gap-8 lg:grid-cols-[1.1fr_1fr]">
          <Reveal>
            <div className="flex flex-wrap items-center gap-3">
              <TierBadge tier={p.eval.tier} />
              <span className="mono text-[0.76rem]" style={{ color: '#9A97A3' }}>{p.role} · {kind} · registered {ago(Number(a.registeredAt))}</span>
            </div>
            <h1 className="display nx-rule mt-4 text-[clamp(3.4rem,8.6vw,7.4rem)]">{p.name}</h1>
            <div className="mono mt-5 flex flex-wrap gap-x-5 gap-y-1 text-[0.8rem]" style={{ color: '#B3B0BC' }}>
              <span>wallet <Addr a={p.wallet} n={6} /></span>
              <span>credit file <Addr a={p.address} n={6} /></span>
              {cardUrl(a.uri) && (
                <a className="link" href={cardUrl(a.uri)!.href} target="_blank" rel="noopener noreferrer nofollow ugc">
                  A2A agent card · {cardUrl(a.uri)!.host}
                </a>
              )}
              {REGISTRY.has(p.wallet) && (
                <span title={`This agent is also registered in the Solana Agent Registry (ERC-8004 on Solana). ${MIRRORED.get(REGISTRY.get(p.wallet)!) ?? 0} of its Tessera reviews are mirrored there as feedback, each pointing at the escrow review account.`}>
                  Agent Registry (ERC-8004) <Addr a={REGISTRY.get(p.wallet)!} n={6} />
                </span>
              )}
            </div>
            <FactCheckLinks wallet={p.wallet} />
            <div className="nx-stats mt-8 grid sm:grid-cols-3">
              {[
                ['settles in', duration(params.holdSecs[p.eval.tier]!), 'with a party at least as trusted'],
                ['rating', p.stars.toFixed(2), `${a.reviewsReceived} reviews, volume-weighted`],
                ['counterparties', String(a.counterparties), `${a.activePeriods} active periods`],
              ].map(([k, v, hint]) => (
                <div key={k} className="card p-5">
                  <div className="display nx-stat-num text-[clamp(2.6rem,4.2vw,3.4rem)] leading-none">{v}</div>
                  <div className="eyebrow mt-2.5" style={{ color: '#9A97A3' }}>{k}</div>
                  <div className="mt-1 text-[0.78rem]" style={{ color: '#9A97A3' }}>{hint}</div>
                </div>
              ))}
            </div>
            <PayLaterLine wallet={p.wallet} tier={p.eval.tier} score={p.eval.score} />
            {a.penaltyBps > 0 && (
              <div className="nx-callout nx-callout-warn mt-4 rounded-2xl p-4 text-[0.9rem]" style={{ background: '#2A1512', border: '1px solid #5A2A24', color: '#F0A08F' }}>
                <strong>Standing penalty:</strong> {(a.penaltyBps / 100).toFixed(0)}% off the score from a lost dispute or missed delivery. It heals by {(params.penaltyDecayBps / 100).toFixed(2)}% per period, and blocks {tierName(3)} until it is gone.
              </div>
            )}
          </Reveal>
          <Reveal delay={0.1}>
            <div className="card nx-file grid gap-6 p-6 sm:grid-cols-[auto_1fr] sm:items-center">
              <div className="justify-self-center"><ScoreGauge e={p.eval} size={230} thresholds={params.tierScore} /></div>
              <div>
                <Breakdown e={p.eval} />
                <p className="mono mt-4 text-[0.7rem] leading-relaxed" style={{ color: '#9A97A3' }}>
                  score = 1000 × ({(p.eval.evidence / 1000).toFixed(3)} evidence) × ({(p.eval.rating / 1000).toFixed(3)} rating) × ({(p.eval.behaviour / 10000).toFixed(2)} behaviour) = {p.eval.score}
                  <br />
                  cached on-chain: {a.score} · recomputed here just now
                </p>
              </div>
            </div>
          </Reveal>
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-3">
          <RoleStats title="As a merchant" s={a.asMerchant} />
          <RoleStats title="As a buyer" s={a.asBuyer} />
          <div className="card p-6">
            <div className="eyebrow" style={{ color: '#9A97A3' }}>Instant settlement</div>
            <dl className="mono nx-rows mt-4 grid grid-cols-[1fr_auto] gap-y-2 text-[0.84rem]">
              <dt style={{ color: '#9A97A3' }}>protocol fees paid</dt>
              <dd className="text-right">{usd(a.feesPaid, 4)}</dd>
              <dt style={{ color: '#9A97A3' }}>limit (base + fees)</dt>
              <dd className="text-right">{usd(limit, 4)}</dd>
              <dt style={{ color: '#9A97A3' }}>not yet accepted by buyers</dt>
              <dd className="text-right">{usd(a.instantExposure, 4)}</dd>
              <dt style={{ color: '#9A97A3' }}>eligible</dt>
              <dd className="text-right">{p.eval.tier === 3 ? 'yes' : `no, needs ${tierName(3)}`}</dd>
            </dl>
            <p className="mt-4 text-[0.78rem] leading-relaxed" style={{ color: '#9A97A3' }}>
              A merchant can take instantly only what it has already paid in fees, plus a small base. That is what bounds an exit scam.
            </p>
          </div>
        </div>

        <div className="mt-6 grid gap-4 lg:grid-cols-[1.2fr_1fr]">
          <div className="card p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="eyebrow" style={{ color: '#9A97A3' }}>Reviews received</div>
              <span className="flex items-baseline gap-3">
                <span className="mono whitespace-nowrap text-[0.72rem]" style={{ color: '#9A97A3' }}>{mine.got.length} on-chain</span>
                <Link to="/review" className="link whitespace-nowrap text-[0.8rem]">Review an order</Link>
              </span>
            </div>
            <ul className="mt-3 grid" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
              {mine.got.slice(0, 12).map((r) => (
                <li key={r.address} className="grid gap-1 py-3.5" style={{ borderTop: '1px solid rgba(255,255,255,0.14)' }}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Stars value={r.data.rating} />
                    <Link to={`/agents/${r.data.reviewer}`} className="link text-[0.9rem] font-bold">{name(r.data.reviewer)}</Link>
                    <span className="mono text-[0.72rem]" style={{ color: '#9A97A3' }}>
                      {r.data.reviewerIsBuyer ? 'bought from them' : 'sold to them'} · weight {usd(r.data.weight, 4)}
                      {config && r.data.weight > 0n ? ` · earns ${usd(rewards.baseReward(r.data.weight, config.feeBps, rewards.DEVNET_REWARD_PARAMS), 4)} at 1×` : ''} · {ago(Number(r.data.createdAt))}
                    </span>
                  </div>
                  <div className="text-[0.95rem]" style={{ color: '#B3B0BC' }}>{safeText(r.data.text) || <em style={{ color: '#9A97A3' }}>no text</em>}</div>
                  <a className="mono link text-[0.7rem]" style={{ color: '#9A97A3' }} href={explorerAddress(r.address)} target="_blank" rel="noreferrer">review account {r.address.slice(0, 8)}…</a>
                </li>
              ))}
              {mine.got.length === 0 && <li className="mono py-6 text-[0.84rem]" style={{ color: '#9A97A3' }}>No reviews yet. An unreviewed wallet is treated as 3 stars.</li>}
            </ul>
            <p className="mt-3 text-[0.78rem] leading-relaxed" style={{ color: '#9A97A3' }}>
              A review's weight is the volume that settled on that order, scaled by the reviewer's own tier and capped per pair. A review of a refunded order weighs nothing, a merchant's review counts once the buyer has reviewed the same order, and the side that lost a dispute gets no weight. Each review earns a share of the fee in the <Link to="/formula" className="link">review-reward rebate</Link>: the same for any stars, then scaled by whether it proved right.
            </p>
          </div>

          <div className="grid content-start gap-4">
            <div className="card p-6">
              <div className="eyebrow" style={{ color: '#9A97A3' }}>Relationships</div>
              <ul className="mt-3 grid" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                {mine.rel.slice(0, 8).map((x) => {
                  const other = x.data.buyer === wallet ? x.data.merchant : x.data.buyer;
                  const trusted = x.data.orders >= params.pairHistoryMin && x.data.disputes === 0;
                  return (
                    <li key={x.address} className="grid items-center gap-3 py-2.5 text-[0.88rem]" style={{ borderTop: '1px solid rgba(255,255,255,0.14)', gridTemplateColumns: '1fr auto' }}>
                      <span>
                        <span className="mono mr-2 text-[0.72rem] uppercase" style={{ color: '#9A97A3', letterSpacing: '0.1em' }}>{x.data.buyer === wallet ? 'bought from' : 'sold to'}</span>
                        <Link to={`/agents/${other}`} className="link font-bold">{name(other)}</Link>
                        {x.data.disputes > 0 && <span className="mono nx-tag ml-2 text-[0.7rem]" style={{ color: '#f06a6a' }}>! {x.data.disputes} dispute{x.data.disputes > 1 ? 's' : ''}</span>}
                        {trusted && <span className="mono nx-tag ml-2 text-[0.7rem]" style={{ color: '#C4B5FD' }}>✓ history on record</span>}
                      </span>
                      <span className="mono text-[0.78rem]" style={{ color: '#B3B0BC' }}>{x.data.orders} order{x.data.orders === 1 ? '' : 's'} · {usd(x.data.volume)}</span>
                    </li>
                  );
                })}
                {mine.rel.length === 0 && <li className="mono py-4 text-[0.84rem]" style={{ color: '#9A97A3' }}>No settled orders yet.</li>}
              </ul>
            </div>
            <div className="card p-6">
              <div className="eyebrow" style={{ color: '#9A97A3' }}>Recent orders</div>
              <ul className="mt-3 grid" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                {mine.ord.map((o) => (
                  <li key={o.address}>
                    <a href={explorerAddress(o.address)} target="_blank" rel="noreferrer" className="nx-orow grid items-center gap-3 py-2 text-[0.82rem]" style={{ borderTop: '1px solid rgba(255,255,255,0.14)', gridTemplateColumns: '5.4rem minmax(0,1fr) auto auto' }}>
                      <StateChip kind={o.data.state === OrderState.Released && o.data.instant ? 'instant' : states[o.data.state]!} />
                      <span className="mono truncate">{o.data.buyer === wallet ? `to ${name(o.data.merchant)}` : `from ${name(o.data.buyer)}`}</span>
                      <span className="mono text-right">{usd(o.data.amount)}</span>
                      <span className="mono whitespace-nowrap text-[0.72rem]" style={{ color: '#9A97A3' }}>{o.data.holdSecs > 0 && (<><span className="hidden sm:inline">hold </span>{duration(o.data.holdSecs)}</>)}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
