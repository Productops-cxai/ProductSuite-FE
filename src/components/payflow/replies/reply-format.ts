import { asReplyError } from "../../../api/replies";
import type { Acknowledgment } from "../../../types/replies";
import type { Tone } from "../lovable/payflow-ui";

/** The sentence to show for a failed call. A missing permission is always said in plain words. */
export function replyErrorText(err: unknown, fallback: string) {
  const parsed = asReplyError(err);
  if (!parsed) return fallback;
  if (parsed.status === 403) return "You do not have permission to do this for this client.";
  return parsed.message || fallback;
}

export function fmtDateTime(iso?: string | null) {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function elapsed(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return "";
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "";
  const minutes = Math.max(0, Math.round((now - then) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/** Countdown from the server clock carried on the payload, not the laptop clock alone. */
export function ackMinutesLeft(ack: Acknowledgment, serverTime?: string | null, now = Date.now()) {
  if (ack.status !== "pending" || !ack.due_at) return ack.minutes_left ?? null;
  if (!serverTime && ack.minutes_left != null) return ack.minutes_left;
  const due = Date.parse(ack.due_at);
  const server = serverTime ? Date.parse(serverTime) : NaN;
  const skew = Number.isNaN(server) ? 0 : now - server;
  const serverNow = now - skew;
  if (Number.isNaN(due)) return ack.minutes_left ?? null;
  return Math.max(0, Math.ceil((due - serverNow) / 60000));
}

export function ackText(ack: Acknowledgment, minutesLeft: number | null) {
  if (ack.status === "pending" && minutesLeft != null) {
    return `Pending — Auto-ack in ${minutesLeft}m`;
  }
  return ack.label || "Not Applicable";
}

export function ackTone(ack: Acknowledgment, minutesLeft: number | null): Tone {
  if (ack.status === "pending") {
    return ack.urgent || (minutesLeft != null && minutesLeft <= 5) ? "danger" : "info";
  }
  if (ack.status === "auto_acknowledged") return "info";
  if (ack.status === "failed" || ack.status === "blocked") return "danger";
  return "neutral";
}

export function conversationStatusTone(status: string): Tone {
  if (status === "Awaiting Agent Reply") return "warning";
  if (status === "Agent Replied") return "success";
  return "neutral";
}

export function formatMoney(amount: number, currency?: string | null) {
  const code = currency && /^[A-Z]{3}$/.test(currency) ? currency : "USD";
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: code }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${code}`;
  }
}

export function senderKey(id: number | null | undefined) {
  return id == null ? "default" : String(id);
}
