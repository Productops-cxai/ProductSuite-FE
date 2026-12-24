import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ApiError } from "../../../api/client";
import { generateEmailSubjectInsight } from "../../../api/emailSubjects";
import { formatCount, formatRate } from "../../../lib/emailSubjectFormat";
import type {
  EmailInsightRequest,
  EmailInsightResponse,
  EmailSubjectRow,
} from "../../../types/emailSubjects";
import { Skeleton, StatusPill } from "../lovable/payflow-ui";

const POPOVER_WIDTH = 320;

function SparklesIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M9.94 15.5A2 2 0 0 0 8.5 14.06l-6.14-1.58a.5.5 0 0 1 0-.96L8.5 9.94A2 2 0 0 0 9.94 8.5l1.58-6.14a.5.5 0 0 1 .96 0L14.06 8.5A2 2 0 0 0 15.5 9.94l6.14 1.58a.5.5 0 0 1 0 .96L15.5 14.06a2 2 0 0 0-1.44 1.44l-1.58 6.14a.5.5 0 0 1-.96 0z" />
      <path d="M20 3v4M22 5h-4M4 17v2M5 18H3" />
    </svg>
  );
}

/** Sparkle icon: a tooltip on hover, the AI insight in a popover on click. */
export function SubjectInsightButton({
  row,
  label,
  request,
  onDetails,
}: {
  row?: EmailSubjectRow | null;
  label: string;
  request: EmailInsightRequest;
  onDetails: (row: EmailSubjectRow) => void;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<EmailInsightResponse | null>(null);

  const place = useCallback(() => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = open ? POPOVER_WIDTH : 150;
    const height = popoverRef.current?.offsetHeight ?? 0;
    const left = open ? rect.right - width : rect.left + rect.width / 2 - width / 2;
    const below = rect.bottom + 6;
    const above = rect.top - height - 6;
    setPosition({
      left: Math.min(Math.max(8, left), Math.max(8, window.innerWidth - width - 8)),
      top: below + height > window.innerHeight - 8 && above > 8 ? above : below,
    });
  }, [open]);

  useLayoutEffect(() => {
    if (open || hover) place();
  }, [open, hover, place, loading, result, error]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (buttonRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, place]);

  // A new selection has other numbers, so an earlier explanation no longer applies.
  const requestKey = JSON.stringify(request);
  const latestKey = useRef(requestKey);
  useEffect(() => {
    latestKey.current = requestKey;
    setOpen(false);
    setResult(null);
    setError("");
    setLoading(false);
  }, [requestKey]);

  async function generate() {
    setLoading(true);
    setError("");
    try {
      const response = await generateEmailSubjectInsight(request);
      if (latestKey.current === requestKey) setResult(response);
    } catch (err) {
      if (latestKey.current === requestKey) {
        setError(err instanceof ApiError ? err.detail : "AI insights could not be generated.");
      }
    } finally {
      if (latestKey.current === requestKey) setLoading(false);
    }
  }

  function toggle() {
    const next = !open;
    setHover(false);
    setOpen(next);
    if (next && row && !result && !loading) void generate();
  }

  const fromAi = result?.generated_by === "ai";

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onFocus={() => setHover(true)}
        onBlur={() => setHover(false)}
        aria-label={`Generate AI insights for ${label}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="inline-grid size-8 shrink-0 place-items-center rounded-md text-ai transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:outline-none"
      >
        <SparklesIcon className="size-4" />
      </button>

      {hover && !open
        ? createPortal(
            <span
              role="tooltip"
              style={{ top: position.top, left: position.left, width: 150 }}
              className="pointer-events-none fixed z-[70] rounded-md bg-primary px-3 py-1.5 text-center text-xs text-white shadow-md"
            >
              Generate AI insights
            </span>,
            document.body,
          )
        : null}

      {open
        ? createPortal(
            <div
              ref={popoverRef}
              role="dialog"
              aria-label="AI insight"
              style={{ top: position.top, left: position.left, width: POPOVER_WIDTH }}
              className="fixed z-[70] max-h-[70vh] max-w-[calc(100vw-16px)] overflow-y-auto rounded-md border border-border bg-popover p-4 text-foreground shadow-lg"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">AI insight</h3>
                {result ? (
                  <StatusPill tone={fromAi ? "ai" : "neutral"}>
                    {fromAi ? "AI generated" : "From measured numbers"}
                  </StatusPill>
                ) : null}
              </div>
              {!row ? (
                <p className="mt-3 text-xs text-muted-foreground">
                  Not enough qualifying data in this selection.
                </p>
              ) : loading ? (
                <div role="status" className="mt-3 space-y-2">
                  <Skeleton />
                  <Skeleton />
                  <p className="text-xs text-muted-foreground">Generating insight…</p>
                </div>
              ) : error ? (
                <div className="mt-3">
                  <p role="alert" className="text-xs text-destructive">
                    {error}
                  </p>
                  <button
                    type="button"
                    onClick={() => void generate()}
                    className="mt-2 text-xs font-medium text-primary hover:underline"
                  >
                    Try again
                  </button>
                </div>
              ) : result ? (
                <>
                  <p className="mt-3 text-xs leading-relaxed font-semibold">
                    {result.subject || row.subject}
                  </p>
                  <p className="mt-2 text-xs leading-relaxed">{result.insight}</p>
                  {result.observations.length > 0 ? (
                    <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-relaxed">
                      {result.observations.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  ) : null}
                  <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                    {[...row.contexts.slice(0, 2), `${formatCount(row.delivered)} delivered`].join(" · ")} ·{" "}
                    {formatRate(row.open_rate)} estimated opens · {formatRate(row.click_rate)} clicks ·{" "}
                    {formatCount(row.completed)} completed payments · {formatRate(row.conversion)}{" "}
                    conversion.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onDetails(row);
                    }}
                    className="mt-3 rounded-md px-2 py-1.5 text-[12.5px] font-medium text-primary hover:bg-accent"
                  >
                    View Details
                  </button>
                </>
              ) : null}
              <p className="mt-3 border-t border-border pt-3 text-[10px] leading-relaxed text-muted-foreground">
                {result?.disclaimer ||
                  "Results also depend on timing, email body and account context; suggestions still require compliance checks and human approval."}
              </p>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
