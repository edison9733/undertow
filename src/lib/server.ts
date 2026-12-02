// Server-only helpers for the API routes: per-IP rate limits (the Coingecko key is ours to protect,
// and the access terms forbid sharing it), JSON responses, and NDJSON streaming of agent progress.

import "server-only";

type Bucket = { tokens: number; at: number };
const buckets = new Map<string, Bucket>();

/** Token bucket per IP and route: `capacity` requests, refilled evenly over `perMs`. */
export function rateLimit(req: Request, route: string, capacity: number, perMs: number): { ok: true } | { ok: false; retryAfterSec: number } {
  const ip = ((req.headers.get("x-forwarded-for") ?? "").split(",")[0] ?? "").trim() || req.headers.get("x-real-ip") || "local";
  const key = `${route}|${ip}`;
  const now = Date.now();
  const rate = capacity / perMs;
  const b = buckets.get(key) ?? { tokens: capacity, at: now };
  b.tokens = Math.min(capacity, b.tokens + (now - b.at) * rate);
  b.at = now;
  if (b.tokens < 1) {
    buckets.set(key, b);
    return { ok: false, retryAfterSec: Math.ceil((1 - b.tokens) / rate / 1000) };
  }
  b.tokens -= 1;
  buckets.set(key, b);
  if (buckets.size > 5000) buckets.clear();
  return { ok: true };
}

export function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });
}

export function tooMany(retryAfterSec: number) {
  return json({ error: `Too many requests. Try again in ${retryAfterSec} s.` }, 429, { "retry-after": String(retryAfterSec) });
}

/** Stream newline-delimited JSON events while `work` runs. */
export function ndjson(work: (send: (event: unknown) => void) => Promise<void>) {
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: unknown) => {
        try {
          controller.enqueue(enc.encode(JSON.stringify(e) + "\n"));
        } catch {
          /* client went away */
        }
      };
      try {
        await work(send);
      } catch (e) {
        send({ type: "error", message: publicError(e) });
      } finally {
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
  });
  return new Response(stream, {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" },
  });
}

/** Error text that is safe to show: never a key, header or stack. */
export function publicError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  return msg.replace(/CG-[A-Za-z0-9]{10,}/g, "[key]").replace(/sk-ant-[A-Za-z0-9_-]+/g, "[key]").slice(0, 300);
}
