import type { Metadata } from "next";
import { PayCheck, type PayExampleView, type PayTokenView } from "@/components/pay/PayCheck";
import { Tag } from "@/components/ui/Src";
import { DEVNET_TOKENS, KNOWN_TOKENS } from "@/engine/config";
import { PAY_EXAMPLES } from "@/engine/pay-check";

export const metadata: Metadata = {
  title: "Payment check",
  description:
    "Before an AI agent pays over x402, or accepts a token as payment: is the token the real one, what is the amount worth and what would it fetch, and who receives it. Undertow never holds keys or pays.",
};

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim().slice(0, 64);

// The engine stays on the server: the client gets plain data, never the engine modules.
const EXAMPLES: PayExampleView[] = PAY_EXAMPLES.map((x) => ({
  id: x.id,
  label: x.label,
  role: x.role,
  symbol: x.symbol,
  asset: x.input.asset,
  amount: x.input.amount,
  amountWhole: x.amountWhole,
  payTo: x.input.payTo ?? null,
  maxUsd: x.input.maxUsd ?? null,
  network: x.input.network ?? null,
}));

const TOKENS: PayTokenView[] = [
  ...KNOWN_TOKENS.map((k) => ({ symbol: k.symbol, name: k.name, mint: k.mint, decimals: k.decimals, issuer: k.issuerMint, devnet: false })),
  ...Object.entries(DEVNET_TOKENS).map(([mint, d]) => {
    const main = KNOWN_TOKENS.find((k) => k.mint === d.mainnetMint);
    return { symbol: d.symbol, name: `Devnet ${main?.name ?? d.symbol}`, mint, decimals: main?.decimals ?? 6, issuer: "a devnet test mint", devnet: true };
  }),
];

export default async function PayPage({ searchParams }: Props) {
  const sp = await searchParams;
  const role = one(sp.role) === "payee" ? "payee" : "payer";
  return (
    <div className="container page">
      <header className="page-head">
        <p className="eyebrow">Payment check</p>
        <h1>
          Check a payment before it moves <Tag kind="new" />
        </h1>
        <p className="lede">
          An x402 payment request names an amount of some token and an address to pay. Before the money moves, Undertow checks whether the token is the real one, what the amount is
          worth now and what it would fetch if sold, and who receives it. It never holds keys or pays.
        </p>
        <p className="pay-new-line">New in December 2026. No outside agent uses it yet.</p>
      </header>
      <PayCheck
        examples={EXAMPLES}
        tokens={TOKENS}
        initial={{ asset: one(sp.asset), amount: one(sp.amount), payTo: one(sp.to), maxUsd: one(sp.max), role }}
      />
    </div>
  );
}
