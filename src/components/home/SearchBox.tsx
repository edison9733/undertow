"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { extractQuery } from "@/lib/ui";
import { IconSearch } from "@/components/ui/icons";

export function SearchBox({ compact = false, initial = "" }: { compact?: boolean; initial?: string }) {
  const router = useRouter();
  const [q, setQ] = useState(initial);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  // "/" focuses the big search box, as on most data sites.
  useEffect(() => {
    if (compact) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [compact]);

  function submit(e: FormEvent) {
    e.preventDefault();
    const query = extractQuery(q);
    if (!query) {
      input.current?.focus();
      return;
    }
    setBusy(true);
    router.push(`/t/${encodeURIComponent(query)}`);
  }

  const id = compact ? "q-compact" : "q";
  return (
    <form className={compact ? "search search--compact" : "search"} role="search" onSubmit={submit}>
      <IconSearch className="search-icon" />
      <label htmlFor={id} className="sr-only">
        Token mint, pool address or ticker
      </label>
      <input
        id={id}
        ref={input}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setBusy(false);
        }}
        placeholder="Token mint, pool address or ticker"
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        maxLength={200}
      />
      {!compact && (
        <kbd className="search-kbd" aria-hidden="true">
          /
        </kbd>
      )}
      <button className="btn btn--primary" type="submit" disabled={busy}>
        Check
      </button>
    </form>
  );
}
