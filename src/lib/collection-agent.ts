/**
 * Permissions an Operations Admin may grant the built-in Collection Agent role.
 * Mirrors `COLLECTION_AGENT_ALLOWED` in the PayFlow API. Anything else is refused.
 */
export const COLLECTION_AGENT_CODE = "collection_agent";

/** Seeded grants for a new Collection Agent. The allow-list below is wider. */
export const COLLECTION_AGENT_DEFAULT = new Set<string>([
  "view_client",
  "view_customer_accounts",
  "view_collection_cases",
  "view_communications",
  "view_customer_replies",
  "view_conversation_history",
  "generate_ai_drafts",
  "correct_customer_intent",
  "send_customer_responses",
  "close_conversations",
  "hold_workflows",
  "resume_workflows",
]);

export const COLLECTION_AGENT_ALLOWED = new Set<string>([
  "view_client",
  "view_customer_accounts",
  "view_collection_cases",
  "view_communications",
  "view_customer_replies",
  "view_conversation_history",
  "generate_ai_drafts",
  "correct_customer_intent",
  "send_customer_responses",
  "close_conversations",
  "hold_workflows",
  "resume_workflows",
  "view_workflows",
  "view_human_reviews",
  "view_operational_exceptions",
  "view_analytics",
]);
