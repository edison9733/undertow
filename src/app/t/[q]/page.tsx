import type { Metadata } from "next";
import { short } from "@/engine/format";
import { isAddressLike } from "@/lib/ui";
import { TokenReport } from "@/components/report/TokenReport";

type Props = { params: Promise<{ q: string }> };

function clean(raw: string): string {
  let s = raw;
  try {
    s = decodeURIComponent(raw);
  } catch {
    /* already decoded */
  }
  return s.trim().slice(0, 64);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const q = clean((await params).q);
  const label = isAddressLike(q) ? short(q) : q.replace(/^\$/, "").toUpperCase();
  return {
    title: { absolute: `Undertow: who is really trading ${label}` },
    description: `Who is really trading ${label} on Solana: bots, round trips, brand-new wallets or real traders, with Solana receipts. On-chain data powered by Coingecko API.`,
  };
}

export default async function TokenPage({ params }: Props) {
  const q = clean((await params).q);
  return <TokenReport key={q} query={q} />;
}
