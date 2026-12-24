import { apiRequest } from "./client";
import type {
  ComplianceApiListResponse,
  ComplianceApiRule,
  ClientComplianceRulesResponse,
  ComplianceJurisdictionsResponse,
} from "../types";
import type {
  ComplianceEvaluateBody,
  ComplianceEvaluation,
  ComplianceHistory,
  ComplianceHoliday,
  ComplianceHolidayBody,
  ComplianceRuleCatalog,
  ComplianceRuleSavePayload,
} from "../types/compliance";

export interface ComplianceListParams {
  search?: string;
  country?: string;
  state?: string;
  category?: string;
  rule_type?: string;
  channel?: string;
  enforcement?: string;
  status?: string;
  client_id?: number;
  sort?: string;
  order?: "asc" | "desc";
  limit?: number;
  offset?: number;
}

function query(params: object) {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value == null || value === "") continue;
    q.set(key, String(value));
  }
  const text = q.toString();
  return text ? `?${text}` : "";
}

/** Dropdown lists for the compliance screens (`GET /payflow/compliance/catalog`). */
export function getComplianceRuleCatalog() {
  return apiRequest<ComplianceRuleCatalog>("/payflow/compliance/catalog");
}

/** Countries, or states for one country (`GET /payflow/compliance/jurisdictions`). */
export function getComplianceJurisdictions(country?: string, state?: string) {
  return apiRequest<ComplianceJurisdictionsResponse>(
    `/payflow/compliance/jurisdictions${query({ country, state })}`,
  );
}

export function listComplianceRules(params: ComplianceListParams = {}) {
  return apiRequest<ComplianceApiListResponse>(`/payflow/compliance/rules${query(params)}`);
}

export function activateListedComplianceRule(ruleId: number, reason?: string) {
  return apiRequest<ComplianceApiRule>(`/payflow/compliance/rules/${ruleId}/activate`, {
    method: "POST",
    body: reason ? { reason } : {},
  });
}

export function deactivateListedComplianceRule(ruleId: number, reason: string) {
  return apiRequest<ComplianceApiRule>(`/payflow/compliance/rules/${ruleId}/deactivate`, {
    method: "POST",
    body: { reason },
  });
}

export function duplicateListedComplianceRule(ruleId: number) {
  return apiRequest<ComplianceApiRule>(`/payflow/compliance/rules/${ruleId}/duplicate`, {
    method: "POST",
  });
}

export function getComplianceRule(ruleId: number) {
  return apiRequest<ComplianceApiRule>(`/payflow/compliance/rules/${ruleId}`);
}

export function createComplianceRule(body: ComplianceRuleSavePayload) {
  return apiRequest<ComplianceApiRule>("/payflow/compliance/rules", {
    method: "POST",
    body,
  });
}

export function updateComplianceRule(ruleId: number, body: ComplianceRuleSavePayload) {
  return apiRequest<ComplianceApiRule>(`/payflow/compliance/rules/${ruleId}/update`, {
    method: "POST",
    body,
  });
}

export function duplicateComplianceRule(ruleId: number) {
  return duplicateListedComplianceRule(ruleId);
}

export function submitComplianceRule(ruleId: number, reason?: string) {
  return apiRequest<ComplianceApiRule>(`/payflow/compliance/rules/${ruleId}/submit`, {
    method: "POST",
    body: reason ? { reason } : {},
  });
}

export function approveComplianceRule(ruleId: number, reason?: string, activate = true) {
  return apiRequest<ComplianceApiRule>(`/payflow/compliance/rules/${ruleId}/approve`, {
    method: "POST",
    body: { reason, activate },
  });
}

export function rejectComplianceRule(ruleId: number, reason: string) {
  return apiRequest<ComplianceApiRule>(`/payflow/compliance/rules/${ruleId}/reject`, {
    method: "POST",
    body: { reason },
  });
}

export function activateComplianceRule(ruleId: number, reason?: string) {
  return activateListedComplianceRule(ruleId, reason);
}

export function deactivateComplianceRule(ruleId: number, reason: string) {
  return deactivateListedComplianceRule(ruleId, reason);
}

export function archiveComplianceRule(ruleId: number, reason?: string) {
  return apiRequest<ComplianceApiRule>(`/payflow/compliance/rules/${ruleId}/archive`, {
    method: "POST",
    body: reason ? { reason } : {},
  });
}

export function getComplianceRuleHistory(ruleId: number) {
  return apiRequest<ComplianceHistory>(`/payflow/compliance/rules/${ruleId}/history`);
}

/** Plain-language AI summary: "What it is", "When it applies", "What happens". */
export function explainComplianceRule(ruleId: number) {
  return apiRequest<{ text: string }>(`/payflow/compliance/rules/${ruleId}/explain`, { method: "POST" });
}

/** Rule testing: would this contact be allowed? */
export function evaluateCompliance(body: ComplianceEvaluateBody) {
  return apiRequest<ComplianceEvaluation>("/payflow/compliance/evaluate", { method: "POST", body });
}

export function listComplianceHolidays() {
  return apiRequest<{ holidays: ComplianceHoliday[] }>("/payflow/compliance/holidays");
}

/** Add a restricted date, or edit one when `holidayId` is given. Operations Admin. */
export function saveComplianceHoliday(body: ComplianceHolidayBody, holidayId?: number | null) {
  return apiRequest<ComplianceHoliday>(
    holidayId == null ? "/payflow/compliance/holidays" : `/payflow/compliance/holidays/${holidayId}/update`,
    { method: "POST", body },
  );
}

export function deleteComplianceHoliday(holidayId: number) {
  return apiRequest<{ message: string }>(`/payflow/compliance/holidays/${holidayId}/delete`, {
    method: "POST",
  });
}

/** Rules in force for a saved client (`GET /payflow/clients/{id}/compliance-rules`). */
export function getClientComplianceRules(clientId: number) {
  return apiRequest<ClientComplianceRulesResponse>(`/payflow/clients/${clientId}/compliance-rules`);
}

/** Switch one non-mandatory rule on or off. Reason is required. */
export function updateClientComplianceRule(
  clientId: number,
  body: { rule_id: number; enabled: boolean; reason: string },
) {
  return apiRequest<ClientComplianceRulesResponse>(
    `/payflow/clients/${clientId}/compliance-rules/update`,
    { method: "POST", body },
  );
}

/** Re-link the client to the rules of its current jurisdiction. */
export function syncClientComplianceRules(clientId: number) {
  return apiRequest<ClientComplianceRulesResponse>(
    `/payflow/clients/${clientId}/compliance-rules/sync`,
    { method: "POST", body: {} },
  );
}

/**
 * Active rules for a place, used only before a client id exists.
 * The client endpoint does the real jurisdiction match after the client is saved.
 */
export async function previewActiveComplianceRules(country: string, state?: string) {
  const scoped = await listComplianceRules({
    country,
    state: state || undefined,
    status: "Active",
    limit: 200,
  });
  // Another client's own rules never apply to a client that is still being created.
  const shared = scoped.rules.filter((rule) => rule.client_id == null);
  if (!state) return shared;
  const countryWide = await listComplianceRules({ country, status: "Active", limit: 200 });
  const seen = new Set(shared.map((rule) => rule.id));
  const broader = countryWide.rules.filter((rule) => rule.client_id == null && !rule.state && !seen.has(rule.id));
  return [...shared, ...broader];
}

export interface ComplianceAuditEntry {
  id: number;
  entity_type: string | null;
  entity_id: number | null;
  rule_id: number | null;
  rule_name: string | null;
  client_id: number | null;
  client_name: string | null;
  account_id: number | null;
  account_reference: string | null;
  event: string | null;
  reason: string | null;
  before: unknown;
  after: unknown;
  approval: string | null;
  by: string | null;
  at: string | null;
}

export interface ComplianceAuditList {
  audit: ComplianceAuditEntry[];
  total: number;
}

export interface ComplianceAuditParams {
  rule_id?: number;
  entity_type?: string;
  client_id?: number;
  account_id?: number;
  limit?: number;
  offset?: number;
}

/** Operations Admin audit log (`GET /payflow/compliance/audit`). */
export function listComplianceAudit(params: ComplianceAuditParams = {}) {
  return apiRequest<ComplianceAuditList>(`/payflow/compliance/audit${query(params)}`);
}
