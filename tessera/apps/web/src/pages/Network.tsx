import { motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { OrderState, TESSERA_PROGRAM_ADDRESS } from '@tessera/sdk';
import { Footer } from './Landing';
import { Feed } from '../components/Feed';
import { Graph, GraphLegend } from '../components/Graph';
import { Nav } from '../components/Nav';
import { Breakdown, Counter, EASE, ScoreGauge, Stars, TierBadge } from '../components/ui';
import { NETWORK_LABEL } from '../lib/client';
import { compactUsd, duration, explorerAddress, short, tierName } from '../lib/format';
import { Link } from '../lib/router';
import { useChain, useProfiles } from '../lib/store';
import './data.nexus.css';

export function Network() {
  const { pairs, orders, feed, config, status, error } = useChain();
  const { profiles, byWallet, params } = useProfiles();
  const [picked, setPicked] = useState<string | null>(null);
  const sel = picked ? byWallet.get(picked) ?? null : null;

  const stats = useMemo(() => {
    const held = orders.filter((o) => o.data.state === OrderState.Delivered || o.data.state === OrderState.Funded);
    const settled = orders.filter((o) => o.data.state === OrderState.Released);
    return {
      inEscrow: held.reduce((s, o) => s + o.data.amount, 0n),
      heldCount: held.length,
      instant: settled.filter((o) => o.data.instant).length,
      settled: settled.length,
      disputes: orders.filter((o) => o.data.state === OrderState.Disputed || o.data.state === OrderState.Resolved).length,
    };
  }, [orders]);

  return (
    <div className="night gridded nx-data nx-network" style={{ minHeight: '100dvh' }}>
      <Nav dark />
      <div className="wrap">
        <div className="nx-rule flex flex-wrap items-end justify-between gap-6 pb-6 pt-6">
          <div>
            <div className="eyebrow" style={{ color: '#9A97A3' }}>
              {NETWORK_LABEL} · program{' '}
              <a className="mono link" style={{ textTransform: 'none', letterSpacing: 0 }} href={explorerAddress(TESSERA_PROGRAM_ADDRESS)} target="_blank" rel="noreferrer">
                {short(TESSERA_PROGRAM_ADDRESS)}
              </a>
            </div>
            <h1 className="display mt-3 text-[clamp(2.6rem,5.4vw,4.6rem)]" style={{ color: '#FFFFFF' }}>
              The network, <em>as the chain sees it.</em>
            </h1>
          </div>
          <div className="mono nx-statrow grid grid-cols-2 gap-x-9 gap-y-3 text-[0.78rem] sm:grid-cols-5" style={{ color: '#9A97A3' }}>
            {[
              ['agents', profiles.length, (n: number) => String(Math.round(n))],
              ['orders settled', Number(config?.ordersSettled ?? 0n), (n: number) => String(Math.round(n))],
              ['volume', Number(config?.volumeSettled ?? 0n), (n: number) => compactUsd(BigInt(Math.round(n)))],
              ['in escrow now', Number(stats.inEscrow), (n: number) => compactUsd(BigInt(Math.round(n)))],
              ['settled instantly', stats.instant, (n: number) => String(Math.round(n))],
            ].map(([label, value, fmt]) => (
              <div key={label as string}>
                <div className="display nx-stat-num text-[clamp(2.1rem,3.2vw,2.8rem)] leading-none" style={{ color: '#C4B5FD' }}>
                  <Counter value={value as number} format={fmt as (n: number) => string} />
                </div>
                <div className="mt-1.5">{label as string}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="wrap" style={{ width: 'min(1480px, 100% - 2.5rem)' }}>
        <div className="grid gap-4 pb-10 lg:grid-cols-[1fr_380px]">
          <div className="card-night" style={{ position: 'relative', overflow: 'hidden' }}>
            {status === 'error' && (
              <div className="mono p-6 text-[0.85rem]" style={{ color: '#ec835a' }}>
                Could not reach Solana devnet: {error}. The public RPC limits requests. This page retries every few seconds.
              </div>
            )}
            {/* caption and legend sit outside the canvas, so they never cover a node */}
            <div className="mono" style={{ padding: '14px 18px 0', fontSize: '0.7rem', color: '#9A97A3', textAlign: 'right' }}>
              node size = settled volume · click a node
              <br />
              every node, edge and coin is an account you can open in Explorer
            </div>
            <Graph profiles={profiles} pairs={pairs} orders={orders} feed={feed} height="min(72dvh, 760px)" onPick={(w) => setPicked((p) => (p === w ? null : w))} selected={picked} />
            <div style={{ padding: '10px 18px 14px' }}>
              <GraphLegend />
            </div>
          </div>

          <div className="grid content-start gap-4">
            <motion.div layout className="card-night p-5" transition={{ duration: 0.5, ease: EASE }}>
              {sel && params ? (
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="display nx-slant text-[2.2rem] leading-none" style={{ color: '#FFFFFF' }}>{sel.name}</div>
                      <div className="mono mt-1.5 text-[0.72rem]" style={{ color: '#9A97A3' }}>
                        {sel.role} · <a className="link" href={explorerAddress(sel.wallet)} target="_blank" rel="noreferrer">{short(sel.wallet, 5)}</a>
                      </div>
                    </div>
                    <TierBadge tier={sel.eval.tier} dark />
                  </div>
                  <div className="grid place-items-center pt-2">
                    <ScoreGauge e={sel.eval} dark size={210} thresholds={params.tierScore} />
                  </div>
                  <Breakdown e={sel.eval} dark />
                  <div className="mono nx-kv mt-4 grid grid-cols-2 gap-y-2 text-[0.76rem]" style={{ color: '#9A97A3' }}>
                    <span>rating</span>
                    <span className="text-right"><Stars value={sel.stars} dark /></span>
                    <span>settles with a Trusted party</span>
                    <span className="text-right" style={{ color: '#FFFFFF' }}>{duration(params.holdSecs[sel.eval.tier]!)}</span>
                    <span>orders settled</span>
                    <span className="text-right" style={{ color: '#FFFFFF' }}>{sel.orders}</span>
                    <span>disputes lost</span>
                    <span className="text-right" style={{ color: '#FFFFFF' }}>{sel.agent.asBuyer.disputesLost + sel.agent.asMerchant.disputesLost}</span>
                  </div>
                  <Link to={`/agents/${sel.wallet}`} className="btn btn-ghost mt-5 w-full justify-center">
                    Full credit file →
                  </Link>
                </div>
              ) : (
                <div>
                  <div className="eyebrow" style={{ color: '#9A97A3' }}>Tiers right now</div>
                  <div className="mt-4 grid gap-3">
                    {[3, 2, 1, 0].map((t) => {
                      const n = profiles.filter((p) => p.eval.tier === t).length;
                      return (
                        <div key={t} className="grid items-center gap-3" style={{ gridTemplateColumns: '7.5rem 1fr 6rem' }}>
                          <TierBadge tier={t} dark />
                          <span style={{ height: 8, borderRadius: 0, background: '#1D1B24', overflow: 'hidden' }}>
                            <motion.span
                              style={{ display: 'block', height: '100%', background: ['#4A3D86', '#6D4FE0', '#A88BFF', '#ECE6FF'][t], borderRadius: 0 }}
                              animate={{ width: `${profiles.length ? (n / profiles.length) * 100 : 0}%` }}
                              transition={{ duration: 0.8, ease: EASE }}
                            />
                          </span>
                          <span className="mono whitespace-nowrap text-right text-[0.74rem]" style={{ color: '#9A97A3' }}>
                            {n} · {params ? duration(params.holdSecs[t]!) : ''}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  <p className="mt-4 text-[0.82rem] leading-relaxed" style={{ color: '#9A97A3' }}>
                    The hold on an order is the longer of the two parties' holds.
                    {params && ` ${tierName(0)} wallets wait ${duration(params.holdSecs[0]!)}. Two ${tierName(3)} wallets settle in the same transaction as delivery.`}
                  </p>
                </div>
              )}
            </motion.div>

            <div className="card-night p-5">
              <div className="flex items-center justify-between pb-3" style={{ borderBottom: '2px solid #FFFFFF' }}>
                <div className="eyebrow" style={{ color: '#9A97A3' }}>On-chain, just now</div>
                <span className="nx-pixel" style={{ color: '#C4B5FD' }}>{stats.heldCount} in escrow</span>
              </div>
              <div className="mt-2" style={{ maxHeight: 340, overflow: 'auto' }}>
                <Feed events={feed} byWallet={byWallet} limit={16} />
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="wrap">
        <p className="mono pb-10 text-[0.72rem] leading-relaxed" style={{ color: '#9A97A3', maxWidth: 900 }}>
          This is a demo network on devnet. The traffic is generated by this project's own agents with recycled test USDC, and time is compressed
          (one period is {params?.periodSecs ?? 60} seconds here, and the mainnet target is one day). What is real: every account, every transaction, and every score, which this page recomputes in your browser from the accounts themselves.
        </p>
      </div>
      <Footer />
    </div>
  );
}
