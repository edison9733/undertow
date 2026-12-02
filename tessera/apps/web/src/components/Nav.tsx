import { motion, useMotionValueEvent, useScroll } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { NETWORK } from '../lib/client';
import { Link, usePath } from '../lib/router';
import { useChain } from '../lib/store';
import { Mark } from './ui';

const LINKS: [string, string][] = [
  ['/network', 'Live network'],
  ['/agents', 'Agents'],
  ['/market', 'Market'],
  ['/factcheck', 'Fact check'],
  ['/review', 'Review'],
  ['/formula', 'The score'],
  ['/pay-later', 'Pay Later'],
];

/** The nav link whose home-page section has reached the top of the viewport, if any. */
function sectionInView(): string | null {
  if (window.scrollY < 8) return null; // the top of the page is nobody's section
  let found: string | null = null;
  for (const el of document.querySelectorAll<HTMLElement>('[data-nav]')) {
    if (el.getBoundingClientRect().top <= 96) found = el.dataset.nav ?? null;
  }
  return found;
}

export function Nav({ dark = true }: { dark?: boolean }) {
  const path = usePath();
  const { status } = useChain();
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
  const active = spy ?? path;
  const bg = dark ? 'rgba(10,10,12,0.72)' : 'rgba(10,10,12,0.78)';
  return (
    <motion.header
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 50,
        backdropFilter: solid ? 'blur(14px) saturate(1.4)' : 'none',
        WebkitBackdropFilter: solid ? 'blur(14px) saturate(1.4)' : 'none',
        background: solid ? bg : 'transparent',
        borderBottom: `1px solid ${solid ? (dark ? '#2A2833' : '#2A2833') : 'transparent'}`,
        transition: 'background 0.3s, border-color 0.3s',
        color: dark ? '#FFFFFF' : '#FFFFFF',
      }}
    >
      <div className="wrap flex h-[68px] items-center justify-between gap-6">
        <Link to="/" className="flex min-h-11 items-center gap-2.5">
          <Mark size={26} />
          <span className="display text-[1.35rem]" style={{ letterSpacing: '-0.02em' }}>
            Tessera
          </span>
        </Link>
        <nav className="hidden items-center gap-1 whitespace-nowrap text-[0.93rem] lg:flex">
          {LINKS.map(([to, label]) => (
            <Link key={to} to={to} className={`nx-nav-link relative py-1${active.startsWith(to) ? ' is-on' : ''}`}>
              <span style={{ opacity: active.startsWith(to) ? 1 : 0.68 }}>{label}</span>
              {active.startsWith(to) && (
                <motion.span layoutId="nav-underline" className="nx-nav-underline" style={{ position: 'absolute', left: 0, right: 0, bottom: -2, height: 1.5, background: 'currentColor' }} />
              )}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-3">
          <span className="mono hidden items-center gap-2 whitespace-nowrap text-[0.72rem] sm:inline-flex" style={{ opacity: 0.75 }} title={`Read straight from ${NETWORK === 'devnet' ? 'Solana devnet' : 'a local Solana validator'}`}>
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: 7,
                background: status === 'live' ? '#6D4FE0' : status === 'error' ? '#d03b3b' : '#fab219',
                boxShadow: status === 'live' ? '0 0 0 4px rgba(109,79,224,0.18)' : 'none',
              }}
            />
            {NETWORK} · {status === 'live' ? 'live' : status === 'error' ? 'unreachable' : 'loading'}
          </span>
          <button
            ref={menuButton}
            className="nx-menu-btn rounded-full border px-3.5 py-2 text-[0.88rem] lg:hidden"
            style={{ borderColor: dark ? '#383542' : '#383542', cursor: 'pointer' }}
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-controls="nav-menu"
          >
            {open ? 'Close' : 'Menu'}
          </button>
        </div>
      </div>
      {open && (
        <nav id="nav-menu" className="wrap grid gap-1 pb-4 lg:hidden" style={{ background: dark ? '#0A0A0C' : '#0A0A0C' }}>
          {LINKS.map(([to, label]) => (
            <Link key={to} to={to} className="nx-menu-link rounded-xl px-3 py-3 text-[1.05rem]" style={{ background: active.startsWith(to) ? (dark ? '#2A2833' : '#1D1B24') : 'transparent' }} onClick={() => setOpen(false)}>
              {label}
            </Link>
          ))}
        </nav>
      )}
    </motion.header>
  );
}
