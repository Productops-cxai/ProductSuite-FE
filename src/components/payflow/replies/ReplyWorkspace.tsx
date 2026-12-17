import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { usePayFlowAccess } from "../../../context/PayFlowAccessContext";
import { maskAllowedActions } from "../../../lib/role-preview";
import {
  asReplyError,
  closeConversation,
  confirmReply,
  deleteReplyAttachment,
  discardDraft,
  downloadConversationAttachment,
  getComposeOptions,
  getConversation,
  getConversationTrail,
  getDraft,
  listConversationActivity,
  listConversations,
  markConversationRead,
  reopenConversation,
  saveDraft,
  sendReply,
  uploadReplyAttachment,
} from "../../../api/replies";
import { Modal } from "../../ui/Modal";
import { Btn, EmptyState, SearchInput, Skeleton, StatusPill } from "../lovable/payflow-ui";
import { cn } from "../../../lib/utils";
import { RichText } from "./RichText";
import { WorkflowHoldCard } from "./WorkflowHoldCard";
import {
  ackMinutesLeft,
  ackText,
  ackTone,
  conversationStatusTone,
  elapsed,
  formatMoney,
  fmtDateTime,
  senderKey,
} from "./reply-format";
import type {
  ActivityItem,
  AttachmentInfo,
  ComposeOptions,
  ConversationDetail,
  ConversationHold,
  ConversationRow,
  ConversationWorkflow,
  TrailItem,
} from "../../../types/replies";

const bubble: Record<string, string> = {
  customer: "border-info/25 bg-info/5 mr-0 sm:mr-8",
  workflow: "border-border bg-surface ml-0 sm:ml-8",
  ack: "border-dashed border-border-strong bg-muted/40 ml-0 sm:ml-8",
  agent: "border-primary/25 bg-primary/5 ml-0 sm:ml-8",
  auto_reply: "border-border bg-muted/30 ml-0 sm:ml-8",
};

export function ReplyWorkspace({ conversationId }: { conversationId: number }) {
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [trail, setTrail] = useState<TrailItem[]>([]);
  const [inbox, setInbox] = useState<ConversationRow[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [showLeft, setShowLeft] = useState(false);
  const [showRight, setShowRight] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const [workflow, setWorkflow] = useState<ConversationWorkflow | null>(null);
  const [hold, setHold] = useState<ConversationHold | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const next = await getConversation(conversationId);
        if (cancelled) return;
        setDetail(next);
        setWorkflow(next.workflow);
        setHold(next.hold ?? null);
        setError("");
        const tasks: Promise<void>[] = [];
        if (next.allowed_actions.view_history) {
          tasks.push(
            getConversationTrail(conversationId).then(async (res) => {
              if (cancelled) return;
              setTrail(res.items || []);
              const last = [...(res.items || [])].reverse().find((item) => item.message_id != null);
              if (last?.message_id != null) {
                try {
                  await markConversationRead(conversationId, last.message_id);
                } catch {
                  /* reading is best-effort */
                }
              }
            }),
          );
        } else {
          setTrail([]);
        }
        if (next.allowed_actions.view_audit) {
          tasks.push(
            listConversationActivity(conversationId)
              .then((res) => {
                if (!cancelled) setActivity(res.items || []);
              })
              .catch(() => {
                if (!cancelled) setActivity([]);
              }),
          );
        } else {
          setActivity([]);
        }
        tasks.push(
          listConversations({ page: 1, page_size: 40 })
            .then((res) => {
              if (!cancelled) setInbox(res.items || []);
            })
            .catch(() => {
              if (!cancelled) setInbox([]);
            }),
        );
        await Promise.all(tasks);
        if (!cancelled) setNow(Date.now());
      } catch (err) {
        if (!cancelled) {
          setDetail(null);
          setError(err instanceof Error ? err.message : "Conversation not available");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load(false);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(true);
    }, 20_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [conversationId]);

  if (loading && !detail) {
    return (
      <div className="space-y-3" aria-busy="true">
        <Skeleton className="h-10" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (!detail) {
    return (
      <EmptyState
        title="Conversation not available"
        description={error || "It may belong to a client or portfolio you are not assigned to."}
        action={
          <Link to="/payflow/comms?tab=replies">
            <Btn>Back to Customer Replies</Btn>
          </Link>
        }
      />
    );
  }

  const needle = q.trim().toLowerCase();
  const inboxRows = inbox.filter(
    (row) =>
      !needle ||
      `${row.customer_name || ""} ${row.subject || ""} ${row.account_reference || ""} ${row.code}`
        .toLowerCase()
        .includes(needle),
  );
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
            {inboxRows.length === 0 ? (
              <li className="py-6 text-center text-[12px] text-muted-foreground">No conversations found.</li>
            ) : (
              inboxRows.map((row) => (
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
                      {row.unread_count > 0 ? <span className="size-2 shrink-0 rounded-full bg-primary" /> : null}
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
          activity={activity}
          onDetail={setDetail}
          onTrail={setTrail}
        />

        <AccountSidebar
          className={cn("xl:block", showRight ? "block" : "hidden")}
          detail={detail}
          workflow={workflow}
          hold={hold}
          onHoldChange={(next) => {
            setWorkflow(next.workflow);
            setHold(next.hold);
          }}
        />
      </div>
    </div>
  );
}

function ConversationCenter({
  detail,
  trail,
  minutes,
  activity,
  onDetail,
  onTrail,
}: {
  detail: ConversationDetail;
  trail: TrailItem[];
  minutes: number | null;
  activity: ActivityItem[];
  onDetail: (next: ConversationDetail) => void;
  onTrail: (items: TrailItem[]) => void;
}) {
  const { previewRole } = usePayFlowAccess();
  const actions = maskAllowedActions(detail.allowed_actions, previewRole);
  const [closing, setClosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const ack = detail.acknowledgment;

  async function refreshTrail() {
    if (!actions.view_history) return;
    const res = await getConversationTrail(detail.id);
    onTrail(res.items || []);
  }

  async function doClose() {
    setBusy(true);
    setNotice("");
    try {
      const next = await closeConversation(detail.id, detail.version);
      onDetail(next);
      setClosing(false);
    } catch (err) {
      const parsed = asReplyError(err);
      setNotice(parsed?.message || "Could not close this conversation.");
      if (parsed?.code === "conversation_changed") {
        const fresh = await getConversation(detail.id).catch(() => null);
        if (fresh) onDetail(fresh);
        await refreshTrail().catch(() => undefined);
      }
    } finally {
      setBusy(false);
    }
  }

  async function doReopen() {
    setBusy(true);
    setNotice("");
    try {
      onDetail(await reopenConversation(detail.id));
    } catch (err) {
      setNotice(asReplyError(err)?.message || "Could not reopen this conversation.");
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
            <StatusPill tone="info">Reopened by customer reply</StatusPill>
          ) : null}
        </div>
        {ack.reason ? <p className="mt-2 text-[12px] text-muted-foreground">{ack.reason}</p> : null}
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
          trail.length === 0 ? (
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
                    await refreshTrail();
                  }}
                />
              ))}
            </ol>
          )
        ) : (
          <p className="text-[13px] text-muted-foreground">
            Your role can open this conversation, but it does not include complete conversation history.
          </p>
        )}
      </div>

      {detail.status === "Closed" ? (
        <p className="rounded-xl border border-border bg-card p-4 text-[13px] text-muted-foreground">
          This conversation is closed. It reopens automatically when the customer replies again.
        </p>
      ) : actions.reply ? (
        <Composer detail={detail} onSent={onDetail} onTrailRefresh={refreshTrail} />
      ) : (
        <p className="rounded-xl border border-border bg-card p-4 text-[13px] text-muted-foreground">
          You can read this conversation, but your role does not allow sending customer responses for this client.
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
}: {
  message: TrailItem;
  customer: string;
  conversationId: number;
  canReply: boolean;
  onSettled: (result: { conversation: ConversationDetail }) => Promise<void>;
}) {
  const [full, setFull] = useState(false);
  const [html, setHtml] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const text = full ? message.full_text : message.text;
  const label =
    message.kind === "customer"
      ? `Customer — ${customer}`
      : message.kind === "workflow"
        ? "PayFlow — Workflow Communication"
        : message.kind === "ack"
          ? "PayFlow — Automated Acknowledgment"
          : message.kind === "auto_reply"
            ? "Automatic reply"
            : message.sender_label || `Agent — ${message.agent_name || "Agent"}`;

  async function download(file: AttachmentInfo) {
    const blob = await downloadConversationAttachment(conversationId, file.id);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.file_name;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function settle(outcome: "sent" | "not_sent") {
    if (message.message_id == null) return;
    setBusy(true);
    setError("");
    try {
      const result = await confirmReply(conversationId, message.message_id, outcome);
      await onSettled(result);
    } catch (err) {
      setError(asReplyError(err)?.message || "Could not update this reply.");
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
      <div className="mt-1.5">
        {text?.trim() ? <RichText text={text} /> : <p className="text-[13px] text-muted-foreground">(No text)</p>}
      </div>
      {message.full_text && message.full_text !== message.text ? (
        <button type="button" className="mt-1 text-[12px] font-semibold text-primary" onClick={() => setFull((v) => !v)}>
          {full ? "Show customer words" : "Show full email"}
        </button>
      ) : null}
      {message.html ? (
        <div className="mt-2">
          <button type="button" className="text-[12px] font-semibold text-primary" onClick={() => setHtml((v) => !v)}>
            {html ? "Hide formatted email" : "Show formatted email"}
          </button>
          {html ? (
            <iframe
              title="Formatted email"
              sandbox=""
              srcDoc={message.html}
              className="mt-2 h-48 w-full rounded border border-border bg-white"
            />
          ) : null}
        </div>
      ) : null}
      {message.attachments?.length ? (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {message.attachments.map((file) => (
            <li key={file.id} className="rounded border border-border bg-card px-2 py-0.5 text-[11px]">
              {file.status === "refused" ? (
                <span>
                  {file.file_name} — {file.refused_reason || "Refused"}
                </span>
              ) : (
                <button type="button" className="font-medium text-primary" onClick={() => void download(file)}>
                  {file.file_name}
                </button>
              )}
              {file.status === "not_scanned" ? (
                <span className="ml-1 text-muted-foreground">not scanned for viruses</span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {message.send_status === "failed" && message.failure_reason ? (
        <p className="mt-2 text-[12px] text-destructive">{message.failure_reason}</p>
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

function Composer({
  detail,
  onSent,
  onTrailRefresh,
}: {
  detail: ConversationDetail;
  onSent: (next: ConversationDetail) => void;
  onTrailRefresh: () => Promise<void>;
}) {
  const { hasClientPermission } = usePayFlowAccess();
  const canAi = hasClientPermission("generate_ai_drafts", detail.client?.id);
  const [options, setOptions] = useState<ComposeOptions | null>(null);
  const [sender, setSender] = useState("default");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<AttachmentInfo[]>([]);
  const [ready, setReady] = useState(false);
  const [sending, setSending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<string[]>([]);
  const [preview, setPreview] = useState(false);
  const [needsReview, setNeedsReview] = useState(false);
  const [reviewText, setReviewText] = useState("");
  const expectedVersion = useRef(detail.version);
  const seenAgent = useRef(detail.last_agent_reply?.at || "");
  const idempotency = useRef<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    expectedVersion.current = detail.version;
    let cancelled = false;
    Promise.all([getComposeOptions(detail.id), getDraft(detail.id)])
      .then(([compose, draft]) => {
        if (cancelled) return;
        setOptions(compose);
        const initialSender = draft.sender_identity_id ?? compose.senders.find((s) => s.is_default)?.id ?? null;
        setSender(senderKey(initialSender));
        setSubject(draft.subject || compose.default_subject || "");
        setBody(draft.body || "");
        setFiles(draft.attachments || []);
        setReady(true);
      })
      .catch((err: unknown) => {
        if (!cancelled) setNotice({ ok: false, text: err instanceof Error ? err.message : "Could not open the editor." });
      });
    return () => {
      cancelled = true;
    };
  }, [detail.id]);

  useEffect(() => {
    const stamp = detail.last_agent_reply?.at || "";
    if (!ready) {
      seenAgent.current = stamp;
      expectedVersion.current = detail.version;
      return;
    }
    if (detail.version > expectedVersion.current && body.trim()) {
      const name = detail.last_agent_reply?.user_name;
      setReviewText(
        stamp !== seenAgent.current && name
          ? `${name} replied while you were writing. Review the latest response before sending.`
          : "This conversation changed. Review the latest messages before sending.",
      );
      setNeedsReview(true);
    } else if (detail.version !== expectedVersion.current && !body.trim()) {
      expectedVersion.current = detail.version;
      seenAgent.current = stamp;
    }
  }, [detail.version, detail.last_agent_reply, ready, body]);

  useEffect(() => {
    if (!ready) return;
    const handle = window.setTimeout(() => {
      const picked = options?.senders.find((s) => senderKey(s.id) === sender);
      void saveDraft(detail.id, {
        sender_identity_id: picked?.id ?? null,
        subject,
        body,
      }).catch(() => undefined);
    }, 800);
    return () => window.clearTimeout(handle);
  }, [ready, subject, body, sender, detail.id, options]);

  function wrap(mark: string) {
    const el = area.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const next =
      mark === "- "
        ? `${body.slice(0, start)}- ${body.slice(start)}`
        : `${body.slice(0, start)}${mark}${body.slice(start, end) || "text"}${mark}${body.slice(end)}`;
    setBody(next);
    el.focus();
  }

  async function onFiles(list: FileList | null) {
    if (!list?.length) return;
    setNotice(null);
    for (const file of Array.from(list)) {
      try {
        const saved = await uploadReplyAttachment(detail.id, file);
        setFiles((prev) => [...prev, saved]);
      } catch (err) {
        setNotice({ ok: false, text: asReplyError(err)?.message || `Could not attach ${file.name}` });
        break;
      }
    }
    if (fileInput.current) fileInput.current.value = "";
  }

  async function removeFile(id: number) {
    try {
      const draft = await deleteReplyAttachment(detail.id, id);
      setFiles(draft.attachments || []);
    } catch (err) {
      setNotice({ ok: false, text: asReplyError(err)?.message || "Could not remove the file." });
    }
  }

  async function saveNow() {
    setSaving(true);
    try {
      const picked = options?.senders.find((s) => senderKey(s.id) === sender);
      await saveDraft(detail.id, { sender_identity_id: picked?.id ?? null, subject, body });
      setNotice({ ok: true, text: "Draft saved. Only you can see it until it is sent." });
    } catch (err) {
      setNotice({ ok: false, text: asReplyError(err)?.message || "Could not save the draft." });
    } finally {
      setSaving(false);
    }
  }

  async function discard() {
    try {
      const draft = await discardDraft(detail.id);
      setBody("");
      setSubject(draft.subject || options?.default_subject || "");
      setFiles([]);
      setFieldErrors([]);
      setNotice(null);
    } catch (err) {
      setNotice({ ok: false, text: asReplyError(err)?.message || "Could not discard the draft." });
    }
  }

  async function send() {
    if (sending || needsReview) return;
    setFieldErrors([]);
    setNotice(null);
    if (!body.trim() && files.length === 0) {
      setFieldErrors(["Write a message before sending."]);
      return;
    }
    if (!idempotency.current) idempotency.current = crypto.randomUUID();
    const picked = options?.senders.find((s) => senderKey(s.id) === sender);
    setSending(true);
    try {
      const result = await sendReply(detail.id, {
        subject,
        body,
        sender_identity_id: picked?.id ?? null,
        attachment_ids: files.map((file) => file.id),
        include_payment_link: false,
        expected_version: expectedVersion.current,
        idempotency_key: idempotency.current,
      });
      idempotency.current = null;
      setBody("");
      setFiles([]);
      expectedVersion.current = result.conversation.version;
      onSent(result.conversation);
      await onTrailRefresh();
      setNotice({ ok: true, text: "Reply sent and added to the shared conversation trail." });
    } catch (err) {
      const parsed = asReplyError(err);
      if (!parsed) {
        setNotice({ ok: false, text: "The network failed before we knew the result. Send again to retry this same reply." });
      } else if (parsed.code === "conversation_changed") {
        idempotency.current = null;
        const current = parsed.errors[0]?.current_version;
        const name = parsed.errors[0]?.last_agent_reply?.user_name;
        setReviewText(name ? `${name} replied while you were writing. Review the latest response before sending.` : parsed.message);
        setNeedsReview(true);
        const fresh = await getConversation(detail.id).catch(() => null);
        if (fresh) {
          onSent(fresh);
          if (current == null) expectedVersion.current = fresh.version;
        }
        await onTrailRefresh().catch(() => undefined);
        if (current != null) expectedVersion.current = current;
      } else if (parsed.code === "reply_not_sent") {
        idempotency.current = null;
        setNotice({ ok: false, text: parsed.message || "The reply was not sent. Try again." });
      } else if (parsed.code === "reply_unconfirmed") {
        idempotency.current = null;
        setNotice({ ok: false, text: parsed.message });
        await onTrailRefresh().catch(() => undefined);
      } else if (parsed.errors.length) {
        idempotency.current = null;
        setFieldErrors(parsed.errors.map((item) => item.message || parsed.message));
      } else {
        idempotency.current = parsed.code === "reply_in_progress" ? idempotency.current : null;
        setNotice({ ok: false, text: parsed.message });
      }
    } finally {
      setSending(false);
    }
  }

  const input = "mt-1 h-8 w-full rounded-md border border-border bg-card px-2.5 text-[13px] text-foreground outline-none focus:border-primary";

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-eyebrow">Reply</p>
        <div className="flex items-center gap-1.5 text-[11px]">
          <span className="rounded-full border border-primary/30 bg-primary/5 px-2 py-0.5 font-medium text-primary">Email</span>
          <span className="rounded-full border border-border px-2 py-0.5 text-muted-foreground">SMS · Coming Soon</span>
        </div>
      </div>
      {needsReview ? (
        <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-[12.5px]">
          <span>{reviewText}</span>
          <Btn
            onClick={() => {
              setNeedsReview(false);
              seenAgent.current = detail.last_agent_reply?.at || "";
              expectedVersion.current = detail.version;
            }}
          >
            Review Latest Response
          </Btn>
        </div>
      ) : null}
      {options?.restriction ? (
        <p className="mb-3 rounded-md border border-destructive/20 bg-destructive/5 px-3 py-2 text-[12px] text-destructive">
          {options.restriction.reason}
          {options.restriction.next_at ? ` Next allowed ${fmtDateTime(options.restriction.next_at)}.` : ""}
        </p>
      ) : null}
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-[11px] font-medium text-muted-foreground">
          From Email
          <select
            aria-label="From Email"
            value={sender}
            onChange={(e) => setSender(e.target.value)}
            disabled={!options?.senders.length}
            className={input}
          >
            {!options?.senders.length ? <option value="default">No eligible sender</option> : null}
            {options?.senders.map((item) => (
              <option key={senderKey(item.id)} value={senderKey(item.id)}>
                {item.email}
                {item.name ? ` · ${item.name}` : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="text-[11px] font-medium text-muted-foreground">
          To Email
          <input aria-label="To Email" value={options?.to_email || detail.customer_email} readOnly className={cn(input, "bg-surface")} />
        </label>
        <label className="text-[11px] font-medium text-muted-foreground sm:col-span-2">
          Subject
          <input aria-label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} className={input} />
        </label>
        <p className="text-[11px] text-muted-foreground sm:col-span-2">
          The Reply-To address is set automatically from the client&apos;s active reply domain.
        </p>
      </div>
      <div className="mt-3 rounded-md border border-border focus-within:border-primary">
        <div className="flex flex-wrap items-center gap-1 border-b border-border px-2 py-1">
          <FormatButton label="Bold" onClick={() => wrap("**")}>B</FormatButton>
          <FormatButton label="Italic" onClick={() => wrap("_")}>I</FormatButton>
          <FormatButton label="Bullet list" onClick={() => wrap("- ")}>•</FormatButton>
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            className="ml-1 inline-flex h-7 items-center rounded px-2 text-[12px] text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            Attach
          </button>
          <input ref={fileInput} type="file" hidden onChange={(e) => void onFiles(e.target.files)} />
          {canAi ? (
            <button
              type="button"
              disabled
              title="AI drafts are not available yet"
              className="ml-auto inline-flex h-7 items-center rounded-md border border-border px-2.5 text-[12px] font-semibold text-muted-foreground"
            >
              AI Suggest Reply
            </button>
          ) : null}
        </div>
        <textarea
          ref={area}
          aria-label="Message"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={9}
          placeholder="Write your reply. Nothing is sent until you choose Send Reply."
          className="block w-full resize-y bg-transparent p-3 text-[13px] leading-relaxed text-foreground outline-none"
        />
      </div>
      {files.length > 0 ? (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {files.map((file) => (
            <li key={file.id} className="inline-flex items-center gap-1 rounded border border-border bg-surface px-2 py-0.5 text-[11px]">
              {file.file_name}
              <button type="button" aria-label={`Remove ${file.file_name}`} onClick={() => void removeFile(file.id)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {fieldErrors.map((item) => (
        <p key={item} role="alert" className="mt-2 rounded-md border border-destructive/20 bg-destructive/5 px-2.5 py-1.5 text-[12px] text-destructive">
          {item}
        </p>
      ))}
      {notice ? (
        <p
          role="status"
          className={cn(
            "mt-2 rounded-md border px-2.5 py-1.5 text-[12px]",
            notice.ok ? "border-success/20 bg-success/10 text-success" : "border-destructive/20 bg-destructive/10 text-destructive",
          )}
        >
          {notice.text}
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <Btn onClick={() => void saveNow()} disabled={saving || !body.trim()}>
            {saving ? "Saving…" : "Save Draft"}
          </Btn>
          <Btn variant="ghost" onClick={() => void discard()} disabled={!body.trim() && files.length === 0}>
            Discard Draft
          </Btn>
          <Btn onClick={() => setPreview(true)} disabled={!body.trim()}>
            Preview
          </Btn>
        </div>
        <Btn variant="primary" onClick={() => void send()} disabled={sending || needsReview || Boolean(options?.restriction)}>
          {sending ? "Sending…" : "Send Reply"}
        </Btn>
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">
        Replies are sent only when you choose Send Reply. AI never sends a customer response. The acknowledgment is sent by PayFlow, not from this screen.
      </p>
      <Modal
        open={preview}
        onClose={() => setPreview(false)}
        size="wide"
        title="Preview reply"
        description={`To ${options?.to_email || detail.customer_email}`}
      >
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="mb-2 text-[13px] font-semibold">{subject}</p>
          <RichText text={body} />
          {files.length > 0 ? (
            <p className="mt-3 text-[11px] text-muted-foreground">
              Attachments: {files.map((file) => file.file_name).join(", ")}
            </p>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}

function FormatButton({ label, onClick, children }: { label: string; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="grid size-7 place-items-center rounded text-[12px] font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"
    >
      {children}
    </button>
  );
}

function AccountSidebar({
  detail,
  workflow,
  hold,
  onHoldChange,
  className,
}: {
  detail: ConversationDetail;
  workflow: ConversationWorkflow | null;
  hold: ConversationHold | null;
  onHoldChange: (next: { workflow: ConversationWorkflow; hold: ConversationHold | null }) => void;
  className?: string;
}) {
  const { previewRole } = usePayFlowAccess();
  const actions = maskAllowedActions(detail.allowed_actions, previewRole);
  const account = detail.account;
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
            <span className="font-normal text-muted-foreground">No active payment portal link.</span>
          )}
          <Link to={`/payflow/cases/${account.id}`} className="text-primary hover:underline">
            View Case Details →
          </Link>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-card p-3.5">
        <p className="text-eyebrow mb-1.5">Customer Intent</p>
        <p className="text-[13px] font-semibold text-foreground">{detail.intent || "Not available yet"}</p>
        <p className="mt-1 text-[11px] text-muted-foreground">
          AI intent and assisted drafts are not available yet. Intent never holds, resumes, or changes a workflow.
        </p>
      </div>

      <WorkflowHoldCard
        accountId={account.id}
        workflow={workflow}
        hold={hold}
        canHold={actions.hold}
        canResume={actions.resume}
        onChanged={onHoldChange}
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
        AI draft history is not available yet. This list is the conversation activity recorded by PayFlow.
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
