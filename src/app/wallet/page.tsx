import type { Metadata } from "next";
import { WalletCheck } from "@/components/wallet/WalletCheck";

export const metadata: Metadata = {
  title: "Check my wallet",
  description: "Connect a Solana wallet, read-only, or paste any address. Undertow checks who really trades each long-tail token in it.",
};

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function WalletPage({ searchParams }: Props) {
  const sp = await searchParams;
  const raw = Array.isArray(sp.address) ? sp.address[0] : sp.address;
  return (
    <div className="container page">
      <header className="page-head">
        <p className="eyebrow">Check my wallet</p>
        <h1>Who trades the tokens you hold?</h1>
        <p className="lede">
          Undertow reads a wallet&apos;s Solana holdings from Coingecko and checks each long-tail token in it: real volume, bots, round trips and a verdict. Major tokens such as SOL and
          USDC are listed but not checked.
        </p>
      </header>
      <WalletCheck initialAddress={raw?.trim().slice(0, 64)} />
    </div>
  );
}
