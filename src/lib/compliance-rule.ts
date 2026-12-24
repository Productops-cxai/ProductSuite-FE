import type { ComplianceApiRule, ComplianceConditionDraft, ComplianceRuleTypeOption } from "../types";
import type { ComplianceRuleDraft, ComplianceRuleSavePayload } from "../types/compliance";

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const TIME_KEYS = [
  "start",
  "end",
  "weekend_start",
  "weekend_end",
  "saturday_start",
  "saturday_end",
  "sunday_start",
  "sunday_end",
];
const NUMBER_KEYS = [
  "interval_hours",
  "daily",
  "weekly",
  "monthly",
  "consent_expiry_days",
  "retention_days",
];
/** Condition fields the server compares as numbers. */
const NUMERIC_FIELDS = [
  "Contact Attempts",
  "Outstanding Balance",
  "Days Past Due",
  "Days Since Last Contact",
  "Days Since Conversation",
  "Days Since Notice",
];

export type ComplianceSettingGroup = "hours" | "limits" | "consent" | "reply" | "content" | "retention";

const GROUP_KEYS: Record<ComplianceSettingGroup, string[]> = {
  hours: [...TIME_KEYS, "days"],
  limits: ["daily", "weekly", "monthly", "interval_hours", "combined", "count_events", "scope"],
  consent: ["consent_method", "consent_expiry_days", "resubscribe", "promotional_only"],
  reply: ["reply", "keywords"],
  content: ["required_text"],
  retention: ["retention_days"],
};
const KNOWN_KEYS = Object.values(GROUP_KEYS).flat();

const CATEGORY_GROUP: Record<string, ComplianceSettingGroup> = {
  "Permitted Hours": "hours",
  Frequency: "limits",
  "Unsubscribe Option": "consent",
  "Consent & Opt-Out": "consent",
  "Reply Handling": "reply",
  Content: "content",
  "Additional Controls": "retention",
};
const NEED_GROUP: Record<string, ComplianceSettingGroup> = {
  hours: "hours",
  days: "hours",
  limit: "limits",
  text: "content",
  retention: "retention",
};

/** Which blocks of settings apply to a rule, from its category and what its type needs. */
export function settingGroupsFor(
  type: ComplianceRuleTypeOption | undefined,
  category: string,
): ComplianceSettingGroup[] {
  const groups = [CATEGORY_GROUP[category], ...(type?.needs || []).map((need) => NEED_GROUP[need])];
  return [...new Set(groups.filter(Boolean))];
}

export function settingKeysFor(type: ComplianceRuleTypeOption | undefined, category: string): string[] {
  return settingGroupsFor(type, category).flatMap((group) => GROUP_KEYS[group]);
}

/**
 * Settings to keep when the rule type or category changes. Values the old rule used and the
 * new one also uses stay; the rest of the old rule's settings would silently change what the
 * new rule does (promotional_only narrows any rule), so they are dropped. Settings the new
 * rule uses start from the server's defaults.
 */
export function settingsAfterTypeChange(
  current: Record<string, unknown>,
  previousKeys: string[],
  type: ComplianceRuleTypeOption | undefined,
  category: string,
  defaults: Record<string, unknown> = {},
): Record<string, unknown> {
  const keys = settingKeysFor(type, category);
  const needsHours = (type?.needs || []).includes("hours");
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(current)) {
    if (!KNOWN_KEYS.includes(key) || (keys.includes(key) && previousKeys.includes(key))) next[key] = value;
  }
  for (const key of keys) {
    if (TIME_KEYS.includes(key) && !needsHours) {
      // A days-only rule must not inherit an hours window.
      delete next[key];
    } else if (next[key] === undefined && defaults[key] !== undefined) {
      next[key] = defaults[key];
    }
  }
  return next;
}

export function emptyComplianceDraft(): ComplianceRuleDraft {
  return {
    name: "",
    rule_type: "",
    category: "",
    description: "",
    enforcement: "Mandatory",
    regulatory_authority: "",
    legal_reference: "",
    source: "",
    jurisdiction_type: "",
    country: "",
    state: "",
    region: "",
    city: "",
    postal: "",
    collector_type: "",
    debt_type: "",
    channel: "All Channels",
    logic: "AND",
    conditions: [],
    settings: {},
    action: "Block",
    override_policy: "Not Permitted",
    priority: "100",
    effective_from: "",
    effective_until: "",
    client_id: null,
    change_reason: "",
  };
}

function conditionsFromApi(raw: Record<string, unknown>[] | undefined): ComplianceConditionDraft[] {
  return (raw || [])
    .map((item, index) => ({
      id: String(item.id || `c${index + 1}`),
      field: String(item.field || ""),
      operator: String(item.operator || "Equals"),
      value: item.value == null ? "" : String(item.value),
      period: Number(item.period || 7) || 7,
    }))
    .filter((item) => item.field);
}

export function draftFromApiRule(rule: ComplianceApiRule): ComplianceRuleDraft {
  return {
    name: rule.name || "",
    rule_type: rule.rule_type || "",
    category: rule.category || "",
    description: rule.description || "",
    enforcement: rule.enforcement || "Mandatory",
    regulatory_authority: rule.regulatory_authority || "",
    legal_reference: rule.legal_reference || "",
    source: rule.source || "",
    jurisdiction_type: rule.jurisdiction_type || "",
    country: rule.country || "",
    state: rule.state || "",
    region: rule.region || "",
    city: rule.city || "",
    postal: rule.postal || "",
    collector_type: rule.collector_type || "",
    debt_type: rule.debt_type || "",
    channel: rule.channel || "All Channels",
    logic: rule.logic === "OR" ? "OR" : "AND",
    conditions: conditionsFromApi(rule.conditions),
    settings: { ...(rule.settings || {}) },
    action: rule.action || "Block",
    override_policy: rule.override_policy || "Not Permitted",
    priority: rule.priority == null ? "" : String(rule.priority),
    effective_from: rule.effective_from || "",
    effective_until: rule.effective_until || "",
    client_id: rule.client_id ?? null,
    change_reason: "",
  };
}

/** The server replaces the whole settings object, so everything loaded has to be sent back. */
function settingsFromDraft(source: Record<string, unknown>): Record<string, unknown> {
  const settings: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) continue;
    if (NUMBER_KEYS.includes(key)) {
      // Cleared: leave it out, which the server reads as "not set".
      if (value === null || value === "") continue;
      settings[key] = Number(value);
    } else if (TIME_KEYS.includes(key)) {
      settings[key] = String(value ?? "").trim().slice(0, 5);
    } else {
      settings[key] = value;
    }
  }
  return settings;
}

export function toComplianceSaveBody(draft: ComplianceRuleDraft): ComplianceRuleSavePayload {
  return {
    name: draft.name.trim(),
    description: draft.description.trim() || null,
    rule_type: draft.rule_type,
    category: draft.category,
    enforcement: draft.enforcement,
    regulatory_authority: draft.regulatory_authority.trim() || null,
    legal_reference: draft.legal_reference.trim() || null,
    source: draft.source.trim() || null,
    jurisdiction_type: draft.jurisdiction_type,
    country: draft.country,
    state: draft.state,
    region: draft.region.trim(),
    city: draft.city.trim(),
    postal: draft.postal.trim().toUpperCase(),
    collector_type: draft.collector_type,
    debt_type: draft.debt_type,
    channel: draft.channel || "All Channels",
    logic: draft.logic,
    conditions: draft.conditions
      .filter((item) => item.field)
      .map((item) => ({
        id: item.id,
        field: item.field,
        operator: item.operator || "Equals",
        value: item.value.trim(),
        period: item.period || 7,
      })),
    settings: settingsFromDraft(draft.settings),
    action: draft.action,
    override_policy: draft.override_policy,
    priority: draft.priority.trim() === "" ? null : Number(draft.priority),
    effective_from: draft.effective_from || null,
    effective_until: draft.effective_until || null,
    client_id: draft.client_id,
    reason: draft.change_reason.trim() || undefined,
  };
}

function text(value: unknown) {
  return String(value ?? "").trim();
}

function isNumber(value: unknown) {
  return text(value) !== "" && Number.isFinite(Number(value));
}

function positive(value: unknown) {
  return isNumber(value) && Number(value) > 0;
}

/**
 * What stops the rule from being saved. `strict` adds the checks the server makes before a
 * rule can be submitted or stay in force.
 */
export function complianceSaveIssues(
  draft: ComplianceRuleDraft,
  ruleTypes: ComplianceRuleTypeOption[],
  options: { strict: boolean; requireReason: boolean },
) {
  const issues: string[] = [];
  const settings = draft.settings;
  const type = ruleTypes.find((item) => item.code === draft.rule_type);
  if (!draft.name.trim()) issues.push("Rule name is required.");
  if (!type) issues.push("Select a rule type.");
  if (!draft.category) issues.push("Pick the kind of rule in step 1.");
  if (!draft.country) issues.push("Country is required.");
  if (draft.effective_from && draft.effective_until && draft.effective_until < draft.effective_from) {
    issues.push("Effective until must follow effective from.");
  }
  if (draft.client_id != null && draft.action === "Allow") {
    issues.push("Client-specific rules may only add restrictions, not bypass inherited requirements.");
  }
  for (const key of TIME_KEYS) {
    if (text(settings[key]) && !TIME_RE.test(text(settings[key]).slice(0, 5))) {
      issues.push(`${key.replace(/_/g, " ")} must be a time (HH:MM).`);
    }
  }
  for (const key of NUMBER_KEYS) {
    if (text(settings[key]) && !(isNumber(settings[key]) && Number(settings[key]) >= 0)) {
      issues.push(`${key.replace(/_/g, " ")} must be a number of zero or more.`);
    }
  }
  if (options.requireReason && !draft.change_reason.trim()) {
    issues.push("A reason for the change is required.");
  }
  if (!options.strict) return issues;

  const needs = type?.needs || [];
  const days = Array.isArray(settings.days) ? settings.days : [];
  const numericConditions = draft.conditions.filter((item) => NUMERIC_FIELDS.includes(item.field));
  if (!draft.legal_reference.trim()) issues.push("Regulatory reference is required.");
  if (!draft.effective_from) issues.push("Effective from is required.");
  if (draft.enforcement === "Mandatory" && draft.action === "Allow") {
    issues.push("A Mandatory rule needs a restricting action. Allow is not a restriction.");
  }
  if (draft.enforcement === "Mandatory" && draft.override_policy === "Client Configurable") {
    issues.push("A Mandatory rule cannot be overridden by the client.");
  }
  if (needs.includes("hours")) {
    if (!text(settings.start) || !text(settings.end)) {
      issues.push("Permitted hours need a start time and an end time.");
    } else if (text(settings.start) >= text(settings.end)) {
      issues.push("The end of the contact window must follow its start.");
    }
  }
  for (const [prefix, label] of [
    ["weekend", "Weekend"],
    ["saturday", "Saturday"],
    ["sunday", "Sunday"],
  ]) {
    const start = text(settings[`${prefix}_start`]);
    const end = text(settings[`${prefix}_end`]);
    if (Boolean(start) !== Boolean(end)) issues.push(`${label} hours need both a start time and an end time.`);
    else if (start && start >= end) issues.push(`${label} end must follow its start.`);
  }
  if ((needs.includes("hours") || needs.includes("days")) && !days.length) {
    issues.push("Select at least one permitted day.");
  }
  const hasLimit = ["daily", "weekly", "monthly", "interval_hours"].some((key) => positive(settings[key]));
  if (needs.includes("limit") && !hasLimit && !numericConditions.some((item) => isNumber(item.value))) {
    issues.push("A frequency rule needs a threshold and a rolling period.");
  }
  if (needs.includes("period") && !numericConditions.some((item) => positive(item.value))) {
    issues.push("This rule type needs a period of at least one day.");
  }
  if (needs.includes("retention") && !positive(settings.retention_days)) {
    issues.push("Record retention needs a number of days.");
  }
  for (const item of numericConditions) {
    if (item.operator !== "Between" && !isNumber(item.value)) issues.push(`${item.field} needs a numeric value.`);
  }
  if (
    !draft.conditions.length &&
    !hasLimit &&
    !positive(settings.consent_expiry_days) &&
    !text(settings.required_text)
  ) {
    issues.push("Add at least one condition or limit. This rule can never apply.");
  }
  return issues;
}

const SETTING_LABELS: Record<string, string> = {
  start: "Weekday start",
  end: "Weekday end",
  weekend_start: "Weekend start",
  weekend_end: "Weekend end",
  saturday_start: "Saturday start",
  saturday_end: "Saturday end",
  sunday_start: "Sunday start",
  sunday_end: "Sunday end",
  days: "Permitted days",
  daily: "Maximum per day",
  weekly: "Maximum per week",
  monthly: "Maximum per month",
  interval_hours: "Minimum interval (hours)",
  combined: "Combine attempts across channels",
  count_events: "Contacts counted",
  scope: "Counted per",
  consent_method: "Consent capture method",
  consent_expiry_days: "Consent expiry (days)",
  resubscribe: "Re-subscription eligible",
  promotional_only: "Promotional communications only",
  reply: "Communication capability",
  keywords: "Unsubscribe / help keywords",
  required_text: "Required disclosure / opt-out language",
  retention_days: "Record retention period (days)",
};

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function settingText(key: string, value: unknown) {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (key === "days" && Array.isArray(value)) return value.map((day) => WEEKDAYS[Number(day)] ?? day).join(", ");
  if (Array.isArray(value)) return value.join(", ");
  return text(value);
}

/** Stored settings that affect this rule, ready to display. Blank and zero ("no limit") are left out. */
export function describeSettings(rule: ComplianceApiRule, type?: ComplianceRuleTypeOption) {
  const settings = rule.settings || {};
  const keys = settingKeysFor(type, rule.category);
  // Applies to a rule of any category.
  if (settings.promotional_only === true && !keys.includes("promotional_only")) keys.push("promotional_only");
  return keys
    .map((key) => ({ key, label: SETTING_LABELS[key] ?? key, value: settingText(key, settings[key]) }))
    .filter((item) => item.value !== "" && item.value !== "0");
}
