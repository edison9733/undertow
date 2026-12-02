import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Nav } from "@/components/site/Nav";
import { Footer } from "@/components/site/Footer";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Undertow: the check an AI agent runs before its money moves", template: "%s · Undertow" },
  description:
    "Volume lies. Wallets don't. Before an AI agent buys a Solana token, pays an x402 bill or accepts a payment, Undertow checks whether the volume is real, whether the payment is what it says and who is on the other side, with the rule and the receipts behind every reason. On-chain data powered by Coingecko API.",
  applicationName: "Undertow",
};

export const viewport: Viewport = {
  themeColor: "#061014",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${mono.variable}`}>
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
