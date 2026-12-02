"use client";

// The payment check: before an agent (or a person) pays over x402, or accepts a token as payment.
// Paste the 402 or fill in the payment; the form posts to /api/pay. Undertow only checks: it never
// holds keys, signs or pays. Engine modules stay on the server, so this file gets the examples and
// the known tokens as plain props from the page.

import { useEffect, useState, type FormEvent } from "react";
import { short } from "@/engine/format";
import type { PayRole } from "@/engine/pay-check";
import { isAddressLike } from "@/lib/ui";
import { CodeLine } from "@/components/ui/CopyButton";
import { Spinner } from "@/components/ui/icons";
import { PayResult, type PayResponse } from "./PayResult";

export interface PayExampleView {
  id: string;
  label: string;
  role: PayRole;
  symbol: string;
  asset: string;
  amount: string; // atomic
  amountWhole: string;
  payTo: string | null;
  maxUsd: number | null;
  network: string | null;
}

export interface PayTokenView {
  symbol: string;
  name: string;
  mint: string;
  decimals: number;
  issuer: string;
  devnet: boolean;
}

type Mode = "form" | "x402";
type Phase =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "done"; result: PayResponse }
  | { status: "error"; message: string; notes: string[] };

const EXAMPLE_TITLE: Record<string, string> = { usdc: "Real USDC", lookalike: "A USDC look-alike", "long-tail": "A long-tail token" };
const WHOLE = /^(\d+\.?\d*|\.\d+)$/;
const MAINNET = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";

/** The known token a field refers to, by mint or by symbol. Only for the hint and the amount's unit: the server decides. */
function tokenOf(q: string, tokens: PayTokenView[]): PayTokenView | null {
  const t = q.trim();
  if (!t) return null;
  return tokens.find((k) => k.mint === t) ?? tokens.find((k) => !k.devnet && k.symbol === t.replace(/^\$/, "").toUpperCase()) ?? null;
}

/** A 402 body in x402 v2 shape, built from the first example, so the paste box can be tried at once. */
function sample402(ex: PayExampleView | undefined): string {
  const req: Record<string, unknown> = {
    scheme: "exact",
    network: MAINNET,
    amount: ex?.amount ?? "400000",
    asset: ex?.asset ?? "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    maxTimeoutSeconds: 60,
  };
  if (ex?.payTo) req.payTo = ex.payTo;
  return JSON.stringify({ x402Version: 2, resource: { url: "https://api.example.com/forecast", description: "One weather forecast" }, accepts: [req] }, null, 2);
}

export function PayCheck({
  examples,
  tokens,
  initial,
}: {
  examples: PayExampleView[];
  tokens: PayTokenView[];
  initial: { asset?: string; amount?: string; payTo?: string; maxUsd?: string; role: PayRole };
}) {
  const [mode, setMode] = useState<Mode>("form");
  const [role, setRole] = useState<PayRole>(initial.role);
  const [assetText, setAssetText] = useState(initial.asset ?? "");
  const [amountText, setAmountText] = useState(initial.amount && WHOLE.test(initial.amount) ? initial.amount : "");
  const [payToText, setPayToText] = useState(initial.payTo && isAddressLike(initial.payTo) ? initial.payTo : "");
  const [maxText, setMaxText] = useState(initial.maxUsd && Number(initial.maxUsd) >= 0 ? initial.maxUsd : "");
  const [x402Text, setX402Text] = useState("");
  const [lastX402, setLastX402] = useState<string | null>(null);
  const [named, setNamed] = useState<{ asset: string; symbol: string } | null>(null); // the symbol an example gave a mint
  const [touched, setTouched] = useState(false);
  const [phase, setPhase] = useState<Phase>({ status: "idle" });
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);

  const payer = role === "payer";
  const asset = assetText.trim();
  const tok = tokenOf(asset, tokens);
  const unit = tok?.symbol ?? (named && named.asset === asset ? named.symbol : "units");
  const amountNum = Number(amountText.trim());
  const maxNum = Number(maxText.trim());

  const errors: Partial<Record<"asset" | "amount" | "payTo" | "max" | "x402", string>> = {};
  if (payer && maxText.trim() && (!Number.isFinite(maxNum) || maxNum < 0)) errors.max = "Enter a number of USD, or leave it empty.";
  if (mode === "form") {
    if (!asset) errors.asset = "Paste the mint of the token, or pick one.";
    else if (!isAddressLike(asset) && !tok) errors.asset = `Paste a Solana mint address, or one of ${tokens.filter((t) => !t.devnet).map((t) => t.symbol).join(", ")}.`;
    if (!WHOLE.test(amountText.trim()) || !(amountNum > 0)) errors.amount = "Enter an amount above 0.";
    if (payer && payToText.trim() && !isAddressLike(payToText.trim())) errors.payTo = "That is not a Solana address.";
  } else {
    const t = x402Text.trim();
    if (!t) errors.x402 = "Paste the body of the 402 response.";
    else {
      try {
        JSON.parse(t);
      } catch {
        errors.x402 = "That is not valid JSON. Paste the 402 response body as it came.";
      }
    }
  }
  const valid = Object.keys(errors).length === 0;
  const maxUsd = payer && maxText.trim() ? maxNum : null;

  async function send(body: Record<string, unknown>) {
    setPhase({ status: "loading" });
    try {
      const res = await fetch("/api/pay", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const out = (await res.json().catch(() => null)) as (PayResponse & { error?: string; notes?: string[] }) | null;
      if (!res.ok || !out || typeof out.error === "string") {
        setPhase({ status: "error", message: out?.error ?? `The check failed (HTTP ${res.status}).`, notes: Array.isArray(out?.notes) ? out.notes : [] });
        return false;
      }
      setPhase({ status: "done", result: out });
      return true;
    } catch {
      setPhase({ status: "error", message: "Could not reach the Undertow server.", notes: [] });
      return false;
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (!valid) return;
    if (mode === "x402") {
      const t = x402Text.trim();
      setLastX402(t);
      await send({ x402: t, maxUsd, role, index: 0 });
      return;
    }
    const devnet = tok?.devnet === true;
    // An untouched example carries its atomic amount, so the server needs no decimals lookup for it.
    const ex = examples.find((x) => x.asset === asset && x.amountWhole === amountText.trim());
    const ok = await send({
      asset,
      ...(ex ? { amount: ex.amount } : { amountWhole: amountText.trim() }),
      payTo: payer && payToText.trim() ? payToText.trim() : null,
      maxUsd,
      role,
      network: devnet ? "solana-devnet" : (ex?.network ?? "solana"),
    });
    if (ok) {
      const qs = new URLSearchParams({ asset, amount: amountText.trim() });
      if (payer && payToText.trim()) qs.set("to", payToText.trim());
      if (maxUsd !== null) qs.set("max", maxText.trim());
      if (!payer) qs.set("role", "payee");
      window.history.replaceState(null, "", `/pay?${qs.toString()}`);
    }
  }

  function pickOption(index: number) {
    if (lastX402) void send({ x402: lastX402, maxUsd, role, index });
  }

  function fillExample(ex: PayExampleView) {
    setMode("form");
    setRole(ex.role);
    setAssetText(ex.asset);
    setNamed({ asset: ex.asset, symbol: ex.symbol });
    setAmountText(ex.amountWhole);
    setPayToText(ex.payTo ?? "");
    setMaxText(ex.maxUsd !== null ? String(ex.maxUsd) : "");
    setTouched(false);
    setPhase({ status: "idle" });
  }

  const body: Record<string, unknown> = { asset: asset || "USDC", amountWhole: WHOLE.test(amountText.trim()) && amountNum > 0 ? amountText.trim() : "0.4" };
  if (payer && isAddressLike(payToText.trim())) body.payTo = payToText.trim();
  if (maxUsd !== null && Number.isFinite(maxUsd)) body.maxUsd = maxUsd;
  if (!payer) body.role = "payee";
  const payload = JSON.stringify(body, null, 2).replace(/\n/g, "\n  ");
  const curl = `curl -s -X POST ${origin || "http://localhost:3000"}/api/pay \\\n  -H 'content-type: application/json' \\\n  -d '${payload}'`;
  const busy = phase.status === "loading";

  return (
    <div className="guard-grid">
      <div className="guard-main">
        <section className="pay-examples" aria-labelledby="pay-ex-h">
          <p className="eyebrow" id="pay-ex-h">
            Try an example
          </p>
          <div className="pay-ex-list">
            {examples.map((ex) => (
              <button key={ex.id} type="button" className="pay-ex" onClick={() => fillExample(ex)} disabled={busy}>
                <strong>{EXAMPLE_TITLE[ex.id] ?? ex.symbol}</strong>
                <span>{ex.label}</span>
                <em>{ex.role === "payer" ? "You pay" : "You are paid"}</em>
              </button>
            ))}
          </div>
        </section>

        <form className="card guard-form pay-form" onSubmit={submit} noValidate>
          <div className="pay-seg" role="group" aria-label="How to give the payment">
            <button type="button" aria-pressed={mode === "form"} onClick={() => setMode("form")}>
              Fill it in
            </button>
            <button type="button" aria-pressed={mode === "x402"} onClick={() => setMode("x402")}>
              Paste a 402
            </button>
          </div>

          <fieldset className="pay-role">
            <legend>You are</legend>
            <label className={payer ? "is-on" : ""}>
              <input type="radio" name="pay-role" value="payer" checked={payer} onChange={() => setRole("payer")} />
              I&apos;m paying
            </label>
            <label className={!payer ? "is-on" : ""}>
              <input type="radio" name="pay-role" value="payee" checked={!payer} onChange={() => setRole("payee")} />
              I&apos;m being paid
            </label>
          </fieldset>

          {mode === "x402" ? (
            <div className="field">
              <label htmlFor="p-402">The 402 response body</label>
              <textarea
                id="p-402"
                className="input mono pay-402"
                value={x402Text}
                onChange={(e) => setX402Text(e.target.value)}
                rows={9}
                spellCheck={false}
                autoComplete="off"
                placeholder={'{\n  "x402Version": 2,\n  "accepts": [{ "scheme": "exact", "network": "solana:…", "amount": "400000", "asset": "<mint>", "payTo": "<address>" }]\n}'}
                aria-invalid={touched && !!errors.x402}
                aria-describedby="p-402-help"
              />
              <div className="field-help" id="p-402-help">
                <span className="small muted">v1 and v2 bodies both work, or one payment requirement on its own. Only Solana options are checked.</span>
                <button type="button" className="linkbtn" onClick={() => setX402Text(sample402(examples[0]))}>
                  Fill in a sample 402
                </button>
                {touched && errors.x402 && <span className="field-err">{errors.x402}</span>}
              </div>
            </div>
          ) : (
            <>
              <div className="field">
                <label htmlFor="p-asset">Token {payer ? "you pay in" : "you are paid in"}</label>
                <input
                  id="p-asset"
                  className="input mono"
                  value={assetText}
                  onChange={(e) => setAssetText(e.target.value)}
                  placeholder="Mint address, or USDC"
                  spellCheck={false}
                  autoComplete="off"
                  autoCapitalize="off"
                  aria-invalid={touched && !!errors.asset}
                  aria-describedby="p-asset-help"
                />
                <div className="field-help" id="p-asset-help">
                  <span className="picks">
                    {tokens.map((t) => (
                      <button key={t.mint} type="button" className={`pick ${tok?.mint === t.mint ? "is-on" : ""}`} aria-pressed={tok?.mint === t.mint} onClick={() => setAssetText(t.mint)}>
                        {t.devnet ? `${t.symbol} devnet` : t.symbol}
                      </button>
                    ))}
                  </span>
                  {touched && errors.asset ? (
                    <span className="field-err">{errors.asset}</span>
                  ) : (
                    <span className="small muted pay-hint">
                      {tok
                        ? `${tok.name}: ${tok.issuer} ${short(tok.mint)}, ${tok.decimals} decimals.`
                        : asset && isAddressLike(asset)
                          ? "Not a known payment token: Coingecko gives its decimals, price and trading."
                          : "Any SPL mint works."}
                    </span>
                  )}
                </div>
              </div>

              <div className="field-row">
                <div className="field">
                  <label htmlFor="p-amt">Amount</label>
                  <div className="input-suffix">
                    <input id="p-amt" className="input mono" inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} placeholder="0.4" aria-invalid={touched && !!errors.amount} />
                    <span>{unit}</span>
                  </div>
                  {touched && errors.amount && <span className="field-err">{errors.amount}</span>}
                </div>
                {payer && (
                  <div className="field">
                    <label htmlFor="p-max">Your limit (optional)</label>
                    <div className="input-suffix">
                      <input id="p-max" className="input mono" inputMode="decimal" value={maxText} onChange={(e) => setMaxText(e.target.value)} placeholder="1" aria-invalid={touched && !!errors.max} />
                      <span>USD</span>
                    </div>
                    {touched && errors.max && <span className="field-err">{errors.max}</span>}
                  </div>
                )}
              </div>

              {payer && (
                <div className="field">
                  <label htmlFor="p-to">Pay to (optional)</label>
                  <input
                    id="p-to"
                    className="input mono"
                    value={payToText}
                    onChange={(e) => setPayToText(e.target.value)}
                    placeholder="The payTo address in the 402"
                    spellCheck={false}
                    autoComplete="off"
                    autoCapitalize="off"
                    aria-invalid={touched && !!errors.payTo}
                    aria-describedby="p-to-help"
                  />
                  <div className="field-help" id="p-to-help">
                    {touched && errors.payTo ? <span className="field-err">{errors.payTo}</span> : <span className="small muted">With an address, Undertow also checks who receives the money.</span>}
                  </div>
                </div>
              )}
            </>
          )}

          {mode === "x402" && payer && (
            <div className="field">
              <label htmlFor="p-max-402">Your limit (optional)</label>
              <div className="input-suffix">
                <input id="p-max-402" className="input mono" inputMode="decimal" value={maxText} onChange={(e) => setMaxText(e.target.value)} placeholder="1" aria-invalid={touched && !!errors.max} />
                <span>USD</span>
              </div>
              {touched && errors.max && <span className="field-err">{errors.max}</span>}
            </div>
          )}

          <button type="submit" className="btn btn--primary btn--wide" disabled={busy}>
            {busy ? (
              <>
                <Spinner size={15} /> Checking the payment
              </>
            ) : (
              "Check this payment"
            )}
          </button>
          <p className="guard-never">Undertow only checks. It never holds keys, signs or pays.</p>
        </form>

        {phase.status === "loading" && (
          <div className="card guard-wait" role="status">
            <Spinner size={16} />
            <div>
              <strong>Checking the payment</strong>
              <span>
                Reading the token and its price from Coingecko, asking Jupiter what it sells for, checking who trades it and who receives the money. This takes up to 40 s.
              </span>
            </div>
          </div>
        )}
        {phase.status === "error" && (
          <div className="card fail-card" role="alert">
            <h2>The payment could not be checked</h2>
            <p className="fail-msg">{phase.message}</p>
            {phase.notes.length > 0 && (
              <ul className="notes">
                {phase.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        {phase.status === "done" && <PayResult r={phase.result} busy={busy} onPickOption={pickOption} />}
      </div>

      <aside className="guard-side" aria-label="Use the payment check from an agent">
        <div className="card">
          <p className="eyebrow">For agents</p>
          <h2 className="side-h">Call it before you pay</h2>
          <p className="muted small">The same check as this form, as one request. It answers pay, escrow or block, with the rule and the receipts behind every reason.</p>
          <CodeLine code={curl} label="curl request" />
          <p className="small pay-side-line">
            Or send the 402 itself: <code>{'{"x402": <402 body>, "maxUsd": 1}'}</code>
          </p>
          <p className="side-sub">MCP tool</p>
          <p className="small">
            <code>undertow_check_payment</code> with <code>x402</code>, or <code>asset</code>, <code>amount</code> or <code>amountWhole</code>, <code>payTo</code>, <code>maxUsd</code> and{" "}
            <code>role</code>.
          </p>
          <CodeLine code="claude mcp add undertow -- npm run -s --prefix /path/to/undertow mcp" label="MCP command" />
          <p className="side-sub">Terminal</p>
          <CodeLine code="npm run cli -- pay USDC 0.4 --to <address> --max-usd 1" label="CLI command" />
          <p className="side-sub">Then Tessera</p>
          <p className="small muted">
            Undertow checks before the money moves. When the answer is escrow, Tessera holds the payment on Solana until the work is delivered.
          </p>
        </div>
      </aside>
    </div>
  );
}
