import type { PayflowNotification } from "../../../types";
import type { CustomerReplyNotification } from "../../../types/replies";
import { ackMinutesLeft, ackText, elapsed, fmtDateTime } from "./reply-format";

export function replyKindLabel(kind?: string | null) {
  if (kind === "further") return "Further customer reply";
  if (kind === "reopened") return "Customer replied again";
  if (kind === "reply_failed") return "Reply was not delivered";
  if (kind === "new") return "New customer reply";
  return "Customer reply";
}

/** Inquiry outcome. Independent of whether this user has read the bell entry. */
export function replyResponseLabel(reply: CustomerReplyNotification) {
  if (!reply.resolved) return null;
  if (reply.resolved_reason === "closed") {
    return reply.resolved_by ? `Closed by ${reply.resolved_by}` : "Conversation closed";
  }
  if (reply.resolved_reason === "agent_replied") {
    return reply.resolved_by ? `Responded by ${reply.resolved_by}` : "Agent responded";
  }
  return reply.resolved_by ? `Responded by ${reply.resolved_by}` : "Responded";
}

export function replyConversationHref(notification: PayflowNotification) {
  if (notification.link) return notification.link;
  const id = notification.customer_reply?.conversation_id;
  return id ? `/payflow/comms/replies/${id}` : null;
}

export function replyDeadlineUrgent(
  notification: PayflowNotification,
  serverTime: string | null | undefined,
  now: number,
) {
  const reply = notification.customer_reply;
  const ack = reply?.acknowledgment;
  if (!reply || reply.resolved || ack?.status !== "pending") return false;
  const minutes = ackMinutesLeft(ack, serverTime, now);
  return Boolean(ack.urgent || (minutes != null && minutes <= 5));
}

export function ReplyNotificationBody({
  notification,
  serverTime,
  now,
}: {
  notification: PayflowNotification;
  serverTime?: string | null;
  now: number;
}) {
  const reply = notification.customer_reply;
  if (!reply) {
    return (
      <>
        <span className="text-[12px] font-medium text-slate-900 dark:text-slate-100">
          {notification.title}
        </span>
        {notification.body ? (
          <span className="line-clamp-2 text-[11px] text-slate-500">{notification.body}</span>
        ) : null}
      </>
    );
  }

  const ack = reply.acknowledgment;
  const minutes = ack ? ackMinutesLeft(ack, serverTime, now) : null;
  const urgent = replyDeadlineUrgent(notification, serverTime, now);
  const response = replyResponseLabel(reply);
  const context = [reply.client_name, reply.portfolio_name].filter(Boolean).join(" · ");
  const received = reply.received_at ? fmtDateTime(reply.received_at) : "";
  const ago = elapsed(reply.received_at, now);
  const preview = (reply.preview || notification.body || "").trim();
  const showAck =
    ack &&
    ack.status !== "not_applicable" &&
    !reply.resolved &&
    (ack.status === "pending" || ack.status === "auto_acknowledged" || ack.status === "failed" || ack.status === "blocked");

  return (
    <>
      <span className="flex w-full flex-wrap items-center gap-1.5">
        <span
          className={`text-[12px] text-slate-900 dark:text-slate-100 ${
            notification.read ? "font-medium" : "font-semibold"
          }`}
        >
          {replyKindLabel(reply.reply_kind)}
        </span>
        {urgent ? (
          <span className="rounded bg-amber-100 px-1 py-px text-[10px] font-semibold tracking-wide text-amber-800 uppercase dark:bg-amber-900/70 dark:text-amber-200">
            Deadline soon
          </span>
        ) : null}
      </span>
      <span className="text-[12px] font-medium text-slate-800 dark:text-slate-100">
        {reply.customer_name || "Customer"}
      </span>
      {context || reply.account_reference ? (
        <span className="text-[11px] text-slate-500">
          {[context, reply.account_reference].filter(Boolean).join(" · ")}
        </span>
      ) : null}
      {preview ? (
        <span className="line-clamp-2 text-[11px] text-slate-600 dark:text-slate-400">{preview}</span>
      ) : null}
      {received || ago ? (
        <span className="text-[11px] text-slate-500">
          {[received, ago].filter(Boolean).join(" · ")}
        </span>
      ) : null}
      {showAck && ack ? (
        <span
          className={`text-[11px] font-medium ${
            urgent ? "text-amber-700 dark:text-amber-300" : "text-sky-700 dark:text-sky-300"
          }`}
          title={ack.reason || undefined}
        >
          {ack.status === "pending" ? ackText(ack, minutes) : ack.label}
          {ack.status === "auto_acknowledged" ? " · Still awaiting an agent" : ""}
        </span>
      ) : null}
      {response ? (
        <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">{response}</span>
      ) : reply.conversation_status ? (
        <span className="text-[11px] text-slate-500">{reply.conversation_status}</span>
      ) : null}
    </>
  );
}
