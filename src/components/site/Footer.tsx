import Link from "next/link";
import { COINGECKO_API_URL } from "@/engine/format";
import { GITHUB_URL } from "@/lib/ui";
import { Logo } from "./Logo";

export function Footer() {
  return (
    <footer className="footer">
      <div className="container footer-inner">
        <div className="footer-brand">
          <Logo size={24} />
          <div>
            <strong>Undertow</strong>
            <span>Volume lies. Wallets don&apos;t.</span>
          </div>
        </div>
        <div className="footer-text">
          <p>
            On-chain data powered by{" "}
            <a href={COINGECKO_API_URL} target="_blank" rel="noreferrer">
              Coingecko API
            </a>
            .
          </p>
          <p>Labels, scores and verdicts are Undertow&apos;s own, not Coingecko fields. Not financial advice.</p>
          <p>Undertow reads and checks. It never builds, signs or sends a transaction.</p>
          <p>
            Undertow is new: built from 2 December 2026 for Coingecko&apos;s Long Tail hackathon. Tessera, the website and escrow it works with, was built before that, from 5 October
            to 1 November 2026.
          </p>
        </div>
        <nav className="footer-links footer-links--grid" aria-label="Footer">
          {/* The main site is static (public/index.html), so this is a plain link. */}
          <a href="/#/factcheck">Fact check</a>
          <Link href="/guard">Swap guard</Link>
          <Link href="/pay">Payment check</Link>
          <Link href="/wallet">My wallet</Link>
          <Link href="/why">Why</Link>
          <Link href="/methods">Methods</Link>
          <a href={GITHUB_URL} target="_blank" rel="noreferrer">
            GitHub
          </a>
        </nav>
      </div>
    </footer>
  );
}
