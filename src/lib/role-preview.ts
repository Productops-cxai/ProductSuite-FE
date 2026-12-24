import { COLLECTION_AGENT_DEFAULT } from "./collection-agent";
import type { AllowedActions } from "../types/replies";

/** UI preview only. Never sent to the API and never grants a permission. */
export type PreviewRole = "supervisor" | "collection_agent";

const STORAGE_KEY = "payflow.previewRole";

/** Built-in Supervisor grants from the PayFlow seeder, including the reply permissions. */
export const SUPERVISOR_PREVIEW_PERMISSIONS = new Set<string>([
  "view_client",
  "view_customer_accounts",
  "view_collection_cases",
  "view_workflows",
  "view_communications",
  "send_communications",
  "view_operational_exceptions",
  "manage_operational_exceptions",
  "view_human_reviews",
  "approve_human_reviews",
  "view_rules",
  "view_analytics",
  "view_customer_replies",
  "view_conversation_history",
  "generate_ai_drafts",
  "correct_customer_intent",
  "send_customer_responses",
  "close_conversations",
  "hold_workflows",
  "resume_workflows",
  "view_ai_audit_trail",
]);

export function previewPermissionSet(role: PreviewRole | null): Set<string> | null {
  if (role === "supervisor") return SUPERVISOR_PREVIEW_PERMISSIONS;
  if (role === "collection_agent") return COLLECTION_AGENT_DEFAULT;
  return null;
}

export function previewRoleLabel(role: PreviewRole | null) {
  if (role === "supervisor") return "Supervisor";
  if (role === "collection_agent") return "Collection Agent";
  return "Operations Admin";
}

export function readPreviewRole(): PreviewRole | null {
  try {
    const value = sessionStorage.getItem(STORAGE_KEY);
    if (value === "supervisor" || value === "collection_agent") return value;
  } catch {
    /* session storage can be blocked */
  }
  return null;
}

export function writePreviewRole(role: PreviewRole | null) {
  try {
    if (!role) sessionStorage.removeItem(STORAGE_KEY);
    else sessionStorage.setItem(STORAGE_KEY, role);
  } catch {
    /* ignore */
  }
}

/** Hide actions the previewed built-in role does not have. Server flags still win when they are false. */
export function maskAllowedActions<T extends AllowedActions>(actions: T, role: PreviewRole | null): T {
  const perms = previewPermissionSet(role);
  if (!perms) return actions;
  return {
    ...actions,
    reply: actions.reply && perms.has("send_customer_responses"),
    close: actions.close && perms.has("close_conversations"),
    reopen: actions.reopen && perms.has("close_conversations"),
    hold: actions.hold && perms.has("hold_workflows"),
    resume: actions.resume && perms.has("resume_workflows"),
    associate: actions.associate && perms.has("send_customer_responses"),
    view_history: actions.view_history && perms.has("view_conversation_history"),
    view_audit: actions.view_audit && perms.has("view_ai_audit_trail"),
    ai_draft:
      actions.ai_draft && perms.has("send_customer_responses") && perms.has("generate_ai_drafts"),
    correct_intent: actions.correct_intent && perms.has("correct_customer_intent"),
  };
}
