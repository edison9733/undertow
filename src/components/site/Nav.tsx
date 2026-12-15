"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { GITHUB_URL } from "@/lib/ui";
import { IconGithub } from "@/components/ui/icons";
import { Logo } from "./Logo";

/**
 * The menu of the whole website, the same on every page: tessera/apps/web/src/components/Nav.tsx has the same
 * links in the same order, with the same look. Undertow's own tools are the row below it.
 * The other pages are the static site (public/index.html), so their links are plain ones.
 */
const SITE: [href: string, label: string, isNew?: true][] = [
  ["/#/network", "Live network"],
  ["/#/agents", "Agents"],
  ["/#/market", "Market"],
  ["/#/factcheck", "Fact check", true],
  ["/workbench", "Workbench", true],
  ["/#/review", "Review"],
  ["/#/formula", "The score"],
  ["/#/pay-later", "Pay Later"],
];
/** Every page this app draws belongs to the workbench. */
const HERE = "/workbench";

// On a phone the row has room for five, so Wallet (`wide`) is left out there and stays reachable from the footer.
const TOOLS = [
  { href: "/workbench", label: "Check", active: (p: string) => p === "/" || p.startsWith("/workbench") || p.startsWith("/t/") },
  { href: "/guard", label: "Guard", active: (p: string) => p.startsWith("/guard") },
  { href: "/pay", label: "Pay check", active: (p: string) => p.startsWith("/pay") },
  { href: "/wallet", label: "Wallet", active: (p: string) => p.startsWith("/wallet"), wide: true },
  { href: "/why", label: "Why", active: (p: string) => p.startsWith("/why") },
  { href: "/methods", label: "Methods", active: (p: string) => p.startsWith("/methods") },
];

/** Tessera's four tiles, as on the rest of the site. */
function TesseraMark() {
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="12" height="12" rx="3" fill="#5EE6AB" />
      <rect x="15.8" y="1.8" width="10.4" height="10.4" rx="2.4" fill="none" stroke="#E8EDE9" strokeWidth="1.6" />
      <rect x="1.8" y="15.8" width="10.4" height="10.4" rx="2.4" fill="none" stroke="#E8EDE9" strokeWidth="1.6" />
      <rect x="15" y="15" width="12" height="12" rx="3" fill="#F5BE55" />
    </svg>
  );
}

function SiteLinks({ className, onPick }: { className: string; onPick?: () => void }) {
  return SITE.map(([href, label, isNew]) => {
    const inner = (
      <>
        <span>{label}</span>
        {isNew && <b className="site-new">New</b>}
      </>
    );
    return href === HERE ? (
      <Link key={href} href={href} className={className} aria-current="page" onClick={onPick}>
        {inner}
      </Link>
    ) : (
      <a key={href} href={href} className={className}>
        {inner}
      </a>
    );
  });
}

export function Nav() {
  const path = usePathname() ?? "/";
  const [solid, setSolid] = useState(false);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    const on = () => setSolid(window.scrollY > 24);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  // Escape closes the open menu and gives focus back to its button.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <>
      <header className={solid || open ? "site site--solid" : "site"}>
        <div className="site-inner">
          <a href="/" className="site-brand" aria-label="Tessera, home">
            <TesseraMark />
            <span>Tessera</span>
          </a>
          <nav className="site-links" aria-label="Main">
            <SiteLinks className="site-link" />
          </nav>
          <div className="site-side">
            <a className="site-gh" href={GITHUB_URL} target="_blank" rel="noreferrer">
              <IconGithub size={16} />
              GitHub
            </a>
            <button ref={button} type="button" className="site-menu-btn" aria-expanded={open} aria-controls="site-menu" onClick={() => setOpen((o) => !o)}>
              {open ? "Close" : "Menu"}
            </button>
          </div>
        </div>
        {open && (
          <nav id="site-menu" className="site-menu" aria-label="Main">
            <SiteLinks className="site-menu-link" onPick={() => setOpen(false)} />
          </nav>
        )}
      </header>
      <div className="subnav">
        <div className="container subnav-inner">
          <Link href="/workbench" className="brand" aria-label="Undertow's workbench">
            <Logo size={24} />
            <span>Undertow</span>
          </Link>
          <nav className="nav-links" aria-label="Workbench">
            {TOOLS.map((l) => (
              <Link key={l.href} href={l.href} className={l.wide ? "nav-link nav-link--wide" : "nav-link"} aria-current={l.active(path) ? "page" : undefined}>
                {l.label}
              </Link>
            ))}
          </nav>
        </div>
      </div>
    </>
  );
}
