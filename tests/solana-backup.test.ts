// The public Solana endpoint refuses or hangs when it is asked from a shared address. These are the rules for
// when the second endpoint may answer instead: never with less than the first would have known.
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig, type EngineConfig } from "../src/engine/config";
import { Run } from "../src/engine/run";
import { SolanaRpc, traceWallet } from "../src/engine/solana";

const WALLET = `Wxt${"1".repeat(40)}`;
const cfg: EngineConfig = {
  ...loadConfig({} as NodeJS.ProcessEnv),
  mode: "live",
  cgKey: "test-key-not-real",
  rpcUrl: "https://first.invalid",
  rpcBackupUrl: "https://second.invalid",
};
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

type Reply = { status: number; result?: unknown } | "silent";
function endpoints(first: Reply, second: Reply): string[] {
  const asked: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const host = new URL(String(input instanceof Request ? input.url : input)).hostname.split(".")[0]!;
    asked.push(host);
    const r = host === "first" ? first : second;
    if (r === "silent") return new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: r.result ?? null }), { status: r.status });
  }) as typeof fetch;
  return asked;
}
const page = (n: number) => Array.from({ length: n }, (_, i) => ({ signature: `sig${i}`, blockTime: 1_790_000_000 - i, err: null }));

describe("a wallet's history when the first endpoint does not answer", () => {
  it("a full page from the second one is enough to say the wallet has more than that", async () => {
    const asked = endpoints("silent", { status: 200, result: page(1000) });
    const run = new Run();
    const t = await traceWallet(new SolanaRpc(cfg, run), WALLET);
    expect(t).toMatchObject({ moreThanLimit: true, signaturesSeen: 1000, firstSeenAt: null });
    expect(t.error).toBeUndefined();
    expect(asked).toEqual(["first", "second"]);
    expect(run.calls[0]).toMatchObject({ path: "getSignaturesForAddress (second public endpoint)", status: 200 });
  });

  it("a short list from the second one is not: it keeps only recent history, so the wallet would look new", async () => {
    const asked = endpoints({ status: 429 }, { status: 200, result: page(3) });
    const t = await traceWallet(new SolanaRpc(cfg, new Run()), WALLET);
    expect(t).toMatchObject({ firstSeenAt: null, signaturesSeen: 0, moreThanLimit: false, error: "rate limited" });
    expect(asked).toEqual(["first", "second", "first", "first"]);
  }, 15_000);

  it("two silent tries are enough: a quiet wallet's history comes back as not checked within seconds", async () => {
    const asked = endpoints("silent", { status: 200, result: page(3) });
    const t0 = Date.now();
    const t = await traceWallet(new SolanaRpc(cfg, new Run()), WALLET);
    expect(t).toMatchObject({ firstSeenAt: null, signaturesSeen: 0, error: "no answer" });
    expect(asked).toEqual(["first", "second", "first"]);
    expect(Date.now() - t0).toBeLessThan(9_000);
  }, 15_000);

  it("the first endpoint's own short list is the answer, and the second is not asked", async () => {
    const asked = endpoints({ status: 200, result: page(3) }, { status: 200, result: page(1000) });
    const { result } = await new SolanaRpc(cfg, new Run()).getSignatures(WALLET, 1000);
    expect(result).toHaveLength(3);
    expect(asked).toEqual(["first"]);
  });
});
