// Solana JSON-RPC: the second source. Coingecko says a trade happened; Solana itself confirms it.
// Also traces brand-new wallets back to the wallet that first funded them.

import { RULES, type EngineConfig } from "./config";
import type { ReceiptCheck, TradeRow, WalletTrace } from "./types";
import { pause, Run } from "./run";

const B58 = /^[1-9A-HJ-NP-Za-km-z]+$/;
export function isAddress(s: string): boolean {
  return s.length >= 32 && s.length <= 44 && B58.test(s);
}
export function isSignature(s: string): boolean {
  return s.length >= 64 && s.length <= 90 && B58.test(s);
}

/** Transactions already read live, by RPC and signature (see SolanaRpc.getTransaction). */
const seenTx = new Map<string, unknown>();
const SEEN_TX_MAX = 300;

/**
 * How long each try waits. A healthy endpoint answers in well under a second. The public one, asked from a
 * hosted server's shared address, was seen on 15 Dec 2026 to refuse (429) or to say nothing at all.
 */
const WAIT_MS = [3_000, 4_000, 4_000];
/** An endpoint that says nothing is asked twice in all, a busy one three times: waiting longer for silence has not helped. */
const triesFor = (status: number) => (status === 0 ? 2 : WAIT_MS.length);
/** Silent for this long, and the second endpoint is asked as well, for up to BACKUP_WAIT_MS. */
const SLOW_MS = 1_200;
const BACKUP_WAIT_MS = 5_000;

/** No answer, a rate limit, a block or a server error: ask elsewhere, or again. */
const refused = (status: number) => status === 0 || status === 403 || status === 429 || status >= 500;

/**
 * Whether the second endpoint's answer can be used. A transaction is the same whoever returns it. A wallet's
 * history is not: that endpoint keeps only the last days of it, so a short list proves nothing, while a full
 * page does say "at least this many" and is the latest there is. An empty answer is never used.
 */
function standsIn(method: string, params: unknown[], result: unknown): boolean {
  if (method === "getTransaction") return Boolean(result);
  if (method !== "getSignaturesForAddress") return false;
  return Array.isArray(result) && result.length >= ((params[1] as { limit?: number } | undefined)?.limit ?? 1000);
}

export class SolanaRpc {
  constructor(
    private cfg: EngineConfig,
    private run: Run,
  ) {}

  /** One request to one endpoint. Status 0 means no answer: a network error, a timeout or a cancelled run. */
  private async ask(url: string, method: string, params: unknown[], waitMs: number, answered?: AbortSignal): Promise<{ status: number; body: any }> {
    const stop = this.run.signal;
    if (stop?.aborted || answered?.aborted) return { status: 0, body: null };
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), waitMs);
    const cancel = () => ctl.abort();
    stop?.addEventListener("abort", cancel, { once: true });
    answered?.addEventListener("abort", cancel, { once: true });
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: ctl.signal,
        cache: "no-store",
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    } catch {
      return { status: 0, body: null };
    } finally {
      clearTimeout(timer);
      stop?.removeEventListener("abort", cancel);
      answered?.removeEventListener("abort", cancel);
    }
  }

  /** The first endpoint, and the second one too when the first refuses or is slow. The first usable answer wins. */
  private async askBoth(backup: string, method: string, params: unknown[]): Promise<{ status: number; body: any; second: boolean }> {
    const answered = new AbortController();
    const first = this.ask(this.cfg.rpcUrl, method, params, WAIT_MS[0]!, answered.signal);
    const early = await Promise.race([first, pause(SLOW_MS, this.run.signal).then(() => null)]);
    if (early && !refused(early.status)) return { ...early, second: false };
    const other = this.ask(backup, method, params, BACKUP_WAIT_MS, answered.signal);
    const won = await Promise.any([
      first.then((a) => (refused(a.status) ? Promise.reject(a) : { ...a, second: false })),
      other.then((b) => (b.status === 200 && standsIn(method, params, b.body?.result) ? { ...b, second: true } : Promise.reject(b))),
    ]).catch(() => null);
    answered.abort(); // the other request, if it is still open
    return won ?? { ...(await first), second: false };
  }

  async call<T = any>(method: string, params: unknown[]): Promise<{ result: T | null; callId: string; error?: string }> {
    const id = this.run.nextId("solana-rpc");
    if (this.cfg.mode === "replay") {
      const c = this.run.addCall({ id, service: "solana-rpc", path: method, status: 0, ms: 0, source: "replay" });
      return { result: null, callId: c.id, error: "not checked in replay mode" };
    }
    const stop = this.run.signal;
    let attempt = 0;
    for (;;) {
      attempt++;
      const t0 = Date.now();
      if (stop?.aborted) {
        // The run's caller gave up: no new request, and none of the retries.
        const c = this.run.addCall({ id, service: "solana-rpc", path: method, status: 0, ms: 0, source: "live" });
        return { result: null, callId: c.id, error: "stopped: the check was cancelled" };
      }
      // On the first try a second public endpoint backs up the first: one that hangs would otherwise hold
      // the whole check until it times out.
      const backup = attempt === 1 ? this.cfg.rpcBackupUrl : null;
      const { status, body, second } = backup ? await this.askBoth(backup, method, params) : { ...(await this.ask(this.cfg.rpcUrl, method, params, WAIT_MS[attempt - 1]!)), second: false };
      if (refused(status) && status !== 403 && attempt < triesFor(status) && !stop?.aborted) {
        await pause(status === 0 ? 300 : attempt * 1500, stop);
        continue;
      }
      const c = this.run.addCall({ id, service: "solana-rpc", path: second ? `${method} (second public endpoint)` : method, status, ms: Date.now() - t0, source: "live" });
      if (status !== 200 || !body) return { result: null, callId: c.id, error: status === 429 ? "rate limited" : status === 0 ? "no answer" : `HTTP ${status}` };
      if (body.error) return { result: null, callId: c.id, error: String(body.error.message ?? "rpc error") };
      return { result: body.result as T, callId: c.id };
    }
  }

  /**
   * A transaction that is on chain does not change, so one this process has already read is
   * answered from memory: a buyer checking the same delivery twice, or two visitors checking one
   * example, do not spend the RPC's rate limit again (the public endpoint answers 429 quickly).
   * Only transactions found live are kept; the call is still logged, marked as read earlier.
   */
  async getTransaction(sig: string): Promise<{ result: any | null; callId: string; error?: string }> {
    const key = `${this.cfg.rpcUrl}|${sig}`;
    const kept = this.cfg.mode !== "replay" ? seenTx.get(key) : undefined;
    if (kept !== undefined) {
      const c = this.run.addCall({ id: this.run.nextId("solana-rpc"), service: "solana-rpc", path: "getTransaction (read earlier)", status: 200, ms: 0, source: "live" });
      return { result: kept, callId: c.id };
    }
    const r = await this.call<any>("getTransaction", [
      sig,
      { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" },
    ]);
    if (r.result && this.cfg.mode !== "replay") {
      if (seenTx.size >= SEEN_TX_MAX) seenTx.delete(seenTx.keys().next().value!);
      seenTx.set(key, r.result);
    }
    return r;
  }

  getSignatures(address: string, limit = 1000) {
    return this.call<Array<{ signature: string; blockTime: number | null; err: unknown }>>("getSignaturesForAddress", [
      address,
      { limit },
    ]);
  }
}

/** Change in each owner's balance of `mint` during the transaction. */
function tokenDeltas(tx: any, mint: string): Map<string, number> {
  const out = new Map<string, number>();
  const add = (list: any[], sign: 1 | -1) => {
    for (const b of list ?? []) {
      if (b?.mint !== mint || !b.owner) continue;
      const v = parseFloat(b.uiTokenAmount?.uiAmountString ?? "0") || 0;
      out.set(b.owner, (out.get(b.owner) ?? 0) + sign * v);
    }
  };
  add(tx?.meta?.postTokenBalances, 1);
  add(tx?.meta?.preTokenBalances, -1);
  return out;
}

function signers(tx: any): string[] {
  const keys = (tx?.transaction?.message?.accountKeys ?? []) as any[];
  return keys.filter((k) => (typeof k === "object" ? k.signer : false)).map((k) => (typeof k === "object" ? k.pubkey : k));
}

/**
 * Check Coingecko trade rows against Solana mainnet. For each chosen transaction: does it exist and
 * succeed, did the reported wallet sign it, does the block time match, and did the wallet's balance
 * of the token change by the amount Coingecko reports (summed over every row of that tx and wallet)?
 */
export async function verifyReceipts(
  rpc: SolanaRpc,
  mint: string,
  chosen: TradeRow[],
  allTrades: TradeRow[],
): Promise<ReceiptCheck[]> {
  const unique: TradeRow[] = [];
  const seen = new Set<string>();
  for (const t of chosen) {
    const k = `${t.tx}|${t.wallet}`;
    if (!seen.has(k)) {
      seen.add(k);
      unique.push(t);
    }
  }
  const checks = await Promise.all(
    unique.map(async (t): Promise<ReceiptCheck> => {
      const rows = allTrades.filter((r) => r.tx === t.tx && r.wallet === t.wallet);
      const expected = rows.reduce((s, r) => s + (r.side === "buy" ? r.tokenAmount : -r.tokenAmount), 0);
      // Tolerance is 0.5% of everything the wallet moved in this transaction, so an arbitrage
      // that buys and sells (net near zero) can keep a small leftover and still match.
      const gross = rows.reduce((s, r) => s + Math.abs(r.tokenAmount), 0);
      const { result, callId, error } = await rpc.getTransaction(t.tx);
      if (!result) {
        return {
          tx: t.tx,
          wallet: t.wallet,
          side: t.side,
          status: "unavailable",
          checks: { found: false, succeeded: null, signer: null, time: null, amount: null },
          expectedTokenDelta: expected,
          chainTokenDelta: null,
          chainBlockTime: null,
          callId,
          note: error ?? "transaction not returned by the RPC node",
        };
      }
      const succeeded = result.meta ? result.meta.err === null : null;
      const signer = signers(result).includes(t.wallet);
      const time = typeof result.blockTime === "number" ? Math.abs(result.blockTime - t.ts) <= RULES.receiptTimeSec : null;
      const deltas = tokenDeltas(result, mint);
      const tol = Math.max(1e-6, gross * RULES.receiptAmountTolerance);
      const close = (d: number) => Math.abs(d - expected) <= tol;
      const own = deltas.get(t.wallet) ?? 0;
      // The sender usually receives the tokens, but routers and trading bots can credit another owner.
      let creditedTo: string | null = null;
      if (!close(own)) for (const [owner, d] of deltas) if (owner !== t.wallet && close(d)) creditedTo = owner;
      const delta = creditedTo ? deltas.get(creditedTo)! : own;
      const amount = close(own) || creditedTo !== null;
      const ok = succeeded !== false && signer && time !== false && amount;
      const problems: string[] = [];
      if (succeeded === false) problems.push("transaction failed on chain");
      if (!signer) problems.push("wallet did not sign it");
      if (time === false) problems.push("block time differs");
      if (!amount) problems.push(`no balance on chain changed by the reported ${Math.abs(expected).toPrecision(6)} tokens`);
      const parts: string[] = [];
      if (ok) {
        parts.push("signer, time and token amount match");
        const flip = rows.some((r) => r.side === "buy") && rows.some((r) => r.side === "sell") && Math.abs(expected) <= tol;
        if (flip) parts.push(`a buy and a sell of ${rows.find((r) => r.side === "buy")!.tokenAmount.toPrecision(4)} tokens in one transaction: net zero on Coingecko and on Solana`);
        else if (rows.length > 1) parts.push(`net of ${rows.length} swaps in this transaction`);
        if (creditedTo) parts.push(`tokens moved for ${creditedTo.slice(0, 4)}…${creditedTo.slice(-4)}, not the sender`);
      }
      return {
        tx: t.tx,
        wallet: t.wallet,
        side: t.side,
        status: ok ? "match" : "mismatch",
        checks: { found: true, succeeded, signer, time, amount },
        expectedTokenDelta: expected,
        chainTokenDelta: delta,
        chainBlockTime: typeof result.blockTime === "number" ? result.blockTime : null,
        callId,
        note: ok ? parts.join("; ") : problems.join("; "),
      };
    }),
  );
  return checks;
}

/**
 * For a wallet with fewer than 1,000 transactions, find its first transaction and who funded it.
 * Busy wallets are reported as "more than 1,000 transactions" without paging further.
 */
export async function traceWallet(rpc: SolanaRpc, address: string): Promise<WalletTrace> {
  const sigs = await rpc.getSignatures(address, 1000);
  const callIds = [sigs.callId];
  if (!sigs.result) return { firstSeenAt: null, signaturesSeen: 0, moreThanLimit: false, funder: null, callIds, error: sigs.error };
  const list = sigs.result;
  if (list.length >= 1000) return { firstSeenAt: null, signaturesSeen: list.length, moreThanLimit: true, funder: null, callIds };
  const oldest = list[list.length - 1];
  const firstSeenAt = oldest?.blockTime ? new Date(oldest.blockTime * 1000).toISOString() : null;
  let funder: string | null = null;
  if (oldest) {
    const tx = await rpc.getTransaction(oldest.signature);
    callIds.push(tx.callId);
    const ixs: any[] = [
      ...((tx.result?.transaction?.message?.instructions as any[]) ?? []),
      ...(((tx.result?.meta?.innerInstructions as any[]) ?? []).flatMap((ii: any) => ii.instructions ?? [])),
    ];
    for (const ix of ixs) {
      const p = ix?.parsed;
      if (ix?.program === "system" && p && (p.type === "transfer" || p.type === "createAccount" || p.type === "transferWithSeed")) {
        const dest = p.info?.destination ?? p.info?.newAccount;
        if (dest === address && p.info?.source) {
          funder = p.info.source;
          break;
        }
      }
    }
  }
  return { firstSeenAt, signaturesSeen: list.length, moreThanLimit: false, funder, callIds };
}
