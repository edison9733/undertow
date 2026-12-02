"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { GITHUB_URL } from "@/lib/ui";
import { IconGithub } from "@/components/ui/icons";
import { Logo } from "./Logo";

const LINKS = [
  { href: "/", label: "Check", active: (p: string) => p === "/" || p.startsWith("/t/") },
  { href: "/guard", label: "Guard", active: (p: string) => p.startsWith("/guard") },
  { href: "/wallet", label: "My wallet", active: (p: string) => p.startsWith("/wallet") },
  { href: "/methods", label: "Methods", active: (p: string) => p.startsWith("/methods") },
];

export function Nav() {
  const path = usePathname() ?? "/";
  return (
    <header className="nav">
      <div className="container nav-inner">
        <Link href="/" className="brand" aria-label="Undertow, home">
          <Logo size={26} />
          <span>Undertow</span>
        </Link>
        <nav className="nav-links" aria-label="Main">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="nav-link" aria-current={l.active(path) ? "page" : undefined}>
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
