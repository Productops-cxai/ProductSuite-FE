import { ApiError, apiRequest, apiRequestBlob, apiRequestMultipart } from "./client";
import type {
  ActivityItem,
  AiDraft,
  AiDraftRequest,
  CandidateAccount,
  ComposeOptions,
  ConversationDetail,
  ConversationList,
  ConversationQuery,
  ConversationSummary,
  DraftResponse,
  HoldResponse,
  PortfolioAccess,
  ReplyDomain,
  ReplyDomainHistoryItem,
  ReplyResult,
  Trail,
  UnmatchedDetail,
  UnmatchedList,
} from "../types/replies";

export interface ReplyFieldError {
  field?: string;
  code?: string;
  message?: string;
  next_at?: string | null;
  current_version?: number;
  last_agent_reply?: { user_name?: string | null; at?: string } | null;
  message_id?: number;
  user_name?: string | null;
}

export function asReplyError(err: unknown): {
  status: number;
  code?: string;
  message: string;
  errors: ReplyFieldError[];
} | null {
  if (!(err instanceof ApiError)) return null;
  const errors = Array.isArray(err.errors) ? (err.errors as ReplyFieldError[]) : [];
  return { status: err.status, code: err.code, message: err.message, errors };
}

function qs(params: Record<string, string | number | boolean | undefined | null>) {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    q.set(key, String(value));
  }
  const text = q.toString();
  return text ? `?${text}` : "";
}

export function listConversations(query: ConversationQuery = {}) {
  return apiRequest<ConversationList>(
    `/payflow/conversations${qs({
      q: query.q,
      client_id: query.client_id,
      portfolio_id: query.portfolio_id,
      status: query.status,
      ack_status: query.ack_status,
      unread: query.unread ? true : undefined,
      received_from: query.received_from,
      received_to: query.received_to,
      page: query.page,
      page_size: query.page_size,
    })}`,
  );
}

export function conversationSummary(query: ConversationQuery = {}) {
  return apiRequest<ConversationSummary>(
    `/payflow/conversations/summary${qs({
      q: query.q,
      client_id: query.client_id,
      portfolio_id: query.portfolio_id,
      status: query.status,
      ack_status: query.ack_status,
      unread: query.unread ? true : undefined,
      received_from: query.received_from,
      received_to: query.received_to,
    })}`,
  );
}

export function getConversation(id: number) {
  return apiRequest<ConversationDetail>(`/payflow/conversations/${id}`);
}

export function getConversationTrail(id: number) {
  return apiRequest<Trail>(`/payflow/conversations/${id}/messages`);
}

export function markConversationRead(id: number, lastMessageId?: number | null) {
  return apiRequest<{ unread_count: number }>(`/payflow/conversations/${id}/read`, {
    method: "POST",
    body: { last_message_id: lastMessageId ?? null },
  });
}

export function closeConversation(id: number, expectedVersion: number) {
  return apiRequest<ConversationDetail>(`/payflow/conversations/${id}/close`, {
    method: "POST",
    body: { expected_version: expectedVersion },
  });
}

export function reopenConversation(id: number) {
  return apiRequest<ConversationDetail>(`/payflow/conversations/${id}/reopen`, {
    method: "POST",
  });
}

export function listConversationActivity(id: number) {
  return apiRequest<{ items: ActivityItem[] }>(`/payflow/conversations/${id}/activity`);
}

export function getComposeOptions(id: number) {
  return apiRequest<ComposeOptions>(`/payflow/conversations/${id}/senders`);
}

export function getDraft(id: number) {
  return apiRequest<DraftResponse>(`/payflow/conversations/${id}/draft`);
}

export function saveDraft(
  id: number,
  body: {
    sender_identity_id?: number | null;
    subject?: string;
    body?: string;
    ai_draft_id?: number | null;
  },
) {
  return apiRequest<DraftResponse>(`/payflow/conversations/${id}/draft`, {
    method: "POST",
    body,
  });
}

export function discardDraft(id: number) {
  return apiRequest<DraftResponse>(`/payflow/conversations/${id}/draft/delete`, {
    method: "POST",
  });
}

/** The AI normally answers in 2 to 5 seconds, sometimes 15. */
const AI_DRAFT_TIMEOUT_MS = 45_000;

/** A new AI draft for the latest customer email. Nothing is saved or sent by this call. */
export async function requestAiDraft(id: number, body: AiDraftRequest = {}) {
  let timer: number | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(
      () => reject(new Error("The AI draft took too long.")),
      AI_DRAFT_TIMEOUT_MS,
    );
  });
  try {
    return await Promise.race([
      apiRequest<AiDraft>(`/payflow/conversations/${id}/ai-draft`, { method: "POST", body }),
      timeout,
    ]);
  } finally {
    window.clearTimeout(timer);
  }
}

export function uploadReplyAttachment(id: number, file: File) {
  const form = new FormData();
  form.append("file", file);
  return apiRequestMultipart<{ id: number; file_name: string; content_type?: string | null; size: number; status: string; refused_reason?: string | null }>(
    `/payflow/conversations/${id}/attachments`,
    form,
  );
}

export function deleteReplyAttachment(id: number, attachmentId: number) {
  return apiRequest<DraftResponse>(
    `/payflow/conversations/${id}/attachments/${attachmentId}/delete`,
    { method: "POST" },
  );
}

export function downloadConversationAttachment(id: number, attachmentId: number) {
  return apiRequestBlob(`/payflow/conversations/${id}/attachments/${attachmentId}`);
}

export function sendReply(
  id: number,
  body: {
    subject: string;
    body: string;
    sender_identity_id?: number | null;
    attachment_ids: number[];
    include_payment_link: boolean;
    expected_version: number;
    idempotency_key: string;
    ai_draft_id?: number;
    intent?: string;
  },
) {
  return apiRequest<ReplyResult>(`/payflow/conversations/${id}/reply`, {
    method: "POST",
    body,
  });
}

export function confirmReply(id: number, messageId: number, outcome: "sent" | "not_sent") {
  return apiRequest<ReplyResult>(`/payflow/conversations/${id}/messages/${messageId}/confirm`, {
    method: "POST",
    body: { outcome },
  });
}

export function holdWorkflow(accountId: number, reason: string, remarks?: string) {
  return apiRequest<HoldResponse>(`/payflow/accounts/${accountId}/workflow-hold`, {
    method: "POST",
    body: { reason, remarks: remarks || null },
  });
}

export function resumeWorkflow(accountId: number) {
  return apiRequest<HoldResponse>(`/payflow/accounts/${accountId}/workflow-resume`, {
    method: "POST",
  });
}

export function listUnmatchedEmails(query: { q?: string; client_id?: number; page?: number; page_size?: number } = {}) {
  return apiRequest<UnmatchedList>(`/payflow/inbound-emails/unmatched${qs(query)}`);
}

export function getUnmatchedEmail(id: number) {
  return apiRequest<UnmatchedDetail>(`/payflow/inbound-emails/${id}`);
}

export function searchUnmatchedCandidates(id: number, q?: string) {
  return apiRequest<{ items: CandidateAccount[] }>(
    `/payflow/inbound-emails/${id}/candidates${qs({ q })}`,
  );
}

export function associateUnmatchedEmail(id: number, accountId: number) {
  return apiRequest<{ conversation_id: number; message_id: number }>(
    `/payflow/inbound-emails/${id}/associate`,
    { method: "POST", body: { account_id: accountId } },
  );
}

export function getClientReplyDomain(clientId: number) {
  return apiRequest<ReplyDomain>(`/payflow/clients/${clientId}/reply-domain`);
}

export function setupClientReplyDomain(clientId: number, publicKey?: string) {
  return apiRequest<ReplyDomain>(`/payflow/clients/${clientId}/reply-domain`, {
    method: "POST",
    body: publicKey ? { public_key: publicKey } : {},
  });
}

export function testClientReplyDomain(clientId: number) {
  return apiRequest<ReplyDomain>(`/payflow/clients/${clientId}/reply-domain/test`, {
    method: "POST",
  });
}

export function getClientReplyDomainHistory(clientId: number) {
  return apiRequest<{ items: ReplyDomainHistoryItem[] }>(
    `/payflow/clients/${clientId}/reply-domain/history`,
  );
}

const API_BASE = import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, "") || "/api";

/** The file and the name the API gave it. */
export async function exportReplyAiEvaluation(query: {
  format: "csv" | "json";
  client_id?: number;
  date_from?: string;
  date_to?: string;
}): Promise<{ blob: Blob; fileName: string }> {
  const path = `/payflow/reports/reply-ai/export${qs(query)}`;
  const fallback = `reply-ai-eval.${query.format}`;
  const res = await fetch(`${API_BASE}${path}`, { credentials: "include" });
  // The shared client returns no headers, but it refreshes the session and reads errors.
  if (!res.ok) return { blob: await apiRequestBlob(path), fileName: fallback };
  const name = /filename="?([^";]+)"?/i.exec(res.headers.get("Content-Disposition") || "")?.[1];
  return { blob: await res.blob(), fileName: name || fallback };
}

export function getPortfolioAccess(userId: string) {
  return apiRequest<PortfolioAccess>(`/payflow/users/${userId}/portfolio-access`);
}

export function savePortfolioAccess(
  userId: string,
  clients: Array<{ client_id: number; restricted: boolean; portfolio_ids: number[] }>,
) {
  return apiRequest<PortfolioAccess>(`/payflow/users/${userId}/portfolio-access`, {
    method: "POST",
    body: { clients },
  });
}
