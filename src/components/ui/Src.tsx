// Source links and status tags. No state: safe in server and client components alike.
//
//   <Src id="A1" />                  "Bitquery, Sep 2026", linked to the source, the claim as its title
//   <Src id="A15" label="price list" />  the same link with other words (the title stays the claim)
//   <Tag kind="run" />               "New" (--clear): the volume check
//   <Tag kind="new" />               "New" (--accent)
//   <Tag kind="devnet">Escrow on devnet</Tag>   any text, devnet colour (--ink-3)

import type { ReactNode } from "react";
import { EVIDENCE, type EvidenceId } from "@/lib/evidence";

/** A small link to the source of an outside number: publisher and month, opening in a new tab. */
export function Src({ id, label, className }: { id: EvidenceId; label?: string; className?: string }) {
  const e = EVIDENCE[id];
  return (
    <a className={className ? `src ${className}` : "src"} href={e.url} target="_blank" rel="noreferrer" title={e.claim} data-evidence={e.id}>
      <span className="sr-only">Source: </span>
      {label ?? `${e.publisher}, ${e.month}`}
    </a>
  );
}

export type TagKind = "run" | "new" | "devnet";

const TAG_TEXT: Record<TagKind, string> = { run: "New", new: "New", devnet: "Devnet" };

/** New: built from 2 December 2026 (the volume check, the payment and recipient checks). Devnet: Tessera's escrow. */
export function Tag({ kind, children }: { kind: TagKind; children?: ReactNode }) {
  return <span className={`stag stag--${kind}`}>{children ?? TAG_TEXT[kind]}</span>;
}
