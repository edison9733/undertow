// Small shared pieces with no state. Safe in server and client components alike.

import type { ReactNode } from "react";
import { COINGECKO_API_URL, pct, short, solscanAccount, solscanToken, solscanTx, utcTime } from "@/engine/format";
import type { Severity, VerdictLevel, WalletLabel } from "@/engine/types";
import { LABELS, SEVERITY_NAME, utcDateTime } from "@/lib/ui";
import { IconCheck, IconCross, IconDash, IconExternal, IconInfo, IconWarn } from "./icons";

/** Required wherever Coingecko data is shown: right below that data. */
export function Attribution({ className }: { className?: string }) {
  return (
    <p className={["attr", className].filter(Boolean).join(" ")}>
      On-chain data powered by{" "}
      <a href={COINGECKO_API_URL} target="_blank" rel="noreferrer">
        Coingecko API
      </a>
    </p>
  );
}

/** Marks Undertow's own outputs (verdicts, labels, the volume split). */
export function OwnNote({ children }: { children?: ReactNode }) {
  return (
    <p className="own">
      <IconInfo size={13} />
      <span>{children ?? "Undertow's own rules, not a Coingecko field"}</span>
    </p>
  );
}

export function SectionHead({ id, eyebrow, title, children, aside }: { id?: string; eyebrow?: string; title: ReactNode; children?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="shead">
      <div className="shead-main">
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h2 id={id}>{title}</h2>
        {children && <p className="shead-sub">{children}</p>}
      </div>
      {aside && <div className="shead-aside">{aside}</div>}
    </div>
  );
}

export type ChipLevel = VerdictLevel | "error" | "major" | "unchecked";

export function VerdictChip({ level, label, size = "md" }: { level: ChipLevel; label: string; size?: "sm" | "md" }) {
  return (
    <span className={`vchip vchip--${level} vchip--${size}`}>
      <i aria-hidden="true" />
      {label}
    </span>
  );
}

export function SevBadge({ severity }: { severity: Severity }) {
  return <span className={`sev-badge sev--${severity}`}>{SEVERITY_NAME[severity]}</span>;
}

export function SevIcon({ severity }: { severity: Severity }) {
  const cls = `sev-icon sev--${severity}`;
  if (severity === "good") return <IconCheck size={15} className={cls} />;
  if (severity === "info") return <IconInfo size={15} className={cls} />;
  return <IconWarn size={15} className={cls} />;
}

export function LabelChip({ label }: { label: WalletLabel }) {
  const l = LABELS[label] ?? { name: label, hint: "", tone: "muted" as const };
  return (
    <span className={`wlabel tone--${l.tone}`} title={l.hint}>
      {l.name}
    </span>
  );
}

export function Side({ side }: { side: "buy" | "sell" | "add" | "remove" }) {
  const name = side === "buy" ? "Buy" : side === "sell" ? "Sell" : side === "add" ? "Add" : "Remove";
  return <span className={`side side--${side}`}>{name}</span>;
}

export function SplitBar({ real, bots, churn, size = "sm" }: { real: number; bots: number; churn: number; size?: "sm" | "lg" }) {
  const parts: Array<[string, number]> = (
    [
      ["real", real],
      ["bots", bots],
      ["churn", churn],
    ] as Array<[string, number]>
  ).filter(([, v]) => Number.isFinite(v) && v > 0.0005);
  const total = parts.reduce((s, [, v]) => s + v, 0) || 1;
  return (
    <div className={`split split--${size}`} role="img" aria-label={`Real ${pct(real)}, bots ${pct(bots)}, round trips ${pct(churn)}`}>
      {parts.map(([k, v]) => (
        <span key={k} className={`split-seg split-seg--${k}`} style={{ flexGrow: v / total }} />
      ))}
    </div>
  );
}

export function SplitLegend({ real, bots, churn }: { real: number | null; bots: number | null; churn: number | null }) {
  return (
    <span className="split-legend">
      <span>
        <i className="sw sw--real" aria-hidden="true" />
        {pct(real)} real
      </span>
      <span>
        <i className="sw sw--bots" aria-hidden="true" />
        {pct(bots)} bots
      </span>
      <span>
        <i className="sw sw--churn" aria-hidden="true" />
        {pct(churn)} round trips
      </span>
    </span>
  );
}

export function DataBadge({ mode, recordedAt, at }: { mode: "live" | "replay"; recordedAt: string | null; at?: string | null }) {
  if (mode === "replay")
    return (
      <span className="badge badge--replay" title="Replay mode: recorded Coingecko responses, no live calls">
        Recorded data from {recordedAt ? utcDateTime(recordedAt) : "an earlier run"}
      </span>
    );
  return (
    <span className="badge badge--live">
      <i aria-hidden="true" />
      Live data{at ? ` · ${utcTime(at)}` : ""}
    </span>
  );
}

export function ReplayBanner({ recordedAt, what = "this page" }: { recordedAt: string | null; what?: string }) {
  return (
    <div className="replay-banner" role="note">
      <IconWarn size={16} />
      <p>
        <strong>Recorded data from {recordedAt ? utcDateTime(recordedAt) : "an earlier run"}.</strong> No Coingecko key is set on this server, so{" "}
        {what} replays recorded Coingecko responses. Times shown are when they were recorded.
      </p>
    </div>
  );
}

export function Addr({ a, n = 4, kind = "account" }: { a: string; n?: number; kind?: "account" | "token" }) {
  return (
    <a className="addr" href={kind === "token" ? solscanToken(a) : solscanAccount(a)} target="_blank" rel="noreferrer" title={a}>
      {short(a, n)}
    </a>
  );
}

export function TxLink({ sig, label = "tx" }: { sig: string; label?: string }) {
  return (
    <a className="txlink" href={solscanTx(sig)} target="_blank" rel="noreferrer" title={sig} aria-label={`Transaction ${short(sig, 6)} on Solscan`}>
      {label}
      <IconExternal size={11} />
    </a>
  );
}

export function ExtLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="ext" href={href} target="_blank" rel="noreferrer">
      {children}
      <IconExternal size={11} />
    </a>
  );
}

/** A yes / no / not-checked mark with its name, for the receipt checks. */
export function CheckMark({ value, name }: { value: boolean | null; name: string }) {
  const state = value === true ? "yes" : value === false ? "no" : "na";
  return (
    <span className={`check check--${state}`}>
      {value === true ? <IconCheck size={13} /> : value === false ? <IconCross size={13} /> : <IconDash size={13} />}
      {name}
      <span className="sr-only">{value === true ? ": yes" : value === false ? ": no" : ": not checked"}</span>
    </span>
  );
}
