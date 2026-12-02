"use client";

// "Check my wallet": connect a Solana wallet through the Wallet Standard (read-only: it only asks for
// the address) or paste any address, then check the long-tail tokens it holds.

import Link from "next/link";
import { getWallets } from "@wallet-standard/app";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { pct, short, usd } from "@/engine/format";
import type { WalletCheck as WalletCheckResult } from "@/engine/portfolio";
import { amount, isAddressLike, plural } from "@/lib/ui";
import { Addr, Attribution, DataBadge, OwnNote, VerdictChip, type ChipLevel } from "@/components/ui/bits";
import { IconArrow, IconWallet, Spinner } from "@/components/ui/icons";

type StdWallet = ReturnType<ReturnType<typeof getWallets>["get"]>[number];
type ConnectFeature = { connect: (input?: { silent?: boolean }) => Promise<{ accounts: ReadonlyArray<{ address: string; chains: ReadonlyArray<string> }> }> };
type DisconnectFeature = { disconnect: () => Promise<void> };

const isSolanaConnectable = (w: StdWallet) => "standard:connect" in w.features && w.chains.some((c) => c.startsWith("solana:"));

type Phase =
  | { status: "idle" }
  | { status: "loading"; address: string }
  | { status: "done"; address: string; data: WalletCheckResult }
  | { status: "error"; address: string; message: string };

export function WalletCheck({ initialAddress }: { initialAddress?: string }) {
  const [wallets, setWallets] = useState<StdWallet[]>([]);
  const [detected, setDetected] = useState(false);
  const [connecting, setConnecting] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [connected, setConnected] = useState<{ wallet: StdWallet; address: string } | null>(null);
  const [input, setInput] = useState(initialAddress ?? "");
  const [phase, setPhase] = useState<Phase>({ status: "idle" });
  const ran = useRef(false);

  useEffect(() => {
    const api = getWallets();
    const update = () => setWallets(api.get().filter(isSolanaConnectable));
    update();
    setDetected(true);
    const offReg = api.on("register", update);
    const offUnreg = api.on("unregister", update);
    return () => {
      offReg();
      offUnreg();
    };
  }, []);

  const check = useCallback(async (address: string) => {
    setPhase({ status: "loading", address });
    try {
      const res = await fetch(`/api/wallet?address=${encodeURIComponent(address)}`, { headers: { accept: "application/json" } });
      const body = (await res.json().catch(() => null)) as (WalletCheckResult & { error?: string }) | null;
      if (!res.ok || !body || typeof body.error === "string") {
        setPhase({ status: "error", address, message: body?.error ?? `The check failed (HTTP ${res.status}).` });
        return;
      }
      setPhase({ status: "done", address, data: body });
    } catch {
      setPhase({ status: "error", address, message: "Could not reach the Undertow server." });
    }
  }, []);

  // A link like /wallet?address=... checks that address once on arrival.
  useEffect(() => {
    if (ran.current || !initialAddress || !isAddressLike(initialAddress)) return;
    ran.current = true;
    const t = window.setTimeout(() => void check(initialAddress), 40);
    return () => {
      window.clearTimeout(t);
      ran.current = false;
    };
  }, [initialAddress, check]);

  async function connect(w: StdWallet) {
    setConnectError(null);
    setConnecting(w.name);
    try {
      const feature = w.features["standard:connect"] as ConnectFeature | undefined;
      if (!feature) throw new Error("This wallet cannot connect.");
      const { accounts } = await feature.connect();
      const acct = accounts.find((a) => a.chains?.some((c) => c.startsWith("solana:"))) ?? accounts[0];
      if (!acct?.address) throw new Error("The wallet shared no account.");
      setConnected({ wallet: w, address: acct.address });
      setInput(acct.address);
      void check(acct.address);
    } catch (e) {
      setConnectError((e as Error)?.message || "The wallet did not connect.");
    } finally {
      setConnecting(null);
    }
  }

  async function disconnect() {
    const w = connected?.wallet;
    setConnected(null);
    const feature = w?.features["standard:disconnect"] as DisconnectFeature | undefined;
    try {
      await feature?.disconnect();
    } catch {
      /* the wallet keeps its own state */
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const a = input.trim();
    if (!isAddressLike(a)) {
      setPhase({ status: "error", address: a, message: "That is not a Solana address." });
      return;
    }
    void check(a);
  }

  const busy = phase.status === "loading";
  return (
    <>
      <div className="wallet-in">
        <section className="card" aria-labelledby="connect-h">
          <p className="eyebrow" id="connect-h">
            Connect
          </p>
          {connected ? (
            <div className="connected">
              {/* Wallet icons are data URIs supplied by the wallet itself. */}
              <img src={connected.wallet.icon} alt="" width={28} height={28} />
              <div>
                <strong>{connected.wallet.name}</strong>
                <span className="mono">{short(connected.address, 6)}</span>
              </div>
              <button type="button" className="btn btn--sm btn--ghost" onClick={disconnect}>
                Disconnect
              </button>
            </div>
          ) : wallets.length > 0 ? (
            <div className="wallet-list">
              {wallets.map((w) => (
                <button key={w.name} type="button" className="btn wallet-btn" onClick={() => connect(w)} disabled={connecting !== null || busy}>
                  <img src={w.icon} alt="" width={20} height={20} />
                  {connecting === w.name ? "Waiting for the wallet" : `Connect ${w.name}`}
                </button>
              ))}
            </div>
          ) : (
            <p className="muted">
              {detected ? "No Solana wallet extension was found in this browser. Paste an address instead." : "Looking for wallet extensions."}
            </p>
          )}
          {connectError && <p className="field-err">{connectError}</p>}
          <p className="small muted connect-note">
            <IconWallet size={14} /> Read-only: Undertow asks your wallet for its address and never asks it to sign anything.
          </p>
        </section>

        <section className="card" aria-labelledby="paste-h">
          <p className="eyebrow" id="paste-h">
            Or paste any address
          </p>
          <form className="search search--compact" onSubmit={submit}>
            <label htmlFor="w-addr" className="sr-only">
              Solana wallet address
            </label>
            <input id="w-addr" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Solana wallet address" spellCheck={false} autoComplete="off" autoCapitalize="off" />
            <button className="btn btn--primary" type="submit" disabled={busy}>
              Check
            </button>
          </form>
        </section>
      </div>

      {phase.status === "loading" && (
        <div className="card guard-wait" role="status">
          <Spinner size={16} />
          <div>
            <strong>Checking {short(phase.address, 6)}</strong>
            <span>Reading the holdings from Coingecko, then checking who trades each long-tail token. This can take up to 40 s.</span>
          </div>
        </div>
      )}
      {phase.status === "error" && (
        <div className="card fail-card" role="alert">
          <h2>The wallet could not be checked</h2>
          <p className="fail-msg">{phase.message}</p>
        </div>
      )}
      {phase.status === "done" && <Holdings data={phase.data} />}
    </>
  );
}

function Holdings({ data }: { data: WalletCheckResult }) {
  const rows = data.holdings;
  return (
    <section className="block" aria-labelledby="holdings-h">
      <div className="shead">
        <div className="shead-main">
          <p className="eyebrow">Holdings</p>
          <h2 id="holdings-h">
            <Addr a={data.address} n={6} />
          </h2>
          <p className="shead-sub">
            {plural(rows.length, "token")} worth {usd(data.totalValueUsd)} · {plural(data.checked, "long-tail token")} checked
          </p>
        </div>
        <div className="shead-aside">
          <DataBadge mode={data.dataMode} recordedAt={data.recordedAt ?? null} />
        </div>
      </div>
      {rows.length === 0 ? (
        <div className="card empty">Coingecko lists no Solana tokens worth $1 or more in this wallet.</div>
      ) : (
        <div className="table-wrap">
          <table className="tbl tbl--holdings">
            <thead>
              <tr>
                <th scope="col">Token</th>
                <th scope="col" className="num">
                  Balance
                </th>
                <th scope="col" className="num">
                  Value
                </th>
                <th scope="col">Verdict</th>
                <th scope="col" className="num">
                  Real volume
                </th>
                <th scope="col">Top finding</th>
                <th scope="col">
                  <span className="sr-only">Report</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((h) => {
                const level: ChipLevel = !h.longTail ? "major" : h.verdict ?? (h.error ? "error" : "unchecked");
                const label = !h.longTail ? "Major" : h.verdictLabel ?? (h.error ? "Error" : "Not checked");
                return (
                  <tr key={h.mint}>
                    <td className="hold-tok">
                      <span className="tok">
                        <b>{h.symbol}</b>
                        <span>{h.name}</span>
                      </span>
                    </td>
                    <td className="num hold-bal" data-label="Balance">
                      {amount(h.balance)}
                    </td>
                    <td className="num hold-val" data-label="Value">
                      {usd(h.valueUsd)}
                    </td>
                    <td className="hold-verdict">
                      <VerdictChip level={level} label={label} size="sm" />
                    </td>
                    <td className="num hold-real" data-label="Real volume">
                      {h.realShare === null ? "n/a" : pct(h.realShare)}
                    </td>
                    <td className="finding-cell">
                      {h.topFinding ?? (
                        <span className="muted">
                          {h.error ?? (!h.longTail ? "Major token, not checked" : h.verdict ? "No warning findings" : "Not checked: only the largest long-tail holdings are checked")}
                        </span>
                      )}
                    </td>
                    <td className="hold-link">
                      {h.longTail && (
                        <Link className="row-link" href={`/t/${h.mint}`} aria-label={`Full report for ${h.symbol}`}>
                          Report <IconArrow size={12} />
                        </Link>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="block-foot">
        <OwnNote>Verdicts are Undertow&apos;s own rules, not Coingecko fields. &ldquo;Major&rdquo; tokens are not checked.</OwnNote>
        <Attribution />
      </div>
    </section>
  );
}
