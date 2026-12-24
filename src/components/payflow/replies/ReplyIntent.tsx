import { cn } from "../../../lib/utils";
import type { ReplyIntentInfo, SuggestedIntent } from "../../../types/replies";

const MEANING: Record<SuggestedIntent, string> = {
  "Payment Plan Request": "Asks to pay in instalments or over time",
  "Partial Payment Request": "Asks to pay part of the balance now",
  "Financial Hardship": "Can't pay because of money trouble, job loss, illness or similar",
  "Balance Dispute / Proof Request": "Disagrees with the debt or the amount, or asks for proof",
  "Settlement Inquiry": "Asks to pay less than the balance, or for a discount",
  "Already Paid": "Says they already paid",
  "Payment Failure / Technical Issue": "A payment failed, or the payment page doesn't work",
  "Wrong Customer / Account": "Says it isn't their debt, or we have the wrong person",
  "Stop Communication Request": "Asks us to stop contacting them",
  "Attorney Representation": "Says a lawyer handles the debt now",
  "General Inquiry": "Another question about the account",
  Other: "A clear message that fits none of the other intents",
  Unclear: "The email doesn't say enough",
};

export function SparkleIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={cn("size-3 shrink-0", className)}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M12 3l1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3z" />
    </svg>
  );
}

function IntentPill({ intent }: { intent: SuggestedIntent }) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-[2px] text-[11px] font-medium",
        intent === "Unclear"
          ? "border-border bg-secondary text-secondary-foreground"
          : "border-ai/30 bg-ai/15 text-ai",
      )}
    >
      <SparkleIcon />
      <span className="truncate">{intent}</span>
    </span>
  );
}

/** What the AI read the latest customer email as. Nothing until it has read it. */
export function IntentBadge({ intent }: { intent?: SuggestedIntent | null }) {
  if (!intent) return null;
  const meaning = MEANING[intent];
  return (
    <span className="inline-flex max-w-full" title={meaning ? `Suggested by AI · ${meaning}` : "Suggested by AI"}>
      <IntentPill intent={intent} />
    </span>
  );
}

/** The badge on one customer email. Hover, focus or click shows why the AI chose it. */
export function IntentDetails({ info }: { info?: ReplyIntentInfo | null }) {
  if (!info || info.status !== "done" || !info.intent) return null;
  return (
    <span className="group relative mt-2 inline-flex">
      <button
        type="button"
        aria-label={`AI suggested intent: ${info.intent}. Show details`}
        onClick={(e) => e.currentTarget.focus()}
        className="cursor-help rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
      >
        <IntentPill intent={info.intent} />
      </button>
      <span
        role="tooltip"
        className="absolute top-full left-0 z-20 hidden w-64 max-w-[70vw] pt-1.5 group-focus-within:block group-hover:block"
      >
        <span className="block space-y-1 rounded-lg border border-border bg-card p-3 text-[12px] text-foreground shadow-lg">
          <span className="block text-[11px] font-semibold text-ai">Suggested by AI</span>
          <span className="block">{info.reason || MEANING[info.intent]}</span>
          {info.confidence != null ? (
            <span className="block text-muted-foreground">Confidence {info.confidence}%</span>
          ) : null}
          {info.other_intents?.length ? (
            <span className="block text-muted-foreground">Also: {info.other_intents.join(", ")}</span>
          ) : null}
        </span>
      </span>
    </span>
  );
}
