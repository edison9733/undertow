"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { GITHUB_URL } from "@/lib/ui";
import { IconGithub } from "@/components/ui/icons";
import { Logo } from "./Logo";

// Six links after the one back to the main site. On a phone the row has room for five, so that one and
// Wallet (`wide`) are left out there and stay reachable from the footer (the CSS block "Home: three questions, ..." in globals.css).
const LINKS = [
  { href: "/workbench", label: "Check", active: (p: string) => p === "/" || p.startsWith("/workbench") || p.startsWith("/t/") },
  { href: "/guard", label: "Guard", active: (p: string) => p.startsWith("/guard") },
  { href: "/pay", label: "Pay check", active: (p: string) => p.startsWith("/pay") },
  { href: "/wallet", label: "Wallet", active: (p: string) => p.startsWith("/wallet"), wide: true },
  { href: "/why", label: "Why", active: (p: string) => p.startsWith("/why") },
  { href: "/methods", label: "Methods", active: (p: string) => p.startsWith("/methods") },
];

export function Nav() {
  const path = usePathname() ?? "/";
  return (
    <header className="nav">
      <div className="container nav-inner">
        <Link href="/workbench" className="brand" aria-label="Undertow, home">
          <Logo size={26} />
          <span>Undertow</span>
        </Link>
        <nav className="nav-links" aria-label="Main">
          {/* The main site is static (public/index.html), so this is a plain link. */}
          <a className="nav-link nav-link--wide" href="/#/factcheck">
            Fact check
          </a>
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className={l.wide ? "nav-link nav-link--wide" : "nav-link"} aria-current={l.active(path) ? "page" : undefined}>
              {l.label}
            </Link>
          ))}
        </nav>
        <a className="nav-gh" href={GITHUB_URL} target="_blank" rel="noreferrer" aria-label="Undertow on GitHub">
          <IconGithub size={17} />
          <span className="nav-gh-text">GitHub</span>
        </a>
      </div>
    </header>
  );
}
