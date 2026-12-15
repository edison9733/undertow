import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Bricolage_Grotesque, Geist, Geist_Mono } from "next/font/google";
import { Nav } from "@/components/site/Nav";
import { Footer } from "@/components/site/Footer";
import "./globals.css";

// The main site's fonts: Bricolage Grotesque for headings, Geist for text, Geist Mono for addresses and numbers.
const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-bricolage", display: "swap" });
const sans = Geist({ subsets: ["latin"], variable: "--font-geist", display: "swap" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Undertow: the check an AI agent runs before its money moves", template: "%s · Undertow" },
  description:
    "Volume lies. Wallets don't. Before an AI agent buys a Solana token, pays an x402 bill or accepts a payment, Undertow checks whether the volume is real, whether the payment is what it says and who is on the other side, with the rule and the receipts behind every reason. On-chain data powered by Coingecko API.",
  applicationName: "Undertow",
  metadataBase: new URL("https://undertow-ivory.vercel.app"),
  openGraph: { type: "website", siteName: "Undertow", images: ["/og-undertow.png"] },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  themeColor: "#0b0e0d",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${mono.variable}`}>
      <body>
        <a href="#main" className="skip">
          Skip to content
        </a>
        <Nav />
        <main id="main">{children}</main>
        <Footer />
      </body>
    </html>
  );
}
