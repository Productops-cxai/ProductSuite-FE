/** What a customer email can be about. The API refuses any other value on Send. */
export const REPLY_INTENTS = [
  "Payment Plan Request",
  "Partial Payment Request",
  "Financial Hardship",
  "Balance Dispute / Proof Request",
  "Settlement Inquiry",
  "Already Paid",
  "Payment Failure / Technical Issue",
  "Wrong Customer / Account",
  "Stop Communication Request",
  "Attorney Representation",
  "General Inquiry",
  "Other",
] as const;

export type ReplyIntent = (typeof REPLY_INTENTS)[number];
export type SuggestedIntent = ReplyIntent | "Unclear";

export interface ReplyIntentInfo {
  status: "done" | "failed";
  intent?: SuggestedIntent | null;
  confidence?: number | null;
  reason?: string | null;
  other_intents: ReplyIntent[];
}

export interface AiDraftRequest {
  note?: string;
  previous_draft_id?: number;
}

export interface AiDraft {
  id: number;
  reference: string;
  message_id: number;
  intent?: ReplyIntentInfo | null;
  subject: string;
  body: string;
  include_payment_link: boolean;
  source: "ai" | "fallback";
  note?: string | null;
  regenerated_from_id?: number | null;
  created_at: string;
}

export interface Acknowledgment {
  status: string;
  label: string;
  reason?: string | null;
  due_at?: string | null;
  at?: string | null;
  minutes_left?: number | null;
  urgent?: boolean;
}

export interface NamedRef {
  id: number;
  name: string;
}

export interface ConversationRow {
  id: number;
  code: string;
  customer_name?: string | null;
  customer_email: string;
  account_id: number;
  account_reference?: string | null;
  client: NamedRef;
  portfolio?: NamedRef | null;
  subject?: string | null;
  preview: string;
  latest_received_at?: string | null;
  unread_count: number;
  status: string;
  acknowledgment: Acknowledgment;
  channel: string;
  /** What the AI read the latest customer email as. Null until it has read it. */
  intent?: SuggestedIntent | null;
}

export interface ConversationList {
  items: ConversationRow[];
  total: number;
  page: number;
  page_size: number;
  server_time: string;
}

export interface ConversationSummary {
  total: number;
  awaiting_agent_reply: number;
  agent_replied: number;
  closed: number;
  unread: number;
  unmatched: number;
  server_time: string;
}

export interface PaymentOption {
  label: string;
  enabled: boolean;
}

export interface PaymentLinkInfo {
  url: string;
  preview_url: string;
  expires_at: string;
}

export interface ConversationAccount {
  id: number;
  customer_name?: string | null;
  account_reference?: string | null;
  case_reference?: string | null;
  outstanding_balance: number;
  currency?: string | null;
  days_past_due?: number | null;
  delinquency_stage?: string | null;
  collection_status?: string | null;
  payment_options: PaymentOption[];
  payment_link?: PaymentLinkInfo | null;
}

export interface ConversationWorkflow {
  name?: string | null;
  status: string;
  next_scheduled?: string | null;
  next_scheduled_at?: string | null;
}

export interface ConversationHold {
  reason: string;
  remarks?: string | null;
  held_by?: string | null;
  held_since: string;
}

export interface AllowedActions {
  reply: boolean;
  close: boolean;
  reopen: boolean;
  hold: boolean;
  resume: boolean;
  associate: boolean;
  view_history: boolean;
  view_audit: boolean;
  ai_draft: boolean;
  correct_intent: boolean;
}

export interface ConversationDetail extends ConversationRow {
  version: number;
  last_agent_reply?: { user_name?: string | null; at: string } | null;
  closed_by?: string | null;
  closed_at?: string | null;
  reopened_at?: string | null;
  reopened_by?: string | null;
  account: ConversationAccount;
  workflow: ConversationWorkflow;
  hold?: ConversationHold | null;
  allowed_actions: AllowedActions;
  server_time: string;
}

export interface AttachmentInfo {
  id: number;
  file_name: string;
  content_type?: string | null;
  size: number;
  status: string;
  refused_reason?: string | null;
}

export interface TrailItem {
  id: string;
  message_id?: number | null;
  kind: string;
  sender_label: string;
  agent_name?: string | null;
  from?: string | null;
  to?: string | null;
  subject?: string | null;
  text: string;
  full_text: string;
  html?: string | null;
  at: string;
  send_status: string;
  failure_reason?: string | null;
  sender_differs?: boolean;
  response_minutes?: number | null;
  attachments: AttachmentInfo[];
  /** Customer emails only. Null until the AI has read it. */
  intent?: ReplyIntentInfo | null;
}

export interface Trail {
  items: TrailItem[];
  version: number;
  server_time: string;
}

export interface ActivityItem {
  action: string;
  label: string;
  actor: string;
  at: string;
  reason?: string | null;
}

export interface ComposeSender {
  id?: number | null;
  email: string;
  name?: string | null;
  is_default: boolean;
}

export interface ComposeOptions {
  to_email: string;
  default_subject: string;
  senders: ComposeSender[];
  restriction?: { reason: string; next_at?: string | null } | null;
}

export interface DraftResponse {
  sender_identity_id?: number | null;
  subject: string;
  body: string;
  attachments: AttachmentInfo[];
  based_on_version?: number | null;
  updated_at?: string | null;
  ai_draft_id?: number | null;
}

export interface ReplyResult {
  message: TrailItem;
  conversation: ConversationDetail;
}

export interface UnmatchedRow {
  id: number;
  from_email?: string | null;
  from_name?: string | null;
  to_email?: string | null;
  client?: NamedRef | null;
  subject?: string | null;
  preview: string;
  received_at: string;
  possible_accounts: number;
  note?: string | null;
  can_link: boolean;
}

export interface UnmatchedList {
  items: UnmatchedRow[];
  total: number;
  page: number;
  page_size: number;
  server_time: string;
}

export interface UnmatchedDetail extends UnmatchedRow {
  status: string;
  text: string;
  full_text: string;
  html?: string | null;
  attachments: AttachmentInfo[];
  conversation_id?: number | null;
  linked_by?: string | null;
  linked_at?: string | null;
  server_time: string;
}

export interface CandidateAccount {
  account_id: number;
  customer_name?: string | null;
  account_reference?: string | null;
  case_reference?: string | null;
  client: NamedRef;
  portfolio?: NamedRef | null;
  suggested: boolean;
}

export interface HoldResponse {
  workflow: ConversationWorkflow;
  hold?: ConversationHold | null;
}

export interface ReplyDomainMx {
  host: string;
  value: string;
  priority: number;
}

export interface ReplyDomain {
  hostname?: string | null;
  status: string;
  mx?: ReplyDomainMx | null;
  warning: string;
  last_error?: string | null;
  error_code?: string | null;
  failed_stage?: "setup" | "test" | string | null;
  test_started_at?: string | null;
  verified_at?: string | null;
  active_hostname?: string | null;
}

export interface ReplyDomainHistoryItem {
  action: string;
  label: string;
  hostname?: string | null;
  actor: string;
  at: string;
  reason?: string | null;
}

export interface PortfolioAccessClient {
  client_id: number;
  client_name: string;
  restricted: boolean;
  portfolio_ids: number[];
}

export interface PortfolioAccess {
  user_id: string;
  clients: PortfolioAccessClient[];
}

export interface InboundReplySettings {
  enabled: boolean;
  wait_minutes: number;
  template: string;
  approved_by?: string | null;
  approved_at?: string | null;
}

export interface AccountCustomerReplies {
  total: number;
  conversation_id?: number | null;
  code?: string | null;
  latest_reply?: string | null;
  latest_received_at?: string | null;
  status?: string | null;
  acknowledgment?: Acknowledgment | null;
  intent?: SuggestedIntent | null;
}

export interface AccountWorkflowHold {
  workflow?: ConversationWorkflow | null;
  hold?: ConversationHold | null;
  can_hold: boolean;
  can_resume: boolean;
}

export interface CustomerReplyNotification {
  conversation_id: number;
  conversation_code?: string | null;
  customer_name?: string | null;
  account_reference?: string | null;
  client_name?: string | null;
  portfolio_name?: string | null;
  preview?: string | null;
  received_at?: string | null;
  reply_kind?: string | null;
  acknowledgment?: Acknowledgment | null;
  conversation_status?: string | null;
  resolved: boolean;
  resolved_at?: string | null;
  resolved_reason?: string | null;
  resolved_by?: string | null;
}

export interface ConversationQuery {
  q?: string;
  client_id?: number;
  portfolio_id?: number;
  status?: string;
  ack_status?: string;
  unread?: boolean;
  received_from?: string;
  received_to?: string;
  page?: number;
  page_size?: number;
}

export const HOLD_REASONS = [
  "Already Paid",
  "Balance Dispute",
  "Wrong Customer / Account",
  "Financial Hardship",
  "Payment Arrangement Under Review",
  "Other",
] as const;

export const ACK_STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "pending", label: "Pending" },
  { value: "auto_acknowledged", label: "Auto-Acknowledged" },
  { value: "suppressed", label: "Suppressed" },
  { value: "blocked", label: "Blocked" },
  { value: "failed", label: "Failed" },
  { value: "not_applicable", label: "Not Applicable" },
];

export const CONVERSATION_STATUSES = ["Awaiting Agent Reply", "Agent Replied", "Closed"] as const;

export const DEFAULT_ACK_TEMPLATE =
  "Thank you for contacting us. We have received your message, and our team will review your inquiry and respond as soon as possible.";
