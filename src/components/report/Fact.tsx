"use client";

// Every number in a report is a Fact with an origin and a basis. These components render a fact's
// display text and, on hover, focus or tap, a small card that says where it came from.

import { createContext, Fragment, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { renderSlots, slotParts } from "@/engine/format";
import type { CallRecord, Fact } from "@/engine/types";
import { callIdsIn, ORIGIN_NAME, SERVICE_NAME } from "@/lib/ui";

export interface FactCtxValue {
  facts: Record<string, Fact>;
  calls: Map<string, CallRecord>;
  focusCall: (id: string) => void;
}

const FactCtx = createContext<FactCtxValue>({ facts: {}, calls: new Map(), focusCall: () => {} });
export const FactProvider = FactCtx.Provider;
export const useFacts = () => useContext(FactCtx);

export type FactVariant = "chip" | "inline" | "plain";

/** Text with {fact} slots; each slot becomes an interactive fact. */
export function SlotText({ text, variant = "inline" }: { text: string; variant?: FactVariant }) {
  return (
    <>
      {slotParts(text).map((p, i) => ("fact" in p ? <FactValue key={i} id={p.fact} variant={variant} /> : <Fragment key={i}>{p.text}</Fragment>))}
    </>
  );
}

/** Text with {fact} slots filled in as plain text (for places inside links). */
export function PlainSlots({ text }: { text: string }) {
  const { facts } = useFacts();
  return <>{renderSlots(text, facts)}</>;
}

export function FactValue({ id, variant = "inline" }: { id: string; variant?: FactVariant }) {
  const { facts } = useFacts();
  const fact = facts[id];
  if (!fact) return <span className="fact-missing">n/a</span>;
  return <FactButton fact={fact} variant={variant} />;
}

type Pos = { left: number; width: number; top?: number; bottom?: number };

function FactButton({ fact, variant }: { fact: Fact; variant: FactVariant }) {
  const btn = useRef<HTMLButtonElement>(null);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState<Pos | null>(null);
  const tipId = useId();
  const open = hover || focus || pinned;

  const place = useCallback(() => {
    const el = btn.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const width = Math.min(340, vw - 16);
    const left = Math.max(8, Math.min(r.left + r.width / 2 - width / 2, vw - width - 8));
    const below = vh - r.bottom >= 250 || r.top < 250;
    setPos(below ? { left, width, top: r.bottom + 8 } : { left, width, bottom: vh - r.top + 8 });
  }, []);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setHover(false);
      setFocus(false);
      setPinned(false);
    };
    const onDown = (e: PointerEvent) => {
      if (btn.current?.contains(e.target as Node)) return;
      setPinned(false);
      setFocus(false);
    };
    const onMove = () => place();
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("scroll", onMove, { passive: true, capture: true });
    window.addEventListener("resize", onMove);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("scroll", onMove, { capture: true });
      window.removeEventListener("resize", onMove);
    };
  }, [open, place]);

  return (
    <>
      <button
        ref={btn}
        type="button"
        className={`fact fact--${variant} origin--${fact.origin}${open ? " is-open" : ""}`}
        aria-describedby={open ? tipId : undefined}
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse") setHover(true);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") setHover(false);
        }}
        onFocus={(e) => {
          if (e.currentTarget.matches(":focus-visible")) setFocus(true);
        }}
        onBlur={() => {
          setFocus(false);
          setPinned(false);
        }}
        onClick={() => setPinned((p) => !p)}
      >
        {fact.display}
      </button>
      {open && pos && createPortal(<FactTip id={tipId} fact={fact} pos={pos} />, document.body)}
    </>
  );
}

function FactTip({ id, fact, pos }: { id: string; fact: Fact; pos: Pos }) {
  const { calls } = useFacts();
  const ids = callIdsIn(fact.basis);
  const list = ids.map((x) => calls.get(x)).filter((c): c is CallRecord => Boolean(c));
  // For Coingecko and RPC facts the basis is just call ids; computed facts carry a formula in words.
  const onlyIds = ids.length > 0 && fact.basis.replace(/\b[crj]\d+\b|[,\s]/g, "") === "";
  const basis = fact.basis === "unavailable" || fact.basis === "" ? "The source call was unavailable in this run." : onlyIds ? null : fact.basis;
  return (
    <div id={id} role="tooltip" className="fact-tip" style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom }}>
      <div className="ft-label">{fact.label}</div>
      <div className="ft-value">{fact.display}</div>
      <div className={`ft-origin origin--${fact.origin}`}>
        <i className="odot" aria-hidden="true" />
        {ORIGIN_NAME[fact.origin]}
      </div>
      {basis && <p className="ft-basis">{basis}</p>}
      {list.length > 0 && (
        <ul className="ft-calls">
          {list.slice(0, 3).map((c) => (
            <li key={c.id}>
              <span className="ft-cid">{c.id}</span>
              <span className="ft-path">
                {SERVICE_NAME[c.service]} {c.path}
              </span>
            </li>
          ))}
          {list.length > 3 && <li className="ft-more">and {list.length - 3} more calls, listed at the end of the report</li>}
        </ul>
      )}
    </div>
  );
}

/** A call id (c3, r1) that opens the call log at that row. */
export function CallRef({ id }: { id: string }) {
  const { calls, focusCall } = useFacts();
  const c = id ? calls.get(id) : undefined;
  if (!c) return <span className="callref callref--na">{id || "n/a"}</span>;
  return (
    <button type="button" className="callref" onClick={() => focusCall(id)} title={`${SERVICE_NAME[c.service]}: ${c.path}`} aria-label={`Call ${id}: show it in the call log`}>
      {id}
    </button>
  );
}
