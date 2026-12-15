import { motion, useMotionValueEvent, useScroll } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { NETWORK } from '../lib/client';
import { Link, usePath } from '../lib/router';
import { useChain } from '../lib/store';
import { Mark } from './ui';

/**
 * One menu for every page, the home page and Undertow's workbench included (src/components/site/Nav.tsx at the
 * root has the same links). The two marked parts are what is new since 1 December 2026.
 */
const LINKS: [to: string, label: string, isNew?: true][] = [
  ['/network', 'Live network'],
  ['/agents', 'Agents'],
  ['/market', 'Market'],
  ['/factcheck', 'Fact check', true],
  ['/workbench', 'Workbench', true],
  ['/review', 'Review'],
  ['/formula', 'The score'],
  ['/pay-later', 'Pay Later'],
];

/** The workbench is a page of its own app, not one of this site's hash pages. */
const hrefOf = (to: string) => (to === '/workbench' ? to : `#${to}`);

const NewTag = () => (
  <span className="mono ml-1.5 rounded px-1.5 py-[2px] align-[1px] text-[0.62rem] font-semibold uppercase leading-none tracking-[0.06em]" style={{ background: '#5EE6AB', color: '#03140C' }}>
    New
  </span>
);

/** The nav link whose home-page section has reached the top of the viewport; '' for a section with no link, null at the top. */
function sectionInView(): string | null {
  if (window.scrollY < 8) return null; // the top of the page is nobody's section
  let found: string | null = null;
  for (const el of document.querySelectorAll<HTMLElement>('[data-nav]')) {
    if (el.getBoundingClientRect().top <= 96) found = el.dataset.nav ?? null;
  }
  return found;
}

/** Whether the chain answers. Mounting it starts the devnet reads, so the home page, which reads nothing, leaves it out. */
function ChainStatus() {
  const { status } = useChain();
  return (
    <span className="mono hidden items-center gap-2 whitespace-nowrap text-[0.72rem] sm:inline-flex" style={{ opacity: 0.75 }} title={`Read straight from ${NETWORK === 'devnet' ? 'Solana devnet' : 'a local Solana validator'}`}>
      <span
        style={{
          width: 7,
          height: 7,
          borderRadius: 7,
          background: status === 'live' ? '#2f9e73' : status === 'error' ? '#d03b3b' : '#fab219',
          boxShadow: status === 'live' ? '0 0 0 4px rgba(47,158,115,0.18)' : 'none',
        }}
      />
      {NETWORK} · {status === 'live' ? 'live' : status === 'error' ? 'unreachable' : 'loading'}
    </span>
  );
}

/** `home`: the same menu on the home page, with its "Buy on devnet" button where the other pages show the chain's status. */
export function Nav({ dark = true, home = false }: { dark?: boolean; home?: boolean }) {
  const path = usePath();
  const { scrollY } = useScroll();
  const [solid, setSolid] = useState(false);
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  // On the home page the underline follows the section being read, not the address.
  const [spy, setSpy] = useState<string | null>(null);
  useEffect(() => {
    setOpen(false);
    setSpy(sectionInView());
  }, [path]);
  // Escape closes the open menu and gives focus back to its button.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      menuButton.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  useMotionValueEvent(scrollY, 'change', (y) => {
    setSolid(y > 24);
    setSpy(sectionInView());
  });
  const active = spy ?? (home ? '' : path);
  // "Pay Later" is a section of the home page: clicked again while its address is already open, it scrolls back there.
  const again = (to: string) => {
    if (home && to === path) document.getElementById(to.slice(1))?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };
  const bg = dark ? 'rgba(11,14,13,0.72)' : 'rgba(11,14,13,0.78)';
  return (
    <motion.header
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 50,
        backdropFilter: solid ? 'blur(14px) saturate(1.4)' : 'none',
        WebkitBackdropFilter: solid ? 'blur(14px) saturate(1.4)' : 'none',
        background: solid ? bg : 'transparent',
        borderBottom: `1px solid ${solid ? (dark ? '#232C28' : '#232C28') : 'transparent'}`,
        transition: 'background 0.3s, border-color 0.3s',
        color: dark ? '#E8EDE9' : '#E8EDE9',
      }}
    >
      <div className="wrap flex h-[68px] items-center justify-between gap-6">
        <Link to="/" className="flex min-h-11 items-center gap-2.5">
          <Mark size={26} />
          <span className="display text-[1.35rem]" style={{ letterSpacing: '-0.02em' }}>
            Tessera
          </span>
        </Link>
        <nav className="hidden items-center gap-7 whitespace-nowrap text-[0.93rem] min-[1120px]:flex" aria-label="Main">
          {LINKS.map(([to, label, isNew]) => (
            <a key={to} href={hrefOf(to)} className="relative py-1" onClick={() => again(to)}>
              <span style={{ opacity: active.startsWith(to) ? 1 : 0.68 }}>{label}</span>
              {isNew && <NewTag />}
              {active.startsWith(to) && (
                <motion.span layoutId="nav-underline" style={{ position: 'absolute', left: 0, right: 0, bottom: -2, height: 1.5, background: 'currentColor' }} />
              )}
            </a>
          ))}
        </nav>
        {/* One width on every page, whatever is in it, so the menu never shifts. */}
        <div className="flex items-center justify-end gap-3 min-[1120px]:min-w-[140px]">
          {home ? (
            <Link to="/market" className="hidden min-h-10 items-center whitespace-nowrap rounded-full border px-4 text-[0.88rem] font-semibold sm:inline-flex" style={{ borderColor: '#303B36' }}>
              Buy on devnet
            </Link>
          ) : (
            <ChainStatus />
          )}
          <button
            ref={menuButton}
            className="rounded-full border px-3.5 py-2 text-[0.88rem] min-[1120px]:hidden"
            style={{ borderColor: dark ? '#303B36' : '#303B36', cursor: 'pointer' }}
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-controls="nav-menu"
          >
            {open ? 'Close' : 'Menu'}
          </button>
        </div>
      </div>
      {open && (
        <nav id="nav-menu" aria-label="Main" className="wrap grid gap-1 pb-4 min-[1120px]:hidden" style={{ background: dark ? '#0B0E0D' : '#0B0E0D' }}>
          {LINKS.map(([to, label, isNew]) => (
            <a
              key={to}
              href={hrefOf(to)}
              className="rounded-xl px-3 py-3 text-[1.05rem]"
              style={{ background: active.startsWith(to) ? (dark ? '#232C28' : '#1A211E') : 'transparent' }}
              onClick={() => {
                setOpen(false);
                requestAnimationFrame(() => requestAnimationFrame(() => again(to)));
              }}
            >
              {label}
              {isNew && <NewTag />}
            </a>
          ))}
        </nav>
      )}
    </motion.header>
  );
}
