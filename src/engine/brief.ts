// The brief: three or four plain sentences on top of the report.
// Grounding by construction: the writer (Claude or the fixed template) never types a number. It
// writes {fact_id} slots, and code fills them from the facts. Any digit, "$" or "%" outside a slot,
// or a slot that names no fact, fails validation, and the template is used instead.

import type { EngineConfig } from "./config";
import type { Brief, Report } from "./types";

const SLOT = /\{([a-z0-9_.]+)\}/g;

export function validateSentences(sentences: unknown, facts: Record<string, unknown>): { ok: true; sentences: string[] } | { ok: false; why: string } {
  if (!Array.isArray(sentences) || sentences.length < 1 || sentences.length > 4) return { ok: false, why: "expected 1 to 4 sentences" };
  const out: string[] = [];
  for (const s of sentences) {
    if (typeof s !== "string" || !s.trim()) return { ok: false, why: "empty sentence" };
    if (s.length > 320) return { ok: false, why: "sentence too long" };
    for (const m of s.matchAll(SLOT)) {
      const key = m[1] ?? ""; // SLOT's one group is not optional, so every match has it
      if (!(key in facts)) return { ok: false, why: `unknown fact {${key}}` };
    }
    const bare = s.replace(SLOT, "");
    if (/[0-9]/.test(bare)) return { ok: false, why: "a number was written outside a fact slot" };
    if (/[$%]/.test(bare)) return { ok: false, why: "a $ or % was written outside a fact slot" };
    if (/[{}]/.test(bare)) return { ok: false, why: "malformed slot" };
    out.push(s.trim());
  }
  return { ok: true, sentences: out };
}

export function templateBrief(r: Report): string[] {
  const has = (id: string) => id in r.facts;
  const out: string[] = [];
  if (r.tape.trades === 0) out.push("Nobody traded {token} in the last day, so there is no trade tape to read.");
  else out.push("Of {volume} traded across {window}, {real_share} came from real traders; bots made {bot_share} and round trips {churn_share}.");
  const warn = r.findings.find((f) => f.severity === "high" || f.severity === "medium");
  if (warn) out.push(`Biggest warning: ${lowerFirst(warn.title)}.`);
  const good = r.findings.find((f) => f.severity === "good" && f.id !== "receipts-match");
  if (good) out.push(`On the plus side, ${lowerFirst(good.title)}.`);
  else if (has("top10") && r.holders.top10Pct !== null) out.push("The top 10 holders own {top10} of supply.");
  out.push(has("receipts_total") ? "Verdict: {verdict}, and {receipts_ok} of {receipts_total} sample trades were confirmed on Solana." : "Verdict: {verdict}.");
  return out.slice(0, 4);
}

function lowerFirst(s: string): string {
  if (/^\{/.test(s) || /^[A-Z]{2}/.test(s)) return s; // starts with a slot or an acronym
  return s.charAt(0).toLowerCase() + s.slice(1);
}

const SYSTEM = `You write the brief for Undertow, an agent that checks who is really trading a Solana token.
Write 3 or 4 short, plain sentences for someone deciding whether to buy. Lead with what matters most.
Hard rules:
- Never write a number, "$" or "%" yourself. To mention any value, write its fact slot exactly, like {real_share}. Code replaces each slot with the real value.
- Only use slot ids from the facts list. Only state what the facts and findings support. Do not guess about the team or the future.
- No advice to buy or sell. You may say what the data suggests.
- Plain words, no jargon, no exclamation marks, no emoji.`;

export async function writeBrief(r: Report, cfg: EngineConfig): Promise<Brief> {
  const fallback = (note?: string): Brief => ({ sentences: templateBrief(r), writer: "template", note });
  if (!cfg.anthropicKey) return fallback();

  const facts = Object.values(r.facts).map((f) => ({ id: f.id, label: f.label, value: f.display }));
  const findings = r.findings.map((f) => ({ severity: f.severity, title: f.title, detail: f.detail }));
  const input = JSON.stringify({ token: `${r.token.name} (${r.token.symbol})`, verdict: r.verdict.label, facts, findings });

  // Loaded only when Claude writes the brief, so the engine's other users (the template, the fact check that
  // Tessera's merchant sells) run without the SDK installed.
  let Anthropic: typeof import("@anthropic-ai/sdk").default;
  try {
    Anthropic = (await import("@anthropic-ai/sdk")).default;
  } catch {
    return fallback("The Anthropic SDK is not installed, so the fixed template was used.");
  }
  try {
    const client = new Anthropic({ apiKey: cfg.anthropicKey, maxRetries: 1 });
    const res = await client.beta.messages.create(
      {
        model: cfg.model,
        max_tokens: 4000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system: SYSTEM,
        output_config: {
          effort: "low",
          format: {
            type: "json_schema",
            schema: {
              type: "object",
              properties: { sentences: { type: "array", items: { type: "string" } } },
              required: ["sentences"],
              additionalProperties: false,
            },
          },
        },
        messages: [{ role: "user", content: `Facts and findings as JSON:\n${input}\n\nReturn {"sentences": [...]}.` }],
      },
      { timeout: 30_000 },
    );
    if (res.stop_reason === "refusal") return fallback("Claude declined, so the fixed template was used.");
    const text = res.content.find((b) => b.type === "text");
    if (!text || text.type !== "text") return fallback("Claude returned no text, so the fixed template was used.");
    let parsed: any;
    try {
      parsed = JSON.parse(text.text);
    } catch {
      return fallback("Claude's reply was not valid JSON, so the fixed template was used.");
    }
    const v = validateSentences(parsed?.sentences, r.facts);
    if (!v.ok) return fallback(`Claude's draft failed the grounding check (${v.why}), so the fixed template was used.`);
    return { sentences: v.sentences, writer: res.model ?? cfg.model };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return fallback("The Anthropic key was rejected, so the fixed template was used.");
    if (e instanceof Anthropic.RateLimitError) return fallback("Claude was rate limited, so the fixed template was used.");
    if (e instanceof Anthropic.APIError) return fallback(`Claude returned an error (${e.status ?? "network"}), so the fixed template was used.`);
    return fallback("Claude could not be reached, so the fixed template was used.");
  }
}
