"use client";

import { useState } from "react";
import { geckoterminalPool, short, solscanToken } from "@/engine/format";
import type { Report } from "@/engine/types";
import { Attribution, DataBadge, ExtLink } from "@/components/ui/bits";
import { CopyButton } from "@/components/ui/CopyButton";
import { FactValue, useFacts } from "./Fact";

const STATS: Array<[string, string]> = [
  ["Price", "price"],
  ["Liquidity", "reserve"],
  ["24 h volume", "vol24"],
  ["FDV", "fdv"],
  ["GT Score", "gt_score"],
];

export function TokenHeader({ report }: { report: Report }) {
  const t = report.token;
  const { facts } = useFacts();
  const cats = (t.categories ?? []).slice(0, 4);
  const tone = (id: string, bad: (d: string) => boolean, good: (d: string) => boolean) => {
    const d = facts[id]?.display ?? "n/a";
    return bad(d) ? "is-bad" : good(d) ? "is-good" : "";
  };
  return (
    <section className="card head reveal" aria-labelledby="token-h">
      <div className="head-top">
        <TokenAvatar src={t.imageUrl} symbol={t.symbol} />
        <div className="head-id">
          <h1 id="token-h" className="head-name">
            {t.name} <span className="head-sym">{t.symbol}</span>
          </h1>
          <div className="head-meta">
            <span className="mono head-mint" title={t.mint}>
              {short(t.mint, 6)}
            </span>
            <CopyButton value={t.mint} label="Copy mint address" />
            <ExtLink href={solscanToken(t.mint)}>Solscan</ExtLink>
            {t.topPool && <ExtLink href={geckoterminalPool(t.topPool.address)}>GeckoTerminal</ExtLink>}
            {t.tokenizedAsset && (
              <span className="tag tag--info" title="A tokenized stock or other real-world asset, by its Coingecko categories">
                Tokenized asset
              </span>
            )}
          </div>
          {report.match?.via === "search" && report.match.others.length > 0 && (
            <p className="head-meta muted">
              &ldquo;{report.query}&rdquo; matched more than one token; this is the one with the most liquidity. Others:{" "}
              {report.match.others.map((c, i) => (
                <span key={c.mint}>
                  {i > 0 && ", "}
                  <a href={`/t/${c.mint}`} title={c.mint}>
                    {c.symbol} <span className="mono">{short(c.mint, 4)}</span>
                  </a>
                </span>
              ))}
            </p>
          )}
        </div>
        <div className="head-badge">
          <DataBadge mode={report.data.mode} recordedAt={report.data.recordedAt} at={report.generatedAt} />
        </div>
      </div>

      <dl className="stats">
        {STATS.map(([label, id]) => (
          <div className="stat" key={id}>
            <dt>{label}</dt>
            <dd>
              <FactValue id={id} variant="plain" />
            </dd>
          </div>
        ))}
      </dl>

      <ul className="safety" aria-label="Token safety, from Coingecko">
        <li>
          Mint authority{" "}
          <span className={tone("mint_auth", (d) => d === "active", (d) => d === "renounced")}>
            <FactValue id="mint_auth" />
          </span>
        </li>
        <li>
          Freeze authority{" "}
          <span className={tone("freeze_auth", (d) => d === "active", (d) => d === "renounced")}>
            <FactValue id="freeze_auth" />
          </span>
        </li>
        <li>
          Honeypot check{" "}
          <span className={tone("honeypot", (d) => d === "true", (d) => d === "false")}>
            <FactValue id="honeypot" />
          </span>
        </li>
        {t.topPool && (
          <li>
            Top pool <span className="strong">{t.topPool.name ?? short(t.topPool.address)}</span>
            {t.topPool.dex && <span className="muted"> on {t.topPool.dex}</span>}
          </li>
        )}
        {cats.length > 0 && (
          <li>
            Categories <span className="strong">{cats.join(", ")}</span>
          </li>
        )}
      </ul>
      <Attribution />
    </section>
  );
}

function TokenAvatar({ src, symbol }: { src: string | null; symbol: string }) {
  const [ok, setOk] = useState(true);
  if (!src || !ok)
    return (
      <span className="avatar avatar--none" aria-hidden="true">
        {symbol.slice(0, 2).toUpperCase()}
      </span>
    );
  // A plain img: token logos come from many hosts, and this is a static image, not an API call.
  return <img className="avatar" src={src} alt="" width={52} height={52} referrerPolicy="no-referrer" onError={() => setOk(false)} />;
}
