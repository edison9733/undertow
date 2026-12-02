import type { Metadata } from "next";
import { GuardForm } from "@/components/guard/GuardForm";

export const metadata: Metadata = {
  title: "Swap guard",
  description: "Check a Solana swap before signing it: Jupiter's quote against Coingecko's on-chain prices, plus who really trades the token. Undertow never signs.",
};

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim().slice(0, 64);

export default async function GuardPage({ searchParams }: Props) {
  const sp = await searchParams;
  return (
    <div className="container page">
      <header className="page-head">
        <p className="eyebrow">Swap guard</p>
        <h1>Should this swap happen?</h1>
        <p className="lede">
          Before an agent or a person signs a swap, Undertow compares Jupiter&apos;s quote with Coingecko&apos;s on-chain prices and checks who really trades the token. The answer is
          allow, warn or block, with reasons.
        </p>
      </header>
      <GuardForm initialIn={one(sp.in)} initialOut={one(sp.out)} initialAmount={one(sp.amount)} />
    </div>
  );
}
