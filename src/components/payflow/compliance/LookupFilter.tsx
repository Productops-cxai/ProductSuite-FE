import { useEffect, useRef, useState } from "react";
import { cn } from "../../../lib/utils";
import { apiMessage } from "./compliance-common";

export interface LookupOption {
  id: number;
  label: string;
}

/** Filter that finds a record by name or number instead of asking for its id. */
export function LookupFilter({
  label,
  placeholder,
  value,
  load,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: LookupOption | null;
  /** Must keep the same identity between renders. */
  load: (query: string) => Promise<LookupOption[]>;
  onChange: (next: LookupOption | null) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<LookupOption[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    const onDoc = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setError("");
    const timer = window.setTimeout(() => {
      load(query.trim())
        .then((next) => {
          if (!cancelled) setOptions(next);
        })
        .catch((err) => {
          if (cancelled) return;
          setOptions([]);
          setError(apiMessage(err, "The search failed."));
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query, load]);

  function pick(next: LookupOption | null) {
    onChange(next);
    setOpen(false);
    setQuery("");
  }

  return (
    <div ref={rootRef} className="relative min-w-0">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        title={value?.label}
        onClick={() => setOpen((current) => !current)}
        className={cn(
          "flex h-9 w-full min-w-0 items-center gap-2 rounded-md border px-3 shadow-subtle transition-all md:max-w-[22rem]",
          value
            ? "border-primary/40 bg-primary/[0.06] text-primary"
            : "border-border bg-card text-foreground hover:border-border-strong",
        )}
      >
        <span className={cn("shrink-0 text-[11px] font-medium", !value && "text-muted-foreground")}>{label}</span>
        <span className="min-w-0 flex-1 truncate text-left text-[13px] font-medium">{value?.label ?? "All"}</span>
        <span className="shrink-0 text-[10px] text-muted-foreground" aria-hidden>
          ▾
        </span>
      </button>
      {open ? (
        <div className="absolute left-0 z-40 mt-1.5 w-full min-w-[260px] rounded-md border border-border bg-popover p-1 shadow-lg md:w-[320px]">
          <input
            autoFocus
            value={query}
            placeholder={placeholder}
            aria-label={placeholder}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setOpen(false);
            }}
            className="mb-1 h-8 w-full rounded-md border border-border bg-card px-2.5 text-[13px] text-foreground outline-none focus:border-primary"
          />
          <div role="listbox" aria-label={label} className="max-h-[260px] overflow-y-auto">
            <button
              type="button"
              role="option"
              aria-selected={value == null}
              onClick={() => pick(null)}
              className="w-full rounded px-2.5 py-1.5 text-left text-[12.5px] text-muted-foreground hover:bg-accent"
            >
              All
            </button>
            {(options || []).map((option) => (
              <button
                key={option.id}
                type="button"
                role="option"
                aria-selected={option.id === value?.id}
                onClick={() => pick(option)}
                className="w-full rounded px-2.5 py-1.5 text-left text-[12.5px] break-words text-foreground hover:bg-accent"
              >
                {option.label}
              </button>
            ))}
            {error || !options || options.length === 0 ? (
              <p className={cn("px-2.5 py-1.5 text-[12px]", error ? "text-destructive" : "text-muted-foreground")}>
                {error || (options ? "No matches" : "Loading…")}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
