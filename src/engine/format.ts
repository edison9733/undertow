// Formatting shared by the engine, the web app and the CLI, so a number reads the same everywhere.

export function usd(n: number | null | undefined, opts: { exact?: boolean } = {}): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "n/a";
  const sign = n < 0 ? "-" : "";
  const a = Math.abs(n);
  if (opts.exact || a < 1000) {
    if (a === 0) return "$0";
    if (a < 0.01) return `${sign}<$0.01`;
    if (a < 10) return `${sign}$${a.toFixed(2)}`;
    return `${sign}$${Math.round(a).toLocaleString("en-US")}`;
  }
  if (a < 1e6) return `${sign}$${trim(a / 1e3)}K`;
  if (a < 1e9) return `${sign}$${trim(a / 1e6)}M`;
  return `${sign}$${trim(a / 1e9)}B`;
}

function trim(x: number): string {
  const s = x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2);
  return s.replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1");
}

/** Price of one token: keeps significant digits for tiny prices. */
export function price(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "n/a";
  if (n >= 1) return `$${n.toLocaleString("en-US", { maximumFractionDigits: 4 })}`;
  if (n === 0) return "$0";
  return `$${n.toPrecision(3)}`;
}

export function pct(share: number | null | undefined, digits = 0): string {
  if (share === null || share === undefined || !Number.isFinite(share)) return "n/a";
  const v = share * 100;
  if (v > 0 && v < 1 && digits === 0) return "<1%";
  return `${v.toFixed(digits)}%`;
}

/** A percentage that is already 0..100 (as Coingecko returns holder shares). */
export function pct100(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "n/a";
  return `${v.toFixed(digits).replace(/\.0$/, "")}%`;
}

export function count(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "n/a";
  return Math.round(n).toLocaleString("en-US");
}

export function duration(minutes: number): string {
  if (!Number.isFinite(minutes)) return "n/a";
  if (minutes < 1) return `${Math.max(1, Math.round(minutes * 60))} s`;
  if (minutes < 90) return `${Math.round(minutes)} min`;
  const h = minutes / 60;
  if (h < 48) return `${trim(h)} h`;
  return `${trim(h / 24)} days`;
}

export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "n/a";
  const mins = (now - Date.parse(iso)) / 60000;
  if (!Number.isFinite(mins)) return "n/a";
  if (mins < 1) return "just now";
  return `${duration(mins)} ago`;
}

export function short(addr: string, n = 4): string {
  if (!addr) return "";
  return addr.length <= n * 2 + 1 ? addr : `${addr.slice(0, n)}…${addr.slice(-n)}`;
}

/** "2 Dec 2026", in UTC. */
export function utcDay(at: string | number): string {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? "n/a" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export function utcTime(iso: string): string {
  const d = new Date(iso);
  return `${d.toISOString().slice(11, 16)} UTC`;
}

export const solscanTx = (sig: string) => `https://solscan.io/tx/${sig}`;
export const solscanAccount = (a: string) => `https://solscan.io/account/${a}`;
export const solscanToken = (a: string) => `https://solscan.io/token/${a}`;
export const geckoterminalPool = (pool: string) =>
  `https://www.geckoterminal.com/solana/pools/${pool}?utm_source=undertow&utm_medium=referral`;
export const COINGECKO_API_URL = "https://www.coingecko.com/en/api/?utm_source=undertow&utm_medium=referral";

/** Replace {fact_id} slots with the fact's display text. Unknown slots render as "n/a". */
export function renderSlots(text: string, facts: Record<string, { display: string }>): string {
  return text.replace(/\{([a-z0-9_.]+)\}/g, (_, id: string) => facts[id]?.display ?? "n/a");
}

/** Split a slotted text into plain parts and fact parts, for UIs that make facts clickable. */
export function slotParts(text: string): Array<{ text: string } | { fact: string }> {
  const out: Array<{ text: string } | { fact: string }> = [];
  const re = /\{([a-z0-9_.]+)\}/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    out.push({ fact: m[1] ?? "" }); // the pattern's one group is not optional, so every match has it
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}
