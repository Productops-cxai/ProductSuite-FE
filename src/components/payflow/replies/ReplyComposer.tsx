import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  asReplyError,
  deleteReplyAttachment,
  discardDraft,
  getComposeOptions,
  getConversation,
  getDraft,
  requestAiDraft,
  saveDraft,
  sendReply,
  uploadReplyAttachment,
  type ReplyFieldError,
} from "../../../api/replies";
import { cn } from "../../../lib/utils";
import {
  REPLY_INTENTS,
  type AiDraftRequest,
  type AttachmentInfo,
  type ComposeOptions,
  type ConversationAccount,
  type ConversationDetail,
} from "../../../types/replies";
import { Modal } from "../../ui/Modal";
import { Btn, Field, Skeleton, TextArea } from "../lovable/payflow-ui";
import { IntentBadge, SparkleIcon } from "./ReplyIntent";
import { RichText } from "./RichText";
import { fmtDateTime, replyErrorText, senderKey } from "./reply-format";

const ACCEPTED_FILES = ".pdf,.png,.jpg,.jpeg,.docx,.xlsx,.csv,.txt";
const AI_UNAVAILABLE =
  "AI assistance is unavailable right now. You can still write your reply manually, or try AI Suggest Reply again.";
const FIELDS_WITH_A_PLACE = ["subject", "sender_identity_id", "body", "include_payment_link", "intent", "ai_draft_id"];

/** The AI draft the text started from. The texts are unknown after a reload: only the id is saved. */
interface AiSource {
  id: number;
  reference?: string;
  subject?: string;
  body?: string;
  fallback?: boolean;
}

/** The same rule the API applies on Send. A link the customer already has is not needed: Send makes one. */
function paymentLinkPossible(account: ConversationAccount) {
  const status = (account.collection_status || "").trim().toLowerCase();
  return account.outstanding_balance > 0 && !["resolved", "closed", "ineligible", "paid"].includes(status);
}

/** The API's draft has no field for this choice, so this browser tab remembers it. */
const linkChoice = {
  key: (id: number) => `payflow.replyPaymentLink.${id}`,
  read(id: number): boolean | null {
    try {
      const value = sessionStorage.getItem(this.key(id));
      return value === null ? null : value === "1";
    } catch {
      return null;
    }
  },
  write(id: number, value: boolean | null) {
    try {
      if (value === null) sessionStorage.removeItem(this.key(id));
      else sessionStorage.setItem(this.key(id), value ? "1" : "0");
    } catch {
      /* session storage can be blocked */
    }
  },
};

export function ReplyComposer({
  detail,
  canUseAi,
  canCorrectIntent,
  originalSender,
  onSent,
  onTrailRefresh,
  onReview,
  onReload,
  onClosed,
}: {
  detail: ConversationDetail;
  canUseAi: boolean;
  canCorrectIntent: boolean;
  /** The address our first email came from, when the user may see the trail. */
  originalSender?: string | null;
  onSent: (next: ConversationDetail) => void;
  onTrailRefresh: () => Promise<void>;
  onReview: () => void;
  onReload: () => Promise<void>;
  /** Someone closed the conversation meanwhile. The draft is saved. */
  onClosed: () => Promise<void>;
}) {
  const [options, setOptions] = useState<ComposeOptions | null>(null);
  const [sender, setSender] = useState("default");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<AttachmentInfo[]>([]);
  const [aiSource, setAiSource] = useState<AiSource | null>(null);
  const [includeLink, setIncludeLink] = useState(false);
  const [checkLink, setCheckLink] = useState(false);
  const [intentChoice, setIntentChoice] = useState<string | null>(null);

  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [loadTick, setLoadTick] = useState(0);
  const [sending, setSending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiRefused, setAiRefused] = useState(false);
  const [aiError, setAiError] = useState("");
  const [saveFailed, setSaveFailed] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<ReplyFieldError[]>([]);
  const [blocked, setBlocked] = useState<{ text: string; nextAt: string | null } | null>(null);
  const [preview, setPreview] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [note, setNote] = useState("");
  const [needsReview, setNeedsReview] = useState(false);
  const [reviewText, setReviewText] = useState("");

  const expectedVersion = useRef(detail.version);
  const seenAgent = useRef(detail.last_agent_reply?.at || "");
  /** One key per press of Send; the same one only when the same request is repeated. */
  const attempt = useRef<{ key: string; request: string } | null>(null);
  const clockOffset = useRef(0);
  const saved = useRef("");
  const lastSave = useRef<Promise<unknown>>(Promise.resolve());
  const alive = useRef(true);
  const area = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const picked = options?.senders.find((item) => senderKey(item.id) === sender);
  const draft = {
    sender_identity_id: picked?.id ?? null,
    subject,
    body,
    ai_draft_id: aiSource?.id ?? null,
  };
  const snapshot = JSON.stringify(draft);
  const latest = useRef({ ready, sending, draft, snapshot });
  latest.current = { ready, sending, draft, snapshot };

  const canLink = paymentLinkPossible(detail.account);
  const suggested = detail.intent && detail.intent !== "Unclear" ? detail.intent : "";
  const intent = canCorrectIntent ? (intentChoice ?? suggested) : suggested;
  const canAi = canUseAi && !aiRefused;
  const aiUntouched = Boolean(aiSource?.body) && aiSource?.body === body && aiSource?.subject === subject;
  const aiEdited = Boolean(aiSource?.body) && !aiUntouched;
  const replacesText = Boolean(body.trim()) && !aiUntouched;
  const waitUntil = blocked?.nextAt || options?.restriction?.next_at || null;
  const cannotSendNow = Boolean(options?.restriction) || Boolean(blocked?.nextAt);

  /* ---------------- Loading and saving the draft ---------------- */

  function persist(value: typeof draft) {
    const run = saveDraft(detail.id, value).then((res) => {
      saved.current = JSON.stringify(value);
      return res;
    });
    lastSave.current = run.catch(() => undefined);
    return run;
  }

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      // Leaving, or someone closed the conversation: keep what was typed since the last autosave.
      const now = latest.current;
      if (now.ready && !now.sending && now.snapshot !== saved.current) {
        void saveDraft(detail.id, now.draft).catch(() => undefined);
      }
    };
  }, [detail.id]);

  useEffect(() => {
    let cancelled = false;
    setLoadError("");
    Promise.all([getComposeOptions(detail.id), getDraft(detail.id)])
      .then(([compose, own]) => {
        if (cancelled) return;
        const hasOwn = own.sender_identity_id != null && compose.senders.some((s) => s.id === own.sender_identity_id);
        const usual = compose.senders.find((s) => s.is_default) ?? compose.senders[0];
        const senderId = hasOwn ? own.sender_identity_id : (usual?.id ?? null);
        const startSubject = own.subject || compose.default_subject || "";
        const link = linkChoice.read(detail.id);
        setOptions(compose);
        setSender(senderKey(senderId));
        setSubject(startSubject);
        setBody(own.body || "");
        setFiles(own.attachments || []);
        setAiSource(own.ai_draft_id != null ? { id: own.ai_draft_id } : null);
        setIncludeLink(Boolean(own.body && link));
        setCheckLink(own.ai_draft_id != null && link === null);
        saved.current = JSON.stringify({
          sender_identity_id: senderId ?? null,
          subject: startSubject,
          body: own.body || "",
          ai_draft_id: own.ai_draft_id ?? null,
        });
        setReady(true);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(replyErrorText(err, "Could not open the editor."));
      });
    return () => {
      cancelled = true;
    };
  }, [detail.id, loadTick]);

  useEffect(() => {
    if (!ready || sending || snapshot === saved.current) return;
    const handle = window.setTimeout(() => {
      const value = latest.current.draft;
      persist(value)
        .then(() => setSaveFailed(false))
        .catch((err: unknown) => {
          // The AI draft is gone: keep the text as the agent's own.
          if (value.ai_draft_id != null && asReplyError(err)?.status === 404) setAiSource(null);
          else setSaveFailed(true);
        });
    }, 800);
    return () => window.clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, sending, snapshot, detail.id]);

  /* ---------------- What changed around the agent ---------------- */

  useEffect(() => {
    const server = Date.parse(detail.server_time);
    if (!Number.isNaN(server)) clockOffset.current = server - Date.now();
  }, [detail.server_time]);

  // A new customer email is a new question: start again from the AI's reading of it.
  useEffect(() => {
    setIntentChoice(null);
  }, [detail.latest_received_at]);

  useEffect(() => {
    const stamp = detail.last_agent_reply?.at || "";
    if (!ready || (detail.version !== expectedVersion.current && !body.trim())) {
      expectedVersion.current = detail.version;
      seenAgent.current = stamp;
      setNeedsReview(false);
      return;
    }
    if (detail.version > expectedVersion.current) {
      setReviewText(changedText(stamp !== seenAgent.current ? detail.last_agent_reply?.user_name || "" : null));
      setNeedsReview(true);
    }
  }, [detail.version, detail.last_agent_reply, ready, body]);

  // Not allowed to send yet: look again when the time has come.
  useEffect(() => {
    if (!waitUntil) return;
    const timer = window.setInterval(() => {
      if (Date.now() + clockOffset.current < Date.parse(waitUntil)) return;
      setBlocked(null);
      getComposeOptions(detail.id)
        .then((next) => {
          if (alive.current) setOptions(next);
        })
        .catch(() => undefined);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [waitUntil, detail.id]);

  /* ---------------- Editing ---------------- */

  function changeBody(next: string) {
    setBody(next);
    if (!next.trim()) setAiSource(null);
  }

  function changeLink(next: boolean) {
    setIncludeLink(next);
    setCheckLink(false);
    linkChoice.write(detail.id, next);
  }

  function wrap(mark: string) {
    const el = area.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    setBody(
      mark === "- "
        ? `${body.slice(0, start)}- ${body.slice(start)}`
        : `${body.slice(0, start)}${mark}${body.slice(start, end) || "text"}${mark}${body.slice(end)}`,
    );
    el.focus();
  }

  async function onFiles(list: FileList | null) {
    const chosen = Array.from(list || []);
    if (fileInput.current) fileInput.current.value = "";
    if (!chosen.length) return;
    setNotice(null);
    setUploading(true);
    const refused: string[] = [];
    // One at a time: the API counts the total size after each file.
    for (const file of chosen) {
      try {
        const stored = await uploadReplyAttachment(detail.id, file);
        setFiles((prev) => [...prev, stored]);
      } catch (err) {
        refused.push(`${file.name}: ${replyErrorText(err, "could not be attached.")}`);
      }
    }
    setUploading(false);
    if (refused.length) setNotice({ ok: false, text: refused.join(" ") });
  }

  async function removeFile(id: number) {
    try {
      const next = await deleteReplyAttachment(detail.id, id);
      setFiles(next.attachments || []);
    } catch (err) {
      setNotice({ ok: false, text: replyErrorText(err, "Could not remove the file.") });
    }
  }

  async function saveNow() {
    setSaving(true);
    try {
      await persist(draft);
      setSaveFailed(false);
      setNotice({ ok: true, text: "Draft saved. Only you can see it until it is sent." });
    } catch (err) {
      setNotice({ ok: false, text: replyErrorText(err, "Could not save the draft.") });
    } finally {
      setSaving(false);
    }
  }

  /** An empty editor, without saving that emptiness as a new draft. */
  function clearEditor() {
    const nextSubject = options?.default_subject || "";
    setSubject(nextSubject);
    setBody("");
    setFiles([]);
    setAiSource(null);
    setIncludeLink(false);
    setCheckLink(false);
    setIntentChoice(null);
    setFieldErrors([]);
    setBlocked(null);
    setAiError("");
    setSaveFailed(false);
    linkChoice.write(detail.id, null);
    saved.current = JSON.stringify({
      sender_identity_id: picked?.id ?? null,
      subject: nextSubject,
      body: "",
      ai_draft_id: null,
    });
  }

  async function discard() {
    try {
      await lastSave.current;
      await discardDraft(detail.id);
      clearEditor();
      setNotice(null);
    } catch (err) {
      setNotice({ ok: false, text: replyErrorText(err, "Could not discard the draft.") });
    }
  }

  /* ---------------- AI draft ---------------- */

  async function generate(request: AiDraftRequest = {}) {
    setConfirmReplace(false);
    setRegenerating(false);
    setAiError("");
    setNotice(null);
    setAiBusy(true);
    try {
      const next = await requestAiDraft(detail.id, request);
      if (!alive.current) return;
      const nextSubject = next.subject || subject;
      setSubject(nextSubject);
      setBody(next.body);
      setAiSource({
        id: next.id,
        reference: next.reference,
        subject: nextSubject,
        body: next.body,
        fallback: next.source === "fallback",
      });
      changeLink(next.include_payment_link);
      setFieldErrors([]);
      setNote("");
    } catch (err) {
      if (!alive.current) return;
      const parsed = asReplyError(err);
      if (parsed?.code === "conversation_closed") {
        await persist(draft).catch(() => undefined);
        await onClosed();
        return;
      }
      if (parsed?.status === 403) {
        setAiRefused(true);
        setAiError("You do not have permission to use AI drafts for this client.");
        return;
      }
      setAiError(parsed?.message || AI_UNAVAILABLE);
    } finally {
      if (alive.current) setAiBusy(false);
    }
  }

  /* ---------------- Send ---------------- */

  async function send() {
    if (!ready || sending || uploading || aiBusy || needsReview || cannotSendNow) return;
    setNotice(null);
    setBlocked(null);
    if (!subject.trim() || !body.trim()) {
      setFieldErrors([
        { field: body.trim() ? "subject" : "body", message: "Add a subject and a message before sending." },
      ]);
      return;
    }
    setFieldErrors([]);
    const content = {
      subject,
      body,
      sender_identity_id: picked?.id ?? null,
      attachment_ids: files.map((file) => file.id),
      include_payment_link: includeLink,
      ai_draft_id: aiSource?.id,
      intent: intent || undefined,
    };
    const request = JSON.stringify(content);
    if (attempt.current?.request !== request) attempt.current = { key: crypto.randomUUID(), request };
    setSending(true);
    try {
      await lastSave.current;
      const result = await sendReply(detail.id, {
        ...content,
        expected_version: expectedVersion.current,
        idempotency_key: attempt.current.key,
      });
      attempt.current = null;
      expectedVersion.current = result.conversation.version;
      seenAgent.current = result.conversation.last_agent_reply?.at || "";
      if (result.message.send_status === "unconfirmed") {
        // PayFlow keeps the draft until someone settles it in the trail, so the text stays here too.
        setNotice({
          ok: false,
          text: "The email provider did not confirm whether this reply was sent. Check the message in the trail before sending again.",
        });
      } else {
        clearEditor();
        setNotice({ ok: true, text: "Reply sent and added to the shared conversation trail." });
      }
      onSent(result.conversation);
      await onTrailRefresh().catch(() => undefined);
    } catch (err) {
      await sendFailed(err);
    } finally {
      if (alive.current) setSending(false);
    }
  }

  async function sendFailed(err: unknown) {
    const parsed = asReplyError(err);
    if (!parsed) {
      setNotice({ ok: false, text: "The network failed before we knew the result. Send again to retry this same reply." });
      return;
    }
    // Our own reply may still be on its way: repeating the same request finds it.
    if (parsed.code !== "reply_in_progress") attempt.current = null;

    if (parsed.code === "conversation_changed") {
      const reply = parsed.errors[0]?.last_agent_reply;
      const newReply = Boolean(reply?.at) && Date.parse(reply?.at || "") !== Date.parse(seenAgent.current);
      setReviewText(changedText(newReply ? reply?.user_name || "" : null));
      setNeedsReview(true);
      await onReload();
    } else if (parsed.code === "conversation_closed") {
      setNotice({ ok: false, text: replyErrorText(err, "This conversation is closed.") });
      await persist(draft).catch(() => undefined);
      await onClosed();
    } else if (parsed.code === "reply_blocked") {
      setBlocked({ text: parsed.message, nextAt: parsed.errors[0]?.next_at || null });
    } else if (parsed.code === "reply_not_sent") {
      setNotice({ ok: false, text: `${parsed.message || "The reply was not sent."} Your draft is kept.` });
      const fresh = await getConversation(detail.id).catch(() => null);
      if (fresh) {
        // Only our own failed attempt changed it, so there is nothing new to review.
        const nobodyWrote =
          fresh.latest_received_at === detail.latest_received_at &&
          (fresh.last_agent_reply?.at || "") === seenAgent.current;
        if (nobodyWrote) expectedVersion.current = fresh.version;
        onSent(fresh);
      }
      await onTrailRefresh().catch(() => undefined);
    } else if (parsed.errors.some((item) => item.message)) {
      setFieldErrors(parsed.errors);
      if (parsed.errors.some((item) => item.code === "ai_draft_not_found")) setAiSource(null);
      if (parsed.errors.some((item) => item.code === "intent_not_allowed")) {
        setIntentChoice(null);
        await onReload();
      }
    } else {
      setNotice({ ok: false, text: replyErrorText(err, "The reply was not sent.") });
      if (parsed.status === 409 || parsed.status === 403) await onReload();
    }
  }

  const errorsAt = (field: string) =>
    fieldErrors.filter((item) => item.field === field).map((item) => (
      <ErrorLine key={`${item.code}-${item.message}`}>{item.message}</ErrorLine>
    ));
  const otherErrors = fieldErrors.filter((item) => !item.field || !FIELDS_WITH_A_PLACE.includes(item.field));

  if (!ready) {
    return (
      <div className="rounded-xl border border-border bg-card p-4">
        <p className="text-eyebrow mb-3">Reply</p>
        {loadError ? (
          <div role="alert" className="space-y-2 text-[13px] text-destructive">
            <p>{loadError}</p>
            <Btn onClick={() => setLoadTick((n) => n + 1)}>Try again</Btn>
          </div>
        ) : (
          <div className="space-y-2" aria-busy="true">
            <Skeleton className="h-8" />
            <Skeleton className="h-32" />
          </div>
        )}
      </div>
    );
  }

  const from = picked?.email || "—";
  const to = options?.to_email || detail.customer_email;
  const original = (originalSender || "").trim();
  const originalGone =
    Boolean(original) &&
    Boolean(options?.senders.length) &&
    !options?.senders.some((item) => item.email.toLowerCase() === original.toLowerCase());
  const input =
    "mt-1 h-8 w-full rounded-md border border-border bg-card px-2.5 text-[13px] text-foreground outline-none focus:border-primary";

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-eyebrow">Reply</p>
        <div className="flex items-center gap-1.5 text-[11px]">
          <span className="rounded-full border border-primary/30 bg-primary/5 px-2 py-0.5 font-medium text-primary">Email</span>
          <span className="rounded-full border border-border px-2 py-0.5 text-muted-foreground opacity-70" aria-disabled="true">
            SMS · Coming Soon
          </span>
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
              onReview();
            }}
          >
            Review Latest Response
          </Btn>
        </div>
      ) : null}
      {options?.restriction ? (
        <p role="alert" className="mb-3 rounded-md border border-destructive/20 bg-destructive/5 px-3 py-2 text-[12px] text-destructive">
          Communication restriction: {options.restriction.reason}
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
          {errorsAt("sender_identity_id")}
        </label>
        <label className="text-[11px] font-medium text-muted-foreground">
          To Email
          <input aria-label="To Email" value={to} readOnly className={cn(input, "bg-surface")} />
        </label>
        <label className="text-[11px] font-medium text-muted-foreground sm:col-span-2">
          Subject
          <input aria-label="Subject" value={subject} maxLength={998} onChange={(e) => setSubject(e.target.value)} className={input} />
          {errorsAt("subject")}
        </label>
        <p className="text-[11px] text-muted-foreground sm:col-span-2">
          The Reply-To address is set automatically from the Client&apos;s active reply domain.
        </p>
      </div>
      {originalGone ? (
        <p className="mt-1.5 text-[11px] text-muted-foreground">
          The original sender {original} is no longer eligible, so an eligible sender for this Client is selected.
        </p>
      ) : null}

      {aiSource?.fallback ? (
        <p role="status" className="mt-3 rounded-md border border-ai/30 bg-ai/10 px-3 py-2 text-[12px] text-foreground">
          The AI couldn&apos;t write a suitable answer, so this is a simple acknowledgment to start from.
        </p>
      ) : null}

      <div className="mt-3 rounded-md border border-border focus-within:border-primary">
        <div className="flex flex-wrap items-center gap-1 border-b border-border px-2 py-1">
          <FormatButton label="Bold" onClick={() => wrap("**")}>B</FormatButton>
          <FormatButton label="Italic" onClick={() => wrap("_")}>I</FormatButton>
          <FormatButton label="Bullet list" onClick={() => wrap("- ")}>•</FormatButton>
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInput.current?.click()}
            className="ml-1 inline-flex h-7 items-center rounded px-2 text-[12px] text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-60"
          >
            {uploading ? "Attaching…" : "Attach"}
          </button>
          <input
            ref={fileInput}
            type="file"
            multiple
            accept={ACCEPTED_FILES}
            hidden
            onChange={(e) => void onFiles(e.target.files)}
          />
          {canAi ? (
            <span className="ml-auto flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={aiBusy || sending}
                onClick={() => (replacesText ? setConfirmReplace(true) : void generate())}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-ai/30 bg-ai/10 px-2.5 text-[12px] font-semibold text-ai hover:bg-ai/15 disabled:opacity-60"
              >
                <SparkleIcon className="size-3.5" />
                {aiBusy ? "Generating…" : "AI Suggest Reply"}
              </button>
              {aiSource ? (
                <button
                  type="button"
                  disabled={aiBusy || sending}
                  onClick={() => setRegenerating(true)}
                  className="h-7 rounded-md border border-border px-2.5 text-[12px] font-medium text-foreground hover:bg-surface disabled:opacity-60"
                >
                  Regenerate Draft
                </button>
              ) : null}
            </span>
          ) : null}
        </div>
        {aiBusy ? (
          <div className="space-y-2 p-3" aria-busy="true">
            <Skeleton />
            <Skeleton className="w-4/5" />
            <Skeleton className="w-3/5" />
          </div>
        ) : (
          <textarea
            ref={area}
            aria-label="Message"
            value={body}
            onChange={(e) => changeBody(e.target.value)}
            rows={9}
            placeholder={
              canAi
                ? "Write your reply, or use AI Suggest Reply for a draft to review."
                : "Write your reply. Nothing is sent until you choose Send Reply."
            }
            className="block w-full resize-y bg-transparent p-3 text-[13px] leading-relaxed text-foreground outline-none"
          />
        )}
      </div>
      {errorsAt("body")}
      {aiSource && !aiBusy ? (
        <p className="mt-1.5 flex flex-wrap items-center gap-1 text-[11px] text-ai">
          <SparkleIcon />
          AI-generated draft — Review before sending.
          {aiEdited ? <span className="text-muted-foreground">Edited by you.</span> : null}
          {aiSource.reference ? <span className="text-muted-foreground">AI draft {aiSource.reference}</span> : null}
        </p>
      ) : null}
      {errorsAt("ai_draft_id")}
      {aiError ? (
        <p role="alert" className="mt-1.5 text-[12px] text-destructive">
          {aiError}
        </p>
      ) : null}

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

      {canLink || includeLink ? (
        <div className="mt-3">
          <label className="inline-flex items-center gap-2 text-[12px] text-foreground">
            <input type="checkbox" checked={includeLink} onChange={(e) => changeLink(e.target.checked)} />
            Include payment link
          </label>
          <p className="text-[11px] text-muted-foreground">
            {checkLink
              ? "This AI draft may mention a payment link. Check whether to include it."
              : "Adds the customer's secure payment link below your message."}
          </p>
          {errorsAt("include_payment_link")}
        </div>
      ) : null}

      {otherErrors.map((item) => (
        <ErrorLine key={`${item.code}-${item.message}`}>{item.message}</ErrorLine>
      ))}
      {blocked ? (
        <ErrorLine>
          {blocked.text}
          {blocked.nextAt ? ` You can send it after ${fmtDateTime(blocked.nextAt)}. Your draft is kept.` : " Your draft is kept."}
        </ErrorLine>
      ) : null}
      {saveFailed ? <ErrorLine>Your latest changes are not saved yet. Use Save Draft to try again.</ErrorLine> : null}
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

      {canCorrectIntent ? (
        <div className="mt-3">
          <label className="flex flex-wrap items-center gap-2 text-[12px] font-medium text-muted-foreground">
            This email is about:
            <select
              value={intent}
              onChange={(e) => setIntentChoice(e.target.value)}
              className="h-8 max-w-full rounded-md border border-border bg-card px-2 text-[13px] text-foreground outline-none focus:border-primary"
            >
              <option value="">Not selected</option>
              {REPLY_INTENTS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
            {suggested && intent === suggested ? <span className="text-[11px] font-normal text-ai">AI Suggested</span> : null}
          </label>
          {errorsAt("intent")}
        </div>
      ) : suggested ? (
        <div className="mt-3">
          <p className="flex flex-wrap items-center gap-2 text-[12px] font-medium text-muted-foreground">
            This email is about: <IntentBadge intent={detail.intent} />
          </p>
          {errorsAt("intent")}
        </div>
      ) : (
        errorsAt("intent")
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <Btn onClick={() => void saveNow()} disabled={saving || sending || aiBusy || !body.trim()}>
            {saving ? "Saving…" : "Save Draft"}
          </Btn>
          <Btn
            variant="ghost"
            onClick={() => void discard()}
            disabled={sending || uploading || aiBusy || (!body.trim() && files.length === 0)}
          >
            Discard Draft
          </Btn>
          <Btn onClick={() => setPreview(true)} disabled={aiBusy || !body.trim()}>
            Preview
          </Btn>
        </div>
        <Btn
          variant="primary"
          onClick={() => void send()}
          disabled={sending || uploading || aiBusy || needsReview || cannotSendNow}
        >
          {sending ? "Sending…" : "Send Reply"}
        </Btn>
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">
        Replies are sent only when you choose Send Reply. AI never sends a customer response.
      </p>

      <Modal
        open={confirmReplace}
        onClose={() => setConfirmReplace(false)}
        title="Replace your draft?"
        description="Replace your text with the AI draft? Generating a new AI draft will replace what you have written."
        footer={
          <div className="flex justify-end gap-2">
            <Btn onClick={() => setConfirmReplace(false)}>Keep my draft</Btn>
            <Btn variant="primary" onClick={() => void generate()}>
              Replace with AI draft
            </Btn>
          </div>
        }
      >
        {null}
      </Modal>

      <Modal
        open={regenerating}
        onClose={() => setRegenerating(false)}
        title="Regenerate Draft"
        description={
          replacesText
            ? "A new AI draft will replace what you have written."
            : "The AI writes a new draft for the same customer email."
        }
        footer={
          <div className="mt-3 flex justify-end gap-2">
            <Btn onClick={() => setRegenerating(false)}>{replacesText ? "Keep my draft" : "Cancel"}</Btn>
            <Btn
              variant="primary"
              onClick={() => void generate({ note: note.trim() || undefined, previous_draft_id: aiSource?.id })}
            >
              {replacesText ? "Replace with AI draft" : "Regenerate"}
            </Btn>
          </div>
        }
      >
        <Field label="What should be different? (optional)">
          <TextArea
            value={note}
            onChange={(v) => setNote(v.slice(0, 1000))}
            placeholder="For example: shorter, and mention they can pay part now."
          />
        </Field>
      </Modal>

      <Modal
        open={preview}
        onClose={() => setPreview(false)}
        size="wide"
        title="Preview reply"
        description={`From ${from} · To ${to}`}
        footer={
          <div className="mt-3 flex justify-end">
            <Btn onClick={() => setPreview(false)}>Close</Btn>
          </div>
        }
      >
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="mb-2 text-[13px] font-semibold">{subject}</p>
          <RichText text={body} />
          {includeLink ? (
            <p className="mt-3 text-[13px] break-all">
              Pay securely:{" "}
              {detail.account.payment_link?.url || (
                <span className="text-muted-foreground">the customer&apos;s link is added when you send</span>
              )}
            </p>
          ) : null}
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

/** `agent`: who replied, "" when the name is unknown, null when it was not an agent. */
function changedText(agent: string | null) {
  if (agent === null) return "This conversation has changed. Please review the latest messages before sending.";
  return `This conversation has been updated by another agent${agent ? ` (${agent})` : ""}. Please review the latest response before sending.`;
}

function ErrorLine({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="mt-2 rounded-md border border-destructive/20 bg-destructive/5 px-2.5 py-1.5 text-[12px] text-destructive">
      {children}
    </p>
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
