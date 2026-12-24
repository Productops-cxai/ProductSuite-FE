import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { usePayFlowAccess } from "../../../context/PayFlowAccessContext";
import { maskAllowedActions } from "../../../lib/role-preview";
import {
  asReplyError,
  closeConversation,
  confirmReply,
  downloadConversationAttachment,
  getConversation,
  getConversationTrail,
  listConversationActivity,
  listConversations,
  markConversationRead,
  reopenConversation,
} from "../../../api/replies";
import { Modal } from "../../ui/Modal";
import { Btn, EmptyState, SearchInput, Skeleton, StatusPill } from "../lovable/payflow-ui";
import { cn } from "../../../lib/utils";
import { EmailAttachments, EmailContent } from "./EmailContent";
import { ReplyComposer } from "./ReplyComposer";
import { IntentBadge, IntentDetails } from "./ReplyIntent";
import { WorkflowHoldCard } from "./WorkflowHoldCard";
import {
  ackMinutesLeft,
  ackText,
  ackTone,
  conversationStatusTone,
  elapsed,
  formatMoney,
  fmtDateTime,
  replyErrorText,
} from "./reply-format";
import type {
  ActivityItem,
  AttachmentInfo,
  ConversationDetail,
  ConversationHold,
  ConversationRow,
  ConversationWorkflow,
  TrailItem,
} from "../../../types/replies";

const REFRESH_MS = 20_000;

const bubble: Record<string, string> = {
  customer: "border-info/25 bg-info/5 mr-0 sm:mr-8",
  workflow: "border-border bg-surface ml-0 sm:ml-8",
  ack: "border-dashed border-border-strong bg-muted/40 ml-0 sm:ml-8",
  agent: "border-primary/25 bg-primary/5 ml-0 sm:ml-8",
  auto_reply: "border-border bg-muted/30 mr-0 sm:mr-8",
};

export function ReplyWorkspace({ conversationId }: { conversationId: number }) {
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  /** Null until the messages have been loaded. */
  const [trail, setTrail] = useState<TrailItem[] | null>(null);
  const [trailError, setTrailError] = useState("");
  const [inbox, setInbox] = useState<ConversationRow[]>([]);
  const [inboxLoaded, setInboxLoaded] = useState(false);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [loadError, setLoadError] = useState<{ status: number; message: string } | null>(null);
  const [q, setQ] = useState("");
  const [showLeft, setShowLeft] = useState(false);
  const [showRight, setShowRight] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  /** Only the newest load may change the screen. */
  const latestLoad = useRef(0);
  const shownId = useRef<number | null>(null);
  const readUpTo = useRef<number | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  /** From the editor and the buttons. An answer for another conversation, or an older one, is ignored. */
  const applyDetail = useCallback((next: ConversationDetail) => {
    setDetail((prev) => (prev && (prev.id !== next.id || prev.version > next.version) ? prev : next));
  }, []);

  const loadTrail = useCallback(async () => {
    const res = await getConversationTrail(conversationId);
    if (shownId.current !== conversationId) return;
    setTrail(res.items || []);
    setTrailError("");
    const last = [...(res.items || [])].reverse().find((item) => item.message_id != null)?.message_id;
    if (last != null && last !== readUpTo.current) {
      readUpTo.current = last;
      markConversationRead(conversationId, last)
        .then(() =>
          setInbox((rows) => rows.map((row) => (row.id === conversationId ? { ...row, unread_count: 0 } : row))),
        )
        .catch(() => {
          readUpTo.current = null;
        });
    }
  }, [conversationId]);

  const load = useCallback(async () => {
    const turn = ++latestLoad.current;
    const stale = () => turn !== latestLoad.current;
    try {
      const next = await getConversation(conversationId);
      if (stale()) return;
      if (shownId.current !== conversationId) {
        shownId.current = conversationId;
        readUpTo.current = null;
        setTrail(null);
        setTrailError("");
        setActivity([]);
      }
      setDetail((prev) => (prev?.id === next.id && prev.version > next.version ? prev : next));
      setLoadError(null);
      setNow(Date.now());
      await Promise.all([
        next.allowed_actions.view_history
          ? loadTrail().catch((err: unknown) => {
              if (!stale()) setTrailError(replyErrorText(err, "The messages could not be loaded."));
            })
          : null,
        next.allowed_actions.view_audit
          ? listConversationActivity(conversationId)
              .then((res) => {
                if (!stale()) setActivity(res.items || []);
              })
              .catch(() => undefined)
          : null,
      ]);
    } catch (err) {
      if (stale()) return;
      const status = asReplyError(err)?.status ?? 0;
      // A short network problem must not take away the screen the agent is writing on.
      if (shownId.current === conversationId && status !== 403 && status !== 404) return;
      shownId.current = null;
      setDetail(null);
      setLoadError({ status, message: replyErrorText(err, "The conversation could not be loaded. Please try again.") });
    }
  }, [conversationId, loadTrail]);

  useEffect(() => {
    setLoadError(null);
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, REFRESH_MS);
    return () => {
      latestLoad.current += 1;
      window.clearInterval(timer);
    };
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    const loadInbox = () =>
      listConversations({ q: q.trim() || undefined, page: 1, page_size: 40 })
        .then((res) => {
          if (!cancelled) setInbox(res.items || []);
        })
        .catch(() => undefined)
        .finally(() => {
          if (!cancelled) setInboxLoaded(true);
        });
    const first = window.setTimeout(() => void loadInbox(), q.trim() ? 300 : 0);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadInbox();
    }, REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [q]);

  if (!detail) {
    if (!loadError) {
      return (
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-10" />
          <Skeleton className="h-64" />
        </div>
      );
    }
    const noAccess = loadError.status === 403;
    return (
      <EmptyState
        title={noAccess ? "No access" : "Conversation not available"}
        description={
          noAccess
            ? "You do not have permission to view this customer conversation."
            : loadError.status === 404
              ? "It may have been linked to another conversation, or it belongs to a Client you are not assigned to."
              : loadError.message
        }
        action={
          <div className="flex flex-wrap justify-center gap-2">
            {!noAccess && loadError.status !== 404 ? (
              <Btn
                variant="primary"
                onClick={() => {
                  setLoadError(null);
                  void load();
                }}
              >
                Try again
              </Btn>
            ) : null}
            <Link to="/payflow/comms?tab=replies">
              <Btn>Back to Customer Replies</Btn>
            </Link>
          </div>
        }
      />
    );
  }

  const minutes = ackMinutesLeft(detail.acknowledgment, detail.server_time, now);

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-2">
        <Link to="/payflow/comms?tab=replies" className="text-[13px] font-medium text-primary hover:underline">
          ← Customer Replies
        </Link>
        <div className="flex gap-1.5 xl:hidden">
          <Btn className="lg:hidden" onClick={() => setShowLeft((v) => !v)}>
            Inbox
          </Btn>
          <Btn onClick={() => setShowRight((v) => !v)}>Account</Btn>
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-[250px_minmax(0,1fr)] xl:grid-cols-[250px_minmax(0,1fr)_300px]">
        <aside className={cn("h-fit rounded-xl border border-border bg-card p-3 lg:block", showLeft ? "block" : "hidden")} aria-label="Customer inbox">
          <p className="text-eyebrow mb-2">Customer Inbox</p>
          <SearchInput value={q} onChange={setQ} placeholder="Search conversations" />
          <ul className="mt-2 max-h-[70vh] space-y-1 overflow-y-auto">
            {inbox.length === 0 ? (
              <li className="py-6 text-center text-[12px] text-muted-foreground">
                {inboxLoaded ? "No conversations found." : "Loading conversations…"}
              </li>
            ) : (
              inbox.map((row) => (
                <li key={row.id}>
                  <Link
                    to={`/payflow/comms/replies/${row.id}`}
                    className={cn(
                      "block rounded-md border px-2.5 py-2",
                      row.id === detail.id ? "border-primary/40 bg-primary/5" : "border-transparent hover:bg-surface",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={cn("truncate text-[13px]", row.unread_count ? "font-semibold" : "font-medium")}>
                        {row.customer_name || row.customer_email}
                      </span>
                      {row.unread_count > 0 ? (
                        <span className="size-2 shrink-0 rounded-full bg-primary" aria-label={`${row.unread_count} unread`} />
                      ) : null}
                    </div>
                    <p className="truncate text-[12px] text-foreground">{row.subject || "(No subject)"}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{row.preview || "(No text)"}</p>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="text-[10.5px] text-muted-foreground">{elapsed(row.latest_received_at, now)}</span>
                      <span
                        className={cn(
                          "text-[10.5px] font-medium",
                          row.status === "Awaiting Agent Reply" ? "text-warning-foreground" : "text-muted-foreground",
                        )}
                      >
                        {row.status}
                      </span>
                    </div>
                    {row.intent ? (
                      <div className="mt-1">
                        <IntentBadge intent={row.intent} />
                      </div>
                    ) : null}
                  </Link>
                </li>
              ))
            )}
          </ul>
        </aside>

        <ConversationCenter
          key={detail.id}
          detail={detail}
          trail={trail}
          minutes={minutes}
          trailError={trailError}
          activity={activity}
          onDetail={applyDetail}
          onTrailRefresh={loadTrail}
          onReload={load}
        />

        <AccountSidebar
          className={cn("xl:block", showRight ? "block" : "hidden")}
          detail={detail}
          onReload={() => void load()}
          onHoldChange={(next) => {
            setDetail({ ...detail, ...next });
            // Whether this user may resume or hold comes from the server.
            void load();
          }}
        />
      </div>
    </div>
  );
}

function ConversationCenter({
  detail,
  trail,
  trailError,
  minutes,
  activity,
  onDetail,
  onTrailRefresh,
  onReload,
}: {
  detail: ConversationDetail;
  trail: TrailItem[] | null;
  trailError: string;
  minutes: number | null;
  activity: ActivityItem[];
  onDetail: (next: ConversationDetail) => void;
  onTrailRefresh: () => Promise<void>;
  onReload: () => Promise<void>;
}) {
  const { previewRole } = usePayFlowAccess();
  const actions = maskAllowedActions(detail.allowed_actions, previewRole);
  const [closing, setClosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [closedWhileWriting, setClosedWhileWriting] = useState(false);
  /** A new editor after an unconfirmed reply was settled: the saved draft is gone or back. */
  const [editorKey, setEditorKey] = useState(0);
  const trailEnd = useRef<HTMLDivElement>(null);
  const ack = detail.acknowledgment;
  const closed = detail.status === "Closed";
  const originalSender = trail?.find((item) => item.kind === "workflow" && item.from)?.from;

  useEffect(() => {
    if (!closed) setClosedWhileWriting(false);
  }, [closed]);

  async function refreshTrail() {
    if (actions.view_history) await onTrailRefresh();
  }

  async function doClose() {
    setBusy(true);
    setNotice("");
    try {
      onDetail(await closeConversation(detail.id, detail.version));
      void onReload();
    } catch (err) {
      setNotice(replyErrorText(err, "Could not close this conversation."));
      if (asReplyError(err)?.status === 409) await onReload();
    } finally {
      setClosing(false);
      setBusy(false);
    }
  }

  async function doReopen() {
    setBusy(true);
    setNotice("");
    try {
      onDetail(await reopenConversation(detail.id));
      void onReload();
    } catch (err) {
      setNotice(replyErrorText(err, "Could not reopen this conversation."));
      if (asReplyError(err)?.status === 409) await onReload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="min-w-0 space-y-4">
      <header className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="truncate text-[16px] font-semibold text-foreground">
              {detail.customer_name || detail.customer_email}
            </h1>
            <p className="text-[12px] text-muted-foreground">
              {detail.account_reference || detail.code} · {detail.client?.name}
            </p>
            <p className="mt-1 text-[13px] font-medium text-foreground">{detail.subject || "(No subject)"}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {detail.status !== "Closed" && actions.close ? (
              <Btn onClick={() => setClosing(true)}>Close Conversation</Btn>
            ) : null}
            {detail.status === "Closed" && actions.reopen ? (
              <Btn onClick={() => void doReopen()} disabled={busy}>
                Reopen Conversation
              </Btn>
            ) : null}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <StatusPill tone={conversationStatusTone(detail.status)} dot>
            {detail.status}
          </StatusPill>
          <span className="text-[11px] text-muted-foreground">Acknowledgment:</span>
          <span title={ack.reason || undefined}>
            <StatusPill tone={ackTone(ack, minutes)}>{ackText(ack, minutes)}</StatusPill>
          </span>
          {detail.reopened_at && detail.status !== "Closed" ? (
            <span title={fmtDateTime(detail.reopened_at)}>
              <StatusPill tone="info">
                {detail.reopened_by ? `Reopened by ${detail.reopened_by}` : "Reopened by customer reply"}
              </StatusPill>
            </span>
          ) : null}
          <IntentBadge intent={detail.intent} />
        </div>
        {ack.reason ? <p className="mt-2 text-[12px] text-muted-foreground">{ack.reason}</p> : null}
        {ack.status === "auto_acknowledged" && ack.at ? (
          <p className="mt-2 text-[12px] text-muted-foreground">
            The predefined acknowledgment was sent on {fmtDateTime(ack.at)}.
          </p>
        ) : null}
        {ack.status === "pending" && minutes != null ? (
          <p className={cn("mt-2 text-[12px]", minutes <= 5 || ack.urgent ? "font-semibold text-destructive" : "text-muted-foreground")}>
            The predefined acknowledgment will be sent in {minutes} minute{minutes === 1 ? "" : "s"} unless an agent replies first.
          </p>
        ) : null}
        {detail.status === "Closed" ? (
          <p className="mt-2 text-[12px] text-muted-foreground">
            Closed{detail.closed_by ? ` by ${detail.closed_by}` : ""}
            {detail.closed_at ? ` on ${fmtDateTime(detail.closed_at)}` : ""}. The full history remains available; a new customer reply reopens it.
          </p>
        ) : null}
        {notice ? <p className="mt-2 text-[12px] text-destructive">{notice}</p> : null}
      </header>

      <div className="rounded-xl border border-border bg-card p-4">
        <p className="text-eyebrow mb-3">Conversation trail · shared with all assigned agents and supervisors</p>
        {actions.view_history ? (
          trail === null ? (
            trailError ? (
              <div role="alert" className="space-y-2 text-[13px] text-destructive">
                <p>{trailError}</p>
                <Btn onClick={() => void onReload()}>Try again</Btn>
              </div>
            ) : (
              <div className="space-y-2" aria-busy="true">
                <Skeleton className="h-16" />
                <Skeleton className="h-16" />
              </div>
            )
          ) : trail.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">No messages in this conversation yet.</p>
          ) : (
            <ol className="space-y-3">
              {trail.map((message) => (
                <TrailBubble
                  key={message.id}
                  message={message}
                  customer={detail.customer_name || "Customer"}
                  conversationId={detail.id}
                  canReply={actions.reply}
                  onSettled={async (result) => {
                    onDetail(result.conversation);
                    setEditorKey((n) => n + 1);
                    await onReload();
                  }}
                  onReload={onReload}
                />
              ))}
            </ol>
          )
        ) : (
          <p className="text-[13px] text-muted-foreground">
            Your role can open this conversation, but it does not include complete conversation history.
          </p>
        )}
        <div ref={trailEnd} />
      </div>

      {closed ? (
        <div className="space-y-2 rounded-xl border border-border bg-card p-4 text-[13px] text-muted-foreground">
          {closedWhileWriting ? (
            <p role="alert" className="font-medium text-foreground">
              Your reply was not sent, because this conversation was closed while you were writing. Your draft is kept.
            </p>
          ) : null}
          <p>This conversation is closed. It reopens automatically when the customer replies again.</p>
          {closedWhileWriting && actions.reopen ? (
            <Btn variant="primary" onClick={() => void doReopen()} disabled={busy}>
              Reopen Conversation
            </Btn>
          ) : null}
        </div>
      ) : actions.reply ? (
        <ReplyComposer
          key={editorKey}
          detail={detail}
          canUseAi={actions.ai_draft}
          canCorrectIntent={actions.correct_intent}
          originalSender={originalSender}
          onSent={onDetail}
          onTrailRefresh={refreshTrail}
          onReview={() => trailEnd.current?.scrollIntoView({ behavior: "smooth", block: "end" })}
          onReload={onReload}
          onClosed={async () => {
            setClosedWhileWriting(true);
            await onReload();
          }}
        />
      ) : (
        <p className="rounded-xl border border-border bg-card p-4 text-[13px] text-muted-foreground">
          You can read this conversation, but your role does not allow sending customer responses for this Client.
        </p>
      )}

      {actions.view_audit ? <AuditTrail items={activity} /> : null}

      <Modal
        open={closing}
        onClose={() => !busy && setClosing(false)}
        title="Close Conversation"
        description="Close this conversation? The complete conversation history will remain available. Closing does not resume a workflow that is on hold."
        footer={
          <div className="flex justify-end gap-2">
            <Btn onClick={() => setClosing(false)} disabled={busy}>
              Cancel
            </Btn>
            <Btn variant="primary" onClick={() => void doClose()} disabled={busy}>
              {busy ? "Closing…" : "Close Conversation"}
            </Btn>
          </div>
        }
      >
        <p className="text-[13px] text-muted-foreground">Anyone assigned to this client will see the closed status.</p>
      </Modal>
    </section>
  );
}

function TrailBubble({
  message,
  customer,
  conversationId,
  canReply,
  onSettled,
  onReload,
}: {
  message: TrailItem;
  customer: string;
  conversationId: number;
  canReply: boolean;
  onSettled: (result: { conversation: ConversationDetail }) => Promise<void>;
  onReload: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fileError, setFileError] = useState("");
  const label =
    message.kind === "customer"
      ? `Customer — ${customer}`
      : message.kind === "workflow"
        ? message.sender_label || "PayFlow — Workflow Communication"
        : message.kind === "ack"
          ? "PayFlow — Automated Acknowledgment"
          : message.kind === "auto_reply"
            ? "Automatic reply"
            : message.sender_label || `Agent — ${message.agent_name || "Agent"}`;

  async function download(file: AttachmentInfo) {
    setFileError("");
    try {
      const blob = await downloadConversationAttachment(conversationId, file.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.file_name;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setFileError(replyErrorText(err, `Could not open ${file.file_name}.`));
    }
  }

  async function settle(outcome: "sent" | "not_sent") {
    if (message.message_id == null) return;
    setBusy(true);
    setError("");
    try {
      const result = await confirmReply(conversationId, message.message_id, outcome);
      await onSettled(result);
    } catch (err) {
      setError(replyErrorText(err, "Could not update this reply."));
      if (asReplyError(err)?.status === 409) await onReload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className={cn("rounded-lg border p-3", bubble[message.kind] || bubble.workflow)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <span className="text-[12px] font-semibold text-foreground">{label}</span>
        <span className="text-[11px] text-muted-foreground">{fmtDateTime(message.at)}</span>
      </div>
      <p className="text-[11px] text-muted-foreground">
        From {message.from || "—"} · To {message.to || "—"}
      </p>
      {message.subject ? <p className="mt-1 text-[12px] font-medium text-foreground">{message.subject}</p> : null}
      {message.sender_differs ? (
        <p className="mt-1 text-[12px] text-warning-foreground">
          This customer wrote from an address that is not on the account.
        </p>
      ) : null}
      <EmailContent text={message.text} fullText={message.full_text} html={message.html} />
      {message.kind === "customer" ? <IntentDetails info={message.intent} /> : null}
      <EmailAttachments files={message.attachments} onOpen={(file) => void download(file)} />
      {fileError ? <p className="mt-1 text-[12px] text-destructive">{fileError}</p> : null}
      {message.send_status === "failed" ? (
        <p className="mt-2 text-[12px] text-destructive">
          Not delivered{message.failure_reason ? `: ${message.failure_reason}` : "."}
        </p>
      ) : null}
      {message.send_status === "sending" ? (
        <p className="mt-2 text-[12px] text-muted-foreground">Sending…</p>
      ) : null}
      {message.response_minutes != null ? (
        <p className="mt-1 text-[11px] text-muted-foreground">Response time {message.response_minutes} min</p>
      ) : null}
      {message.send_status === "unconfirmed" && canReply && message.message_id != null ? (
        <div className="mt-2 rounded-md border border-warning/30 bg-warning/10 p-2 text-[12px]">
          <p>The email provider did not confirm whether this reply was sent. Did the customer get this email?</p>
          <div className="mt-2 flex gap-2">
            <Btn disabled={busy} onClick={() => void settle("sent")}>
              Yes, they received it
            </Btn>
            <Btn disabled={busy} onClick={() => void settle("not_sent")}>
              No, it was not sent
            </Btn>
          </div>
          {error ? <p className="mt-1 text-destructive">{error}</p> : null}
        </div>
      ) : null}
    </li>
  );
}

function AccountSidebar({
  detail,
  onHoldChange,
  onReload,
  className,
}: {
  detail: ConversationDetail;
  onReload: () => void;
  onHoldChange: (next: { workflow: ConversationWorkflow; hold: ConversationHold | null }) => void;
  className?: string;
}) {
  const { previewRole } = usePayFlowAccess();
  const actions = maskAllowedActions(detail.allowed_actions, previewRole);
  const { account, workflow } = detail;
  const hold = detail.hold ?? null;
  return (
    <aside className={cn("space-y-3", className)} aria-label="Customer account and workflow">
      <div className="rounded-lg border border-border bg-card p-3.5">
        <p className="text-eyebrow mb-1.5">Customer Account</p>
        <dl className="divide-y divide-border/60">
          <Line label="Customer">{account.customer_name || detail.customer_name || "—"}</Line>
          <Line label="Account Reference">{account.account_reference || "—"}</Line>
          <Line label="Client">{detail.client?.name || "—"}</Line>
          <Line label="Sub-Client / Portfolio">{detail.portfolio?.name || "—"}</Line>
          <Line label="Outstanding Balance">{formatMoney(account.outstanding_balance, account.currency)}</Line>
          <Line label="Delinquency Stage">{account.delinquency_stage || "—"}</Line>
          <Line label="Workflow Status">{hold ? "On Hold" : workflow?.status || account.collection_status || "—"}</Line>
        </dl>
        {account.payment_options?.length ? (
          <>
            <p className="mt-2 mb-1 text-[11px] font-medium text-muted-foreground">Payment options</p>
            <div className="flex flex-wrap gap-1.5">
              {account.payment_options.map((option) => (
                <StatusPill key={option.label} tone={option.enabled ? "success" : "neutral"}>
                  {option.label} · {option.enabled ? "Enabled" : "Unavailable"}
                </StatusPill>
              ))}
            </div>
          </>
        ) : null}
        <div className="mt-3 flex flex-col gap-1.5 text-[12.5px] font-semibold">
          {account.payment_link?.preview_url ? (
            <a href={account.payment_link.preview_url} target="_blank" rel="noreferrer" className="text-primary hover:underline">
              Open Payment Portal Link ↗
            </a>
          ) : (
            <span className="font-normal text-muted-foreground">
              {account.outstanding_balance > 0
                ? "No active payment portal link."
                : "No payment portal link — nothing is outstanding."}
            </span>
          )}
          <Link to={`/payflow/cases/${account.id}`} className="text-primary hover:underline">
            View Case Details →
          </Link>
        </div>
      </div>

      {detail.intent ? (
        <div className="rounded-lg border border-border bg-card p-3.5">
          <p className="text-eyebrow mb-1.5">Customer Intent</p>
          <IntentBadge intent={detail.intent} />
          <p className="mt-1.5 text-[11px] text-muted-foreground">
            AI Suggested
            {actions.reply && actions.correct_intent ? " · Confirm or change it when you send your reply." : ""}
          </p>
          <p className="mt-1.5 text-[11px] text-muted-foreground">
            Used to draft replies only. It never holds, resumes or changes a workflow.
          </p>
        </div>
      ) : null}

      <WorkflowHoldCard
        accountId={account.id}
        workflow={workflow}
        hold={hold}
        canHold={actions.hold}
        canResume={actions.resume}
        onChanged={onHoldChange}
        onReload={onReload}
      />
    </aside>
  );
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 py-1.5 text-[12px]">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium break-words text-foreground">{children}</dd>
    </div>
  );
}

function AuditTrail({ items }: { items: ActivityItem[] }) {
  return (
    <details className="rounded-xl border border-border bg-card p-4">
      <summary className="cursor-pointer text-[13px] font-semibold text-foreground">
        AI Interaction &amp; Audit Trail{" "}
        <span className="ml-1 text-[11px] font-normal text-muted-foreground">Read-only · supervisory</span>
      </summary>
      <p className="mt-2 text-[12px] text-muted-foreground">
        What happened in this conversation, including the AI&apos;s intent suggestions and the AI drafts agents asked for.
      </p>
      {items.length === 0 ? (
        <p className="mt-2 text-[12px] text-muted-foreground">No activity recorded yet.</p>
      ) : (
        <ol className="mt-3 space-y-2">
          {items.map((item, index) => (
            <li key={`${item.at}-${item.action}-${index}`} className="text-[12px]">
              <span className="font-medium text-foreground">{item.label}</span>
              <span className="text-muted-foreground">
                {" "}
                · {item.actor || "System"} · {fmtDateTime(item.at)}
              </span>
              {item.reason ? <span className="block text-muted-foreground">{item.reason}</span> : null}
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}
