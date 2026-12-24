import type {
  ComplianceApiCatalog,
  ComplianceConditionDraft,
  ComplianceRuleHistory,
  ComplianceRuleSaveBody,
} from "./index";

/** `GET /payflow/compliance/catalog` with the lists the editor and the testing form use. */
export interface ComplianceRuleCatalog extends ComplianceApiCatalog {
  logics?: string[];
  operators?: string[];
  condition_fields?: string[];
  account_flags?: string[];
  default_settings?: Record<string, unknown>;
}

/** Editor state for one rule. Field names match the API. */
export interface ComplianceRuleDraft {
  name: string;
  rule_type: string;
  category: string;
  description: string;
  enforcement: string;
  regulatory_authority: string;
  legal_reference: string;
  source: string;
  /** Blank = the server works it out from the location. */
  jurisdiction_type: string;
  country: string;
  state: string;
  region: string;
  city: string;
  postal: string;
  collector_type: string;
  debt_type: string;
  channel: string;
  logic: "AND" | "OR";
  conditions: ComplianceConditionDraft[];
  /** Every stored setting, including ones the form does not show. */
  settings: Record<string, unknown>;
  action: string;
  override_policy: string;
  priority: string;
  effective_from: string;
  effective_until: string;
  client_id: number | null;
  change_reason: string;
}

export interface ComplianceRuleSavePayload extends ComplianceRuleSaveBody {
  source?: string | null;
  jurisdiction_type?: string;
  priority?: number | null;
  client_id?: number | null;
}

export interface ComplianceHoliday {
  id: number;
  name: string;
  date: string;
  recurring: boolean;
  country: string;
  state: string;
  source: string | null;
}

export type ComplianceHolidayBody = Omit<ComplianceHoliday, "id" | "source"> & { source: string };

export interface ComplianceLocation {
  country: string;
  state: string;
  region: string;
  city: string;
  postal: string;
  timezone: string;
}

/** Body of `POST /payflow/compliance/evaluate` with facts supplied by the tester. */
export interface ComplianceEvaluateBody {
  client_id: number;
  channel: string;
  /** Communication type. */
  activity: string;
  at: string;
  jurisdiction: ComplianceLocation;
  consent: boolean;
  opted_out: boolean;
  flags: string[];
  contact_history: { at: string; channel: string }[];
  last_contact_at?: string;
  consent_date?: string;
  message_text?: string;
  language: string;
  balance: number;
  days_past_due: number;
  sender_identified: boolean;
  unsubscribe_instructions: boolean;
  template_approved: boolean;
  reply_enabled: boolean;
  /** Keep the result in the audit log. */
  record?: boolean;
}

export interface ComplianceEvaluationMatch {
  rule_id: number | null;
  /** `CONTEXT` = facts are missing, such as the location or time zone. */
  rule_code: string;
  version: number | null;
  name: string;
  action: string;
  enforcement: string;
  reason_code: string;
  explanation: string;
  layer: string;
}

export interface ComplianceEvaluation {
  decision: "ALLOW" | "BLOCK" | "RESCHEDULE" | "REVIEW_REQUIRED";
  matches: ComplianceEvaluationMatch[];
  warnings: ComplianceEvaluationMatch[];
  evaluated: string[];
  next_permitted_at: string | null;
  requires_review: boolean;
  explanation: string;
}

export type ComplianceHistoryAudit = ComplianceRuleHistory["audit"][number] & {
  approval?: string | null;
  client_name?: string | null;
  account_reference?: string | null;
};

export interface ComplianceHistory extends Omit<ComplianceRuleHistory, "audit"> {
  audit: ComplianceHistoryAudit[];
}
