import type {
  PayflowAdaptiveDecision,
  PayflowAdaptiveFollowUpTypesResponse,
  PayflowAdaptiveModifyPayload,
  PayflowAdaptiveReassessResponse,
  PayflowAdaptiveSnapshot,
} from "../types/adaptive";
import { ApiError, apiRequest, apiRequestBlob, apiRequestMultipart } from "./client";
import { cachedAsync, invalidateCache } from "../lib/dedupeAsync";
import { deletionSource } from "../lib/deletionSource";
import type {
  MenusResponse,
  DeletionLog,
  PayflowAccessContext,
  PayflowAccountsListResponse,
  PayflowAccount,
  PayflowBulkUploadResult,
  PayflowImportPreviewResponse,
  PayflowImportJob,
  PayflowImportListResponse,
  PayflowImportRun,
  PayflowClientDetail,
  PayflowClientsListResponse,
  PayflowCommunication,
  PayflowCommExportReport,
  PayflowEmailProviderStatus,
  PayflowSenderDomain,
  PayflowSenderIdentity,
  PayflowCommunicationEligibility,
  PayflowCommunicationsListResponse,
  PayflowAccountEmailUnsubscribeResponse,
  PayflowAccountSenderOverride,
  PayflowEmailUnsubscribeListResponse,
  ManualSmsSendResponse,
  PayflowOperationalException,
  PayflowOperationalExceptionsListResponse,
  PayflowAccountPaymentsResponse,
  PayflowPaymentLink,
  PayflowPaymentLinksListResponse,
  PayflowDashboardResponse,
  PayflowIntegration,
  PayflowIntegrationsListResponse,
  PayflowMappingCatalogResponse,
  PayflowNotification,
  PayflowNotificationsListResponse,
  PayflowPermissionGroup,
  PayflowPortfolio,
  PayflowPortfolioDetail,
  PayflowPortfoliosResponse,
  PayflowReview,
  PayflowReviewsListResponse,
  PayflowRoleListItem,
  PayflowRule,
  PayflowRulesListResponse,
  PayflowStrategiesListResponse,
  PayflowStrategy,
  PayflowStrategyStep,
  PayflowUser,
  PayflowUsersListResponse,
  PayflowAccountWorkflowExecutionResponse,
  PayflowWorkflowRun,
  PayflowWorkflowWorkerLogsResponse,
  PayflowSenderHistoryItem,
  PayflowSuggestedSteps,
  PayflowSourceSystem,
} from "../types";

export function getPayflowAccessContext() {
  return cachedAsync("payflow:access-context", () =>
    apiRequest<PayflowAccessContext>("/payflow/access-context"),
  );
}

export function getPayflowMenus() {
  return cachedAsync("payflow:menus", () => apiRequest<MenusResponse>("/payflow/menus"));
}

export function listPayflowUsers(params?: {
  search?: string;
  role_code?: string;
  status?: string;
}) {
  const q = new URLSearchParams();
  if (params?.search) q.set("search", params.search);
  if (params?.role_code) q.set("role_code", params.role_code);
  if (params?.status) q.set("status", params.status);
  const qs = q.toString();
  return apiRequest<PayflowUsersListResponse>(`/payflow/users${qs ? `?${qs}` : ""}`);
}

export function getPayflowUser(userId: string) {
  return apiRequest<PayflowUser>(`/payflow/users/${userId}`);
}

export async function createPayflowUser(payload: {
  full_name: string;
  email: string;
  role_code: string;
  status?: string;
  client_ids?: number[];
  permission_codes?: string[];
}) {
  const user = await apiRequest<PayflowUser>("/payflow/users", {
    method: "POST",
    body: payload,
  });
  invalidateCache("payflow:");
  return user;
}

export async function updatePayflowUser(
  userId: string,
  payload: {
    full_name?: string;
    role_code?: string;
    confirm_role_change?: boolean;
  },
) {
  // Email is immutable after create — never send it on update.
  const user = await apiRequest<PayflowUser>(`/payflow/users/${userId}/update`, {
    method: "POST",
    body: payload,
  });
  invalidateCache("payflow:");
  return user;
}

export async function resendPayflowInvitation(userId: string) {
  return apiRequest<{ message: string; activation_link?: string | null }>(
    `/payflow/users/${userId}/resend-invitation`,
    { method: "POST" },
  );
}

export async function deactivatePayflowUser(userId: string) {
  const user = await apiRequest<PayflowUser>(`/payflow/users/${userId}/deactivate`, {
    method: "POST",
  });
  invalidateCache("payflow:");
  return user;
}

export async function reactivatePayflowUser(userId: string) {
  const user = await apiRequest<PayflowUser>(`/payflow/users/${userId}/reactivate`, {
    method: "POST",
  });
  invalidateCache("payflow:");
  return user;
}

export async function deletePayflowUser(userId: string) {
  const res = await apiRequest<{ message: string }>(
    `/payflow/users/${userId}/delete${deletionSource()}`,
    { method: "POST" },
  );
  invalidateCache("payflow:");
  return res;
}

export function listPayflowRoles() {
  return apiRequest<{ roles: PayflowRoleListItem[] }>("/payflow/roles");
}

/**
 * List PayFlow clients. Called with no args (e.g. from the client-assignment
 * picker) this stays cached exactly as before. Called with filter params
 * (Clients list page) it always hits the API so filtering stays live.
 */
export function listPayflowClients(params?: {
  search?: string;
  status?: string;
  client_type?: string;
  business_domain?: string;
  ai_mode?: string;
  supervisor_user_id?: string;
  source?: PayflowSourceSystem;
}) {
  if (!params || Object.values(params).every((v) => !v)) {
    return cachedAsync("payflow:clients", () =>
      apiRequest<PayflowClientsListResponse>("/payflow/clients"),
    );
  }
  const q = new URLSearchParams();
  if (params.search) q.set("search", params.search);
  if (params.status) q.set("status", params.status);
  if (params.client_type) q.set("client_type", params.client_type);
  if (params.business_domain) q.set("business_domain", params.business_domain);
  if (params.ai_mode) q.set("ai_mode", params.ai_mode);
  if (params.supervisor_user_id) q.set("supervisor_user_id", params.supervisor_user_id);
  if (params.source) q.set("source", params.source);
  const qs = q.toString();
  return apiRequest<PayflowClientsListResponse>(`/payflow/clients${qs ? `?${qs}` : ""}`);
}

export function getPayflowClient(clientId: number) {
  return apiRequest<PayflowClientDetail>(`/payflow/clients/${clientId}`);
}

export async function createPayflowClient(payload: {
  name: string;
  code: string;
  client_type?: string;
  business_domain?: string;
  industry?: string;
  ai_mode?: string;
  source_system?: PayflowSourceSystem;
}) {
  const client = await apiRequest<PayflowClientDetail>("/payflow/clients", {
    method: "POST",
    body: payload,
  });
  invalidateCache("payflow:");
  return client;
}

export interface UpdatePayflowClientPayload {
  name?: string;
  code?: string;
  client_type?: string;
  business_domain?: string;
  industry?: string;
  category?: string;
  ai_mode?: string;
  data_source_type?: string | null;
  /** Sent together with data_source_type. */
  source_system?: PayflowSourceSystem;
  connection_status?: string;
  crm_system_name?: string;
  integration_ref?: string;
  environment?: string;
  sync_frequency?: string;
  brand_name?: string;
  sender_name?: string;
  email_from?: string;
  sms_sender_id?: string;
  channels?: { email?: boolean; sms?: boolean; whatsapp?: boolean };
  governance_rules?: string[];
  payment_settings?: {
    allow_partial?: boolean;
    allow_plans?: boolean;
    allow_payment_plan?: boolean;
    min_partial_amount?: number;
    min_plan_amount?: number;
    stripe_payments_enabled?: boolean;
    accepted_currencies?: string[];
    plan_limits?: Array<{
      id?: string;
      min_balance?: number;
      max_balance?: number | null;
      max_term_months?: number;
    }>;
  };
  /** Whole days of communication history kept available for search and export. */
  communication_retention_days?: number;
  /** Required by the API when the new retention window is shorter than the saved one. */
  confirm_retention_shorten?: boolean;
  mappings?: {
    source_field: string;
    payflow_field?: string | null;
    sample_value?: string | null;
    status?: string;
  }[];
  supervisor_user_ids?: string[];
  inbound_reply_settings?: {
    enabled: boolean;
    wait_minutes: number;
    template: string;
  };
}

export async function updatePayflowClient(
  clientId: number,
  payload: UpdatePayflowClientPayload,
) {
  const client = await apiRequest<PayflowClientDetail>(`/payflow/clients/${clientId}/update`, {
    method: "POST",
    body: payload,
  });
  invalidateCache("payflow:");
  return client;
}

export async function deletePayflowClient(clientId: number) {
  const res = await apiRequest<{ message: string }>(
    `/payflow/clients/${clientId}/delete${deletionSource()}`,
    { method: "POST" },
  );
  invalidateCache("payflow:");
  return res;
}

export async function uploadPayflowClientLogo(clientId: number, file: File) {
  const form = new FormData();
  form.append("file", file);
  const client = await apiRequestMultipart<PayflowClientDetail>(
    `/payflow/clients/${clientId}/logo`,
    form,
  );
  invalidateCache("payflow:");
  return client;
}

export async function removePayflowClientLogo(clientId: number) {
  const client = await apiRequest<PayflowClientDetail>(
    `/payflow/clients/${clientId}/logo/delete`,
    { method: "POST" },
  );
  invalidateCache("payflow:");
  return client;
}

/** SendGrid and sender changes of a client, newest first. Needs `edit_client`. */
export function getClientSenderHistory(clientId: number) {
  return apiRequest<{ items: PayflowSenderHistoryItem[] }>(
    `/payflow/clients/${clientId}/sender-history`,
  );
}

export function getClientEmailProvider(clientId: number) {
  return apiRequest<PayflowEmailProviderStatus>(`/payflow/clients/${clientId}/email-provider`);
}

export async function upsertClientEmailProvider(
  clientId: number,
  body: {
    api_key?: string;
    webhook_verification_key?: string;
    label?: string;
    is_active?: boolean;
  },
) {
  const res = await apiRequest<PayflowEmailProviderStatus>(
    `/payflow/clients/${clientId}/email-provider/upsert`,
    { method: "POST", body },
  );
  invalidateCache("payflow:");
  return res;
}

export async function testClientEmailProvider(clientId: number) {
  const res = await apiRequest<PayflowEmailProviderStatus>(
    `/payflow/clients/${clientId}/email-provider/test`,
    { method: "POST" },
  );
  invalidateCache("payflow:");
  return res;
}

export async function deleteClientEmailProvider(clientId: number) {
  const res = await apiRequest<PayflowEmailProviderStatus>(
    `/payflow/clients/${clientId}/email-provider/delete`,
    { method: "POST" },
  );
  invalidateCache("payflow:");
  return res;
}

export function listClientSenderIdentities(clientId: number) {
  return apiRequest<{ items: PayflowSenderIdentity[] }>(
    `/payflow/clients/${clientId}/sender-identities`,
  );
}

export function listClientSenderDomains(clientId: number) {
  return apiRequest<{ items: PayflowSenderDomain[] }>(
    `/payflow/clients/${clientId}/sender-domains`,
  );
}

export async function createClientSenderIdentity(
  clientId: number,
  body: {
    email: string;
    display_name?: string;
    is_primary?: boolean;
    failover_order?: number;
  },
) {
  const res = await apiRequest<PayflowSenderIdentity>(
    `/payflow/clients/${clientId}/sender-identities`,
    { method: "POST", body },
  );
  invalidateCache("payflow:");
  return res;
}

export async function updateClientSenderIdentity(
  clientId: number,
  identityId: number,
  body: { display_name?: string; failover_order?: number },
) {
  const res = await apiRequest<PayflowSenderIdentity>(
    `/payflow/clients/${clientId}/sender-identities/${identityId}/update`,
    { method: "POST", body },
  );
  invalidateCache("payflow:");
  return res;
}

export async function toggleClientSenderIdentity(
  clientId: number,
  identityId: number,
  isEnabled: boolean,
) {
  const res = await apiRequest<PayflowSenderIdentity>(
    `/payflow/clients/${clientId}/sender-identities/${identityId}/toggle`,
    { method: "POST", body: { is_enabled: isEnabled } },
  );
  invalidateCache("payflow:");
  return res;
}

export async function setPrimaryClientSenderIdentity(clientId: number, identityId: number) {
  const res = await apiRequest<PayflowSenderIdentity>(
    `/payflow/clients/${clientId}/sender-identities/${identityId}/set-primary`,
    { method: "POST" },
  );
  invalidateCache("payflow:");
  return res;
}

export async function verifyClientSenderIdentity(clientId: number, identityId: number) {
  const res = await apiRequest<PayflowSenderIdentity>(
    `/payflow/clients/${clientId}/sender-identities/${identityId}/verify`,
    { method: "POST" },
  );
  invalidateCache("payflow:");
  return res;
}

export async function deleteClientSenderIdentity(clientId: number, identityId: number) {
  const res = await apiRequest<{ message: string }>(
    `/payflow/clients/${clientId}/sender-identities/${identityId}/delete`,
    { method: "POST" },
  );
  invalidateCache("payflow:");
  return res;
}

export async function activatePayflowClient(clientId: number) {
  const client = await apiRequest<PayflowClientDetail>(`/payflow/clients/${clientId}/activate`, {
    method: "POST",
  });
  invalidateCache("payflow:");
  return client;
}

export function listPayflowClientPortfolios(clientId: number) {
  return apiRequest<PayflowPortfoliosResponse>(`/payflow/clients/${clientId}/portfolios`);
}

export function getPayflowClientPortfolio(clientId: number, portfolioId: number) {
  return apiRequest<PayflowPortfolioDetail>(
    `/payflow/clients/${clientId}/portfolios/${portfolioId}`,
  );
}

export async function createPayflowClientPortfolio(
  clientId: number,
  payload: { name: string; code: string; status?: string; description?: string },
) {
  const portfolio = await apiRequest<PayflowPortfolio>(
    `/payflow/clients/${clientId}/portfolios`,
    { method: "POST", body: payload },
  );
  invalidateCache("payflow:");
  return portfolio;
}

export async function updatePayflowClientPortfolio(
  clientId: number,
  portfolioId: number,
  payload: { name?: string; code?: string; status?: string; description?: string },
) {
  const portfolio = await apiRequest<PayflowPortfolio>(
    `/payflow/clients/${clientId}/portfolios/${portfolioId}/update`,
    { method: "POST", body: payload },
  );
  invalidateCache("payflow:");
  return portfolio;
}

export async function deletePayflowClientPortfolio(clientId: number, portfolioId: number) {
  const res = await apiRequest<{ message: string }>(
    `/payflow/clients/${clientId}/portfolios/${portfolioId}/delete${deletionSource()}`,
    { method: "POST" },
  );
  invalidateCache("payflow:");
  return res;
}

export function getPayflowClientMappingCatalog() {
  return cachedAsync("payflow:clients:mapping-catalog", () =>
    apiRequest<PayflowMappingCatalogResponse>("/payflow/clients/mapping-catalog"),
  );
}

export async function downloadPayflowClientsBulkTemplate() {
  const blob = await apiRequestBlob("/payflow/clients/bulk-template");
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "payflow_clients_bulk_template.xlsx";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(url);
}

export async function validatePayflowClientsBulk(
  file: File,
  sourceSystem: PayflowSourceSystem = "crm",
) {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("source_system", sourceSystem);
  return apiRequestMultipart<PayflowImportPreviewResponse>(
    "/payflow/clients/bulk-validate",
    formData,
  );
}

export async function startPayflowClientsBulkValidate(
  file: File,
  sourceSystem: PayflowSourceSystem = "crm",
) {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("source_system", sourceSystem);
  return apiRequestMultipart<PayflowImportJob>(
    "/payflow/clients/bulk-validate/start",
    formData,
  );
}

export async function uploadPayflowClientsBulk(
  file: File,
  sourceSystem: PayflowSourceSystem = "crm",
) {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("source_system", sourceSystem);
  const result = await apiRequestMultipart<PayflowBulkUploadResult>(
    "/payflow/clients/bulk-upload",
    formData,
  );
  invalidateCache("payflow:");
  return result;
}

export async function startPayflowClientsBulkUpload(
  file: File,
  sourceSystem: PayflowSourceSystem = "crm",
) {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("source_system", sourceSystem);
  const job = await apiRequestMultipart<PayflowImportJob>(
    "/payflow/clients/bulk-upload/start",
    formData,
  );
  invalidateCache("payflow:");
  return job;
}

export function listPayflowPermissions() {
  return cachedAsync("payflow:permissions", () =>
    apiRequest<{ groups: PayflowPermissionGroup[] }>("/payflow/permissions"),
  );
}

export async function createPayflowRole(payload: {
  name: string;
  scope: string;
  description?: string;
  permission_codes: string[];
}) {
  const res = await apiRequest<{ roles: PayflowRoleListItem[] }>("/payflow/roles", {
    method: "POST",
    body: payload,
  });
  invalidateCache("payflow:");
  return res;
}

export async function updatePayflowRole(
  roleId: number,
  payload: {
    name?: string;
    description?: string;
    permission_codes?: string[];
  },
) {
  const res = await apiRequest<{ roles: PayflowRoleListItem[] }>(
    `/payflow/roles/${roleId}/update`,
    { method: "POST", body: payload },
  );
  invalidateCache("payflow:");
  return res;
}

export async function deletePayflowRole(roleId: number) {
  const res = await apiRequest<{ message: string }>(
    `/payflow/roles/${roleId}/delete${deletionSource()}`,
    { method: "POST" },
  );
  invalidateCache("payflow:");
  return res;
}

/** Repeats the parameter: ?portfolio_ids=1&portfolio_ids=2 */
function appendIds(q: URLSearchParams, key: string, ids?: number[]) {
  for (const id of ids || []) q.append(key, String(id));
}

export function listPayflowAccounts(params?: {
  client_id?: number;
  portfolio_ids?: number[];
  status?: string;
  workflow?: string;
  human_review?: string;
  search?: string;
  limit?: number;
  offset?: number;
}) {
  const q = new URLSearchParams();
  if (params?.client_id != null) q.set("client_id", String(params.client_id));
  appendIds(q, "portfolio_ids", params?.portfolio_ids);
  if (params?.status) q.set("status", params.status);
  if (params?.workflow) q.set("workflow", params.workflow);
  if (params?.human_review) q.set("human_review", params.human_review);
  if (params?.search) q.set("search", params.search);
  if (params?.limit != null) q.set("limit", String(params.limit));
  if (params?.offset != null) q.set("offset", String(params.offset));
  const qs = q.toString();
  return apiRequest<PayflowAccountsListResponse>(`/payflow/accounts${qs ? `?${qs}` : ""}`);
}

export function getPayflowAccount(accountId: number) {
  return apiRequest<PayflowAccount>(`/payflow/accounts/${accountId}`);
}

export function updatePayflowAccountEmailConsent(
  accountId: number,
  emailConsent: boolean,
  details?: { reasons?: string[]; comment?: string },
) {
  const body: { email_consent: boolean; reasons?: string[]; comment?: string } = {
    email_consent: emailConsent,
  };
  // Reasons are recorded only when flipping to unsubscribed.
  if (!emailConsent) {
    const reasons = (details?.reasons || []).map((code) => code.trim()).filter(Boolean);
    if (reasons.length) body.reasons = reasons;
    const comment = details?.comment?.trim();
    if (comment) body.comment = comment;
  }
  return apiRequest<PayflowAccount>(`/payflow/accounts/${accountId}/email-consent/update`, {
    method: "POST",
    body,
  });
}

export function getPayflowAccountEmailUnsubscribe(accountId: number) {
  return apiRequest<PayflowAccountEmailUnsubscribeResponse>(
    `/payflow/accounts/${accountId}/email-unsubscribe`,
  );
}

export function getPayflowAccountSenderOverride(accountId: number) {
  return apiRequest<PayflowAccountSenderOverride>(
    `/payflow/accounts/${accountId}/sender-override`,
  );
}

export function listPayflowEmailUnsubscribes(params?: {
  client_id?: number;
  search?: string;
  date_from?: string;
  date_to?: string;
  review_required?: boolean;
  limit?: number;
  offset?: number;
}) {
  const q = new URLSearchParams();
  if (params?.client_id != null) q.set("client_id", String(params.client_id));
  if (params?.search) q.set("search", params.search);
  if (params?.date_from) q.set("date_from", params.date_from);
  if (params?.date_to) q.set("date_to", params.date_to);
  if (params?.review_required != null) {
    q.set("review_required", params.review_required ? "true" : "false");
  }
  if (params?.limit != null) q.set("limit", String(params.limit));
  if (params?.offset != null) q.set("offset", String(params.offset));
  const qs = q.toString();
  return apiRequest<PayflowEmailUnsubscribeListResponse>(
    `/payflow/email-unsubscribes${qs ? `?${qs}` : ""}`,
  );
}

export async function downloadPayflowAccountImportTemplate() {
  const blob = await apiRequestBlob("/payflow/imports/accounts/template");
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "payflow_daily_accounts_sample.xlsx";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(url);
}

export async function validatePayflowAccountImport(
  file: File,
  sourceSystem: PayflowSourceSystem = "crm",
) {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("source_system", sourceSystem);
  return apiRequestMultipart<PayflowImportPreviewResponse>(
    "/payflow/imports/accounts/validate",
    formData,
  );
}

export async function startPayflowAccountImportValidate(
  file: File,
  sourceSystem: PayflowSourceSystem = "crm",
) {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("source_system", sourceSystem);
  return apiRequestMultipart<PayflowImportJob>(
    "/payflow/imports/accounts/validate/start",
    formData,
  );
}

export async function uploadPayflowAccountImport(
  file: File,
  sourceSystem: PayflowSourceSystem = "crm",
) {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("source_system", sourceSystem);
  const result = await apiRequestMultipart<PayflowImportRun>(
    "/payflow/imports/accounts/upload",
    formData,
  );
  invalidateCache("payflow:");
  return result;
}

export async function startPayflowAccountImportUpload(
  file: File,
  sourceSystem: PayflowSourceSystem = "crm",
) {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("source_system", sourceSystem);
  const job = await apiRequestMultipart<PayflowImportJob>(
    "/payflow/imports/accounts/upload/start",
    formData,
  );
  invalidateCache("payflow:");
  return job;
}

export function listPayflowImports(params?: { type?: string; source?: PayflowSourceSystem }) {
  const q = new URLSearchParams();
  if (params?.type) q.set("type", params.type);
  if (params?.source) q.set("source", params.source);
  const qs = q.toString();
  return apiRequest<PayflowImportListResponse>(`/payflow/imports${qs ? `?${qs}` : ""}`);
}

export function getPayflowImport(importId: string | number) {
  return apiRequest<PayflowImportRun>(`/payflow/imports/${importId}`);
}

export function getPayflowImportJob(jobId: number) {
  return apiRequest<PayflowImportJob>(`/payflow/import-jobs/${jobId}`);
}

/** Poll until import job reaches completed/failed. Calls onProgress on each tick. */
export async function pollPayflowImportJob(
  jobId: number,
  onProgress?: (job: PayflowImportJob) => void,
  opts?: { intervalMs?: number; signal?: AbortSignal },
): Promise<PayflowImportJob> {
  const intervalMs = opts?.intervalMs ?? 500;
  let misses = 0;
  for (;;) {
    if (opts?.signal?.aborted) {
      throw new DOMException("Import polling aborted", "AbortError");
    }
    let job: PayflowImportJob | null = null;
    try {
      job = await getPayflowImportJob(jobId);
      misses = 0;
    } catch (err) {
      // The import runs on the server whether or not this poll gets through. One
      // dropped request must not be reported as "Import failed": keep asking, and
      // give up only on a real answer (not found / not allowed) or a long outage.
      const answered = err instanceof ApiError && err.status >= 400 && err.status < 500;
      misses += 1;
      if (answered || misses >= 20) throw err;
    }
    if (job) {
      onProgress?.(job);
      if (job.status === "completed" || job.status === "failed") {
        return job;
      }
    }
    await new Promise<void>((resolve, reject) => {
      const t = window.setTimeout(() => resolve(), intervalMs);
      opts?.signal?.addEventListener(
        "abort",
        () => {
          window.clearTimeout(t);
          reject(new DOMException("Import polling aborted", "AbortError"));
        },
        { once: true },
      );
    });
  }
}

export function listPayflowIntegrations(params?: {
  status?: string;
  client_id?: number;
  category?: string;
}) {
  const q = new URLSearchParams();
  if (params?.status) q.set("status", params.status);
  if (params?.client_id != null) q.set("client_id", String(params.client_id));
  if (params?.category) q.set("category", params.category);
  const qs = q.toString();
  return apiRequest<PayflowIntegrationsListResponse>(
    `/payflow/integrations${qs ? `?${qs}` : ""}`,
  );
}

export function getPayflowIntegration(integrationId: string) {
  return apiRequest<PayflowIntegration>(
    `/payflow/integrations/${encodeURIComponent(integrationId)}`,
  );
}

export async function testPayflowIntegration(integrationId: string) {
  return apiRequest<{ message: string; integration_id: string; status: string }>(
    `/payflow/integrations/${encodeURIComponent(integrationId)}/test`,
    { method: "POST" },
  );
}

export function listPayflowReviews(params?: {
  client_id?: number;
  portfolio_ids?: number[];
  account_id?: number;
  status?: string;
  priority?: string;
  reason?: string;
  rule_id?: number;
  proposed_action?: string;
  search?: string;
  waiting_bucket?: string;
  sort_by?: string;
  sort_dir?: "asc" | "desc";
  page?: number;
  page_size?: number;
}) {
  const q = new URLSearchParams();
  if (params?.client_id != null) q.set("client_id", String(params.client_id));
  appendIds(q, "portfolio_ids", params?.portfolio_ids);
  if (params?.account_id != null) q.set("account_id", String(params.account_id));
  if (params?.status) q.set("status", params.status);
  if (params?.priority) q.set("priority", params.priority);
  if (params?.reason) q.set("reason", params.reason);
  if (params?.rule_id != null) q.set("rule_id", String(params.rule_id));
  if (params?.proposed_action) q.set("proposed_action", params.proposed_action);
  if (params?.search) q.set("search", params.search);
  if (params?.waiting_bucket) q.set("waiting_bucket", params.waiting_bucket);
  q.set("sort_by", params?.sort_by || "created_at");
  q.set("sort_dir", params?.sort_dir || "desc");
  if (params?.page != null) q.set("page", String(params.page));
  if (params?.page_size != null) q.set("page_size", String(params.page_size));
  const qs = q.toString();
  return apiRequest<PayflowReviewsListResponse>(`/payflow/reviews${qs ? `?${qs}` : ""}`);
}

export function getPayflowReview(reviewId: number) {
  return apiRequest<PayflowReview>(`/payflow/reviews/${reviewId}`);
}

export async function approvePayflowReview(
  reviewId: number,
  payload?: { note?: string; decision_version?: number },
) {
  return apiRequest<PayflowReview>(`/payflow/reviews/${reviewId}/approve`, {
    method: "POST",
    body: payload || {},
  });
}

export async function modifyPayflowReview(
  reviewId: number,
  payload: { action: string; guidance?: string; decision_version?: number },
) {
  return apiRequest<PayflowReview>(`/payflow/reviews/${reviewId}/modify`, {
    method: "POST",
    body: payload,
  });
}

export async function rejectPayflowReview(
  reviewId: number,
  payload: { reason: string; comment?: string; decision_version?: number },
) {
  return apiRequest<PayflowReview>(`/payflow/reviews/${reviewId}/reject`, {
    method: "POST",
    body: payload,
  });
}

export async function holdPayflowReview(
  reviewId: number,
  payload?: { until?: string; reason?: string; decision_version?: number },
) {
  return apiRequest<PayflowReview>(`/payflow/reviews/${reviewId}/hold`, {
    method: "POST",
    body: payload || {},
  });
}

export async function releasePayflowReview(
  reviewId: number,
  payload?: { note?: string; decision_version?: number },
) {
  return apiRequest<PayflowReview>(`/payflow/reviews/${reviewId}/release`, {
    method: "POST",
    body: payload || {},
  });
}

export function listPayflowRules(params?: {
  client_id?: number;
  status?: string;
  category?: string;
  action?: string;
  rule_type?: string;
  search?: string;
}) {
  const q = new URLSearchParams();
  if (params?.client_id != null) q.set("client_id", String(params.client_id));
  if (params?.status) q.set("status", params.status);
  if (params?.category) q.set("category", params.category);
  if (params?.action) q.set("action", params.action);
  if (params?.rule_type) q.set("rule_type", params.rule_type);
  if (params?.search) q.set("search", params.search);
  const qs = q.toString();
  return apiRequest<PayflowRulesListResponse>(`/payflow/rules${qs ? `?${qs}` : ""}`);
}

export function getPayflowRule(ruleId: number) {
  return apiRequest<PayflowRule>(`/payflow/rules/${ruleId}`);
}

/** Create a rule, or update when ``id`` is set — same POST /payflow/rules. */
export async function createPayflowRule(payload: {
  id?: number;
  name: string;
  description?: string;
  rule_type?: string;
  client_id?: number | null;
  category: string;
  logic?: string;
  conditions: { id?: string; field: string; operator: string; value: string }[];
  action: string;
  status?: string;
}) {
  const result = await apiRequest<PayflowRule>("/payflow/rules", { method: "POST", body: payload });
  // Rules feed client governance catalog + rules list caches.
  invalidateCache("payflow:rules");
  invalidateCache("payflow:clients:mapping-catalog");
  return result;
}

/** Alias — same endpoint as create; pass ``id`` to update. */
export async function updatePayflowRule(
  ruleId: number,
  payload: Omit<Parameters<typeof createPayflowRule>[0], "id">,
) {
  return createPayflowRule({ ...payload, id: ruleId });
}

export async function activatePayflowRule(ruleId: number) {
  const result = await apiRequest<PayflowRule>(`/payflow/rules/${ruleId}/activate`, {
    method: "POST",
  });
  invalidateCache("payflow:rules");
  invalidateCache("payflow:clients:mapping-catalog");
  return result;
}

export async function deactivatePayflowRule(ruleId: number) {
  const result = await apiRequest<PayflowRule>(`/payflow/rules/${ruleId}/deactivate`, {
    method: "POST",
  });
  invalidateCache("payflow:rules");
  invalidateCache("payflow:clients:mapping-catalog");
  return result;
}

export async function deletePayflowRule(ruleId: number) {
  const res = await apiRequest<{ message: string }>(
    `/payflow/rules/${ruleId}/delete${deletionSource()}`,
    { method: "POST" },
  );
  invalidateCache("payflow:");
  return res;
}

export function listPayflowWorkflows(params?: {
  client_id?: number;
  portfolio_id?: number;
  status?: string;
  search?: string;
}) {
  const q = new URLSearchParams();
  if (params?.client_id != null) q.set("client_id", String(params.client_id));
  if (params?.portfolio_id != null) q.set("portfolio_id", String(params.portfolio_id));
  if (params?.status) q.set("status", params.status);
  if (params?.search) q.set("search", params.search);
  const qs = q.toString();
  return apiRequest<PayflowStrategiesListResponse>(`/payflow/workflows${qs ? `?${qs}` : ""}`);
}

export function getPayflowWorkflow(strategyId: number) {
  return apiRequest<PayflowStrategy>(`/payflow/workflows/${strategyId}`);
}

/** Steps from PayFlow AI for a workflow that is not saved yet. Nothing is stored. */
export function suggestPayflowWorkflowSteps(payload: {
  client_id: number;
  portfolio_id?: number | null;
  prompt: string;
  segment?: Record<string, string>;
}) {
  return apiRequest<PayflowSuggestedSteps>("/payflow/workflows/suggest-steps", {
    method: "POST",
    body: payload,
  });
}

/** Same shape as strategy steps from the API / canvas builders. */
export type PayflowWorkflowStepPayload = PayflowStrategyStep;

export async function createPayflowWorkflow(payload: {
  name: string;
  client_id: number;
  /** Null / omit = parent-level workflow (no sub-client). */
  portfolio_id?: number | null;
  summary?: string;
  coverage?: string;
  cases_covered?: number;
  segment?: Record<string, string>;
  steps: PayflowWorkflowStepPayload[];
  entry_node_id?: string;
  status?: string;
  source?: string;
  ai_context?: { label: string; value: string }[];
}) {
  return apiRequest<PayflowStrategy>("/payflow/workflows", { method: "POST", body: payload });
}

export async function updatePayflowWorkflow(
  strategyId: number,
  payload: {
    name?: string;
    summary?: string;
    coverage?: string;
    cases_covered?: number;
    segment?: Record<string, string>;
    steps?: PayflowWorkflowStepPayload[];
    entry_node_id?: string;
    note?: string;
    /** Adaptive switch only. Omit steps so the save does not send the workflow back to review. */
    adaptive?: boolean;
  },
) {
  return apiRequest<PayflowStrategy>(`/payflow/workflows/${strategyId}/update`, {
    method: "POST",
    body: payload,
  });
}

export async function savePayflowWorkflowDraft(strategyId: number) {
  return apiRequest<PayflowStrategy>(`/payflow/workflows/${strategyId}/save-draft`, {
    method: "POST",
  });
}

export async function beginPayflowWorkflowReview(strategyId: number) {
  return apiRequest<PayflowStrategy>(`/payflow/workflows/${strategyId}/begin-review`, {
    method: "POST",
  });
}

export async function submitPayflowWorkflowReview(strategyId: number) {
  return apiRequest<PayflowStrategy>(`/payflow/workflows/${strategyId}/submit-review`, {
    method: "POST",
  });
}

export async function approvePayflowWorkflow(
  strategyId: number,
  payload?: { note?: string },
) {
  return apiRequest<PayflowStrategy>(`/payflow/workflows/${strategyId}/approve`, {
    method: "POST",
    body: payload || {},
  });
}

export async function rejectPayflowWorkflow(strategyId: number, payload?: { note?: string }) {
  return apiRequest<PayflowStrategy>(`/payflow/workflows/${strategyId}/reject`, {
    method: "POST",
    body: payload || {},
  });
}

export async function activatePayflowWorkflow(
  strategyId: number,
  payload?: { note?: string },
) {
  return apiRequest<PayflowStrategy>(`/payflow/workflows/${strategyId}/activate`, {
    method: "POST",
    body: payload || {},
  });
}

export async function suggestPayflowWorkflows(payload: {
  client_id: number;
  /** Null / omit = parent-level suggest (no sub-client). */
  portfolio_id?: number | null;
}) {
  return apiRequest<{
    client_id: number;
    portfolio_id: number | null;
    portfolio_name: string;
    workflows: PayflowStrategy[];
  }>("/payflow/workflows/suggest", { method: "POST", body: payload });
}

export async function regeneratePayflowWorkflow(
  strategyId: number,
  payload: { remarks: string },
) {
  return apiRequest<PayflowStrategy>(`/payflow/workflows/${strategyId}/regenerate`, {
    method: "POST",
    body: payload,
  });
}

/**
 * AI writes / rewrites email & SMS step text. Status & origin stay unchanged.
 * `audience` rewrites one text: `"main"` or a version key. Omit it to rewrite the
 * step's main text and every version.
 */
export async function writePayflowWorkflowMessages(
  strategyId: number,
  payload?: {
    step_id?: string;
    remarks?: string;
    audience?: string;
    /** Adds missing follow-ups and writes only the ones without text. Do not send with step_id or audience. */
    follow_ups_only?: boolean;
  },
) {
  return apiRequest<PayflowStrategy>(`/payflow/workflows/${strategyId}/content`, {
    method: "POST",
    body: payload || {},
  });
}

/** Read-only audience profile for the main text and each age version. No AI, nothing saved. */
export function getPayflowWorkflowAudiences(strategyId: number) {
  return apiRequest<unknown>(`/payflow/workflows/${strategyId}/audiences`);
}

/** One background AI-suggest run (started by an import or an activation). */
export interface PayflowAiSuggestJob {
  id: number;
  client_id: number;
  portfolio_id: number | null;
  trigger: string;
  /** pending | running | done | skipped | failed */
  status: string;
  skip_reason?: string | null;
  error_message?: string | null;
  workflows_created: number;
  started_at?: string | null;
  finished_at?: string | null;
  created_at: string;
}

/**
 * "Suggest with AI" as a background run: the server answers at once with the job, and the
 * page follows it with listPayflowAiSuggestJobs. `started` is false when a run for this
 * scope was already waiting or running (that run is returned).
 */
export function startPayflowSuggestJob(payload: {
  client_id: number;
  /** Null / omit = parent-level suggest (no sub-client). */
  portfolio_id?: number | null;
}) {
  return apiRequest<{ started: boolean; job: PayflowAiSuggestJob }>(
    "/payflow/workflows/suggest-jobs",
    { method: "POST", body: payload },
  );
}

/** Latest AI-suggest runs for a client / portfolio, newest first. */
export function listPayflowAiSuggestJobs(clientId: number, portfolioId?: number | null) {
  const q = new URLSearchParams({ client_id: String(clientId) });
  if (portfolioId != null) q.set("portfolio_id", String(portfolioId));
  return apiRequest<PayflowAiSuggestJob[]>(`/payflow/ai-suggest-jobs?${q.toString()}`);
}

export function previewPayflowPortfolioSegments(clientId: number, portfolioId: number) {
  return apiRequest<{
    client_id: number;
    portfolio_id: number;
    portfolio_name: string;
    total_accounts: number;
    eligible_accounts: number;
    excluded: Record<string, number>;
    segments: {
      segment_id: string;
      label: string;
      segment: Record<string, string>;
      stats: Record<string, number | string>;
    }[];
  }>(`/payflow/clients/${clientId}/portfolios/${portfolioId}/segments`);
}

export async function deactivatePayflowWorkflow(strategyId: number) {
  return apiRequest<PayflowStrategy>(`/payflow/workflows/${strategyId}/deactivate`, {
    method: "POST",
  });
}

export async function deletePayflowWorkflow(strategyId: number) {
  const res = await apiRequest<{ message: string }>(
    `/payflow/workflows/${strategyId}/delete${deletionSource()}`,
    { method: "POST" },
  );
  invalidateCache("payflow:");
  return res;
}

export function listPayflowWorkflowWorkerLogs(params?: {
  client_id?: number;
  portfolio_id?: number;
  account_id?: number;
  strategy_id?: number;
  event_type?: string;
  level?: string;
  search?: string;
  limit?: number;
}) {
  const q = new URLSearchParams();
  if (params?.client_id != null) q.set("client_id", String(params.client_id));
  if (params?.portfolio_id != null) q.set("portfolio_id", String(params.portfolio_id));
  if (params?.account_id != null) q.set("account_id", String(params.account_id));
  if (params?.strategy_id != null) q.set("strategy_id", String(params.strategy_id));
  if (params?.event_type) q.set("event_type", params.event_type);
  if (params?.level) q.set("level", params.level);
  if (params?.search) q.set("search", params.search);
  if (params?.limit != null) q.set("limit", String(params.limit));
  const qs = q.toString();
  return apiRequest<PayflowWorkflowWorkerLogsResponse>(
    `/payflow/workflow-worker-logs${qs ? `?${qs}` : ""}`,
  );
}

export function getAccountWorkflowExecution(accountId: number) {
  return apiRequest<PayflowAccountWorkflowExecutionResponse>(
    `/payflow/accounts/${accountId}/workflow-execution`,
  );
}

export function getPayflowWorkflowRun(runId: number) {
  return apiRequest<PayflowWorkflowRun>(`/payflow/workflow-runs/${runId}`);
}

/** Follow-up type catalog: names, triggers, waiting period, First Time / Repeat. Read-only, no AI. */
export function listAdaptiveFollowUpTypes() {
  return apiRequest<PayflowAdaptiveFollowUpTypesResponse>("/payflow/adaptive/follow-up-types");
}

/** Adaptive card for one workflow run. The case page normally reads this from execution.adaptive. */
export function getWorkflowRunAdaptive(runId: number) {
  return apiRequest<PayflowAdaptiveSnapshot>(`/payflow/workflow-runs/${runId}/adaptive`);
}

export function approveAdaptiveDecision(decisionId: number, payload?: { note?: string }) {
  return apiRequest<PayflowAdaptiveDecision>(`/payflow/adaptive-decisions/${decisionId}/approve`, {
    method: "POST",
    body: payload?.note ? { note: payload.note } : {},
  });
}

export function rejectAdaptiveDecision(decisionId: number, payload?: { note?: string }) {
  return apiRequest<PayflowAdaptiveDecision>(`/payflow/adaptive-decisions/${decisionId}/reject`, {
    method: "POST",
    body: payload?.note ? { note: payload.note } : {},
  });
}

export function modifyAdaptiveDecision(decisionId: number, payload: PayflowAdaptiveModifyPayload) {
  return apiRequest<PayflowAdaptiveDecision>(`/payflow/adaptive-decisions/${decisionId}/modify`, {
    method: "POST",
    body: payload,
  });
}

/** Queues a fresh rules + AI look. The plan keeps running. Not the case "Suggest for case" call. */
export function reassessWorkflowRun(runId: number) {
  return apiRequest<PayflowAdaptiveReassessResponse>(`/payflow/workflow-runs/${runId}/reassess`, {
    method: "POST",
  });
}

export interface PayflowCommListParams {
  client_id?: number;
  portfolio_ids?: number[];
  account_id?: number;
  status?: string;
  channel?: string;
  purpose?: string;
  workflow?: string;
  search?: string;
  recipient_email?: string;
  sender_email?: string;
  date_from?: string;
  date_to?: string;
  limit?: number;
  offset?: number;
}

function commListQuery(params?: PayflowCommListParams, format?: "json" | "html") {
  const q = new URLSearchParams();
  if (params?.client_id != null) q.set("client_id", String(params.client_id));
  appendIds(q, "portfolio_ids", params?.portfolio_ids);
  if (params?.account_id != null) q.set("account_id", String(params.account_id));
  if (params?.status) q.set("status", params.status);
  if (params?.channel) q.set("channel", params.channel);
  if (params?.purpose) q.set("purpose", params.purpose);
  if (params?.workflow) q.set("workflow", params.workflow);
  if (params?.search) q.set("search", params.search);
  if (params?.recipient_email) q.set("recipient_email", params.recipient_email);
  if (params?.sender_email) q.set("sender_email", params.sender_email);
  if (params?.date_from) q.set("date_from", params.date_from);
  if (params?.date_to) q.set("date_to", params.date_to);
  if (format) q.set("format", format);
  else {
    if (params?.limit != null) q.set("limit", String(params.limit));
    if (params?.offset != null) q.set("offset", String(params.offset));
  }
  return q;
}

export function listPayflowComms(params?: PayflowCommListParams) {
  const qs = commListQuery(params).toString();
  return apiRequest<PayflowCommunicationsListResponse>(`/payflow/comms${qs ? `?${qs}` : ""}`);
}

/** All matching retained emails for the current filters (not the current page). */
export function exportPayflowComms(params?: PayflowCommListParams) {
  const qs = commListQuery(params, "json").toString();
  return apiRequest<PayflowCommExportReport>(`/payflow/comms/export?${qs}`, { method: "POST" });
}

/** Printable HTML for the same filters. The browser print dialog saves it as PDF. */
export function downloadPayflowCommsExportHtml(params?: PayflowCommListParams) {
  const qs = commListQuery(params, "html").toString();
  return apiRequestBlob(`/payflow/comms/export?${qs}`, { method: "POST" });
}

export function getPayflowAccountCommunicationEligibility(accountId: number) {
  return apiRequest<PayflowCommunicationEligibility>(
    `/payflow/accounts/${accountId}/communication-eligibility`,
  );
}

export function sendPayflowManualSms(
  accountId: number,
  payload: {
    body: string;
    purpose?: string;
    include_payment_link?: boolean;
    idempotency_key?: string;
  },
) {
  return apiRequest<ManualSmsSendResponse>(
    `/payflow/accounts/${accountId}/communications/sms/send`,
    { method: "POST", body: payload },
  );
}

export function sendPayflowManualEmail(
  accountId: number,
  payload: {
    subject: string;
    body: string;
    purpose?: string;
    include_payment_link?: boolean;
    idempotency_key?: string;
  },
) {
  return apiRequest<ManualSmsSendResponse>(
    `/payflow/accounts/${accountId}/communications/email/send`,
    { method: "POST", body: payload },
  );
}

export function resendPayflowCommunication(
  communicationId: number,
  payload?: { idempotency_key?: string },
) {
  return apiRequest<ManualSmsSendResponse>(`/payflow/comms/${communicationId}/resend`, {
    method: "POST",
    body: payload || {},
  });
}

export function listPayflowAccountPaymentLinks(accountId: number) {
  return apiRequest<PayflowPaymentLinksListResponse>(
    `/payflow/accounts/${accountId}/payment-links`,
  );
}

export function listPayflowAccountPayments(accountId: number) {
  return apiRequest<PayflowAccountPaymentsResponse>(
    `/payflow/accounts/${accountId}/payments`,
  );
}

export function getPayflowPaymentLink(linkId: number) {
  return apiRequest<PayflowPaymentLink>(`/payflow/payment-links/${linkId}`);
}

export function revokePayflowPaymentLink(linkId: number) {
  return apiRequest<PayflowPaymentLink>(`/payflow/payment-links/${linkId}/revoke`, {
    method: "POST",
    body: {},
  });
}

export function listPayflowOperationalExceptions(params?: {
  status?: string;
  exception_type?: string;
  client_id?: number;
  limit?: number;
  offset?: number;
}) {
  const q = new URLSearchParams();
  if (params?.status) q.set("status", params.status);
  if (params?.exception_type) q.set("exception_type", params.exception_type);
  if (params?.client_id != null) q.set("client_id", String(params.client_id));
  if (params?.limit != null) q.set("limit", String(params.limit));
  if (params?.offset != null) q.set("offset", String(params.offset));
  const qs = q.toString();
  return apiRequest<PayflowOperationalExceptionsListResponse>(
    `/payflow/exceptions${qs ? `?${qs}` : ""}`,
  );
}

export function getPayflowOperationalException(exceptionId: number) {
  return apiRequest<PayflowOperationalException>(`/payflow/exceptions/${exceptionId}`);
}

export function acknowledgePayflowOperationalException(exceptionId: number) {
  return apiRequest<PayflowOperationalException>(
    `/payflow/exceptions/${exceptionId}/acknowledge`,
    { method: "POST", body: {} },
  );
}

export function resolvePayflowOperationalException(
  exceptionId: number,
  payload?: { note?: string },
) {
  return apiRequest<PayflowOperationalException>(
    `/payflow/exceptions/${exceptionId}/resolve`,
    { method: "POST", body: payload || {} },
  );
}

export function getPayflowDashboard(params?: {
  date_range?: string;
  client_id?: number;
  portfolio_ids?: number[];
  channel?: string;
  workflow?: string;
  /** YYYY-MM-DD. Sent only with date_range=custom. */
  date_from?: string;
  /** YYYY-MM-DD. Sent only with date_range=custom. */
  date_to?: string;
}) {
  const q = new URLSearchParams();
  if (params?.date_range) q.set("date_range", params.date_range);
  if (params?.client_id != null) q.set("client_id", String(params.client_id));
  appendIds(q, "portfolio_ids", params?.portfolio_ids);
  if (params?.channel) q.set("channel", params.channel);
  if (params?.workflow) q.set("workflow", params.workflow);
  if (params?.date_from) q.set("date_from", params.date_from);
  if (params?.date_to) q.set("date_to", params.date_to);
  const qs = q.toString();
  return apiRequest<PayflowDashboardResponse>(`/payflow/dashboard${qs ? `?${qs}` : ""}`);
}

export function getPayflowComm(communicationId: number) {
  return apiRequest<PayflowCommunication>(`/payflow/comms/${communicationId}`);
}

export function listPayflowNotifications() {
  return apiRequest<PayflowNotificationsListResponse>("/payflow/notifications");
}

export async function markPayflowNotificationRead(notificationId: number) {
  return apiRequest<PayflowNotification>(`/payflow/notifications/${notificationId}/read`, {
    method: "POST",
  });
}

export async function markAllPayflowNotificationsRead() {
  return apiRequest<PayflowNotificationsListResponse>("/payflow/notifications/read-all", {
    method: "POST",
  });
}

export function listPayflowDeletionLogs(params?: {
  search?: string;
  entity_type?: string;
  limit?: number;
}) {
  const q = new URLSearchParams();
  if (params?.search) q.set("search", params.search);
  if (params?.entity_type) q.set("entity_type", params.entity_type);
  if (params?.limit) q.set("limit", String(params.limit));
  const qs = q.toString();
  return apiRequest<DeletionLog[]>(`/payflow/deletion-logs${qs ? `?${qs}` : ""}`);
}

export function previewPaymentReconciliation(params?: {
  client_id?: number;
  portfolio_id?: number;
  date_from?: string;
  date_to?: string;
  status?: string;
  limit?: number;
}) {
  const q = new URLSearchParams();
  if (params?.client_id) q.set("client_id", String(params.client_id));
  if (params?.portfolio_id) q.set("portfolio_id", String(params.portfolio_id));
  if (params?.date_from) {
    q.set(
      "date_from",
      params.date_from.includes("T")
        ? params.date_from
        : // Start of that day where the user is. (A bare date parses as UTC midnight,
          // which moved the start of the range by the user's UTC offset.)
          new Date(`${params.date_from}T00:00:00`).toISOString(),
    );
  }
  if (params?.date_to) {
    q.set(
      "date_to",
      params.date_to.includes("T")
        ? params.date_to
        : new Date(`${params.date_to}T23:59:59`).toISOString(),
    );
  }
  if (params?.status) q.set("status", params.status);
  if (params?.limit) q.set("limit", String(params.limit));
  const qs = q.toString();
  return apiRequest<{
    generated_at?: string;
    export_reference?: string;
    totals?: {
      transaction_count?: number;
      payment_amount_total?: number;
      refund_amount_total?: number;
    };
    row_count?: number;
    rows?: Record<string, string | number | null | undefined>[];
  }>(`/payflow/reports/payment-reconciliation${qs ? `?${qs}` : ""}`);
}

export function previewAiEvalExport(params?: { client_id?: number; limit?: number }) {
  const q = new URLSearchParams();
  if (params?.client_id) q.set("client_id", String(params.client_id));
  if (params?.limit) q.set("limit", String(params.limit));
  const qs = q.toString();
  return apiRequest<{
    generated_at?: string;
    export_reference?: string;
    totals?: {
      row_count?: number;
      workflow_versions?: number;
      human_reviews?: number;
    };
    performance?: {
      workflow_versions?: number;
      ai_origin_versions?: number;
      human_created_versions?: number;
      human_reviews?: number;
      hr_approved?: number;
      hr_rejected?: number;
      hr_modified?: number;
      hr_held?: number;
      hr_decided?: number;
      approval_rate_pct?: number | null;
      rejection_rate_pct?: number | null;
      modify_rate_pct?: number | null;
      avg_confidence?: number | null;
    };
    rows?: Record<string, unknown>[];
  }>(`/payflow/reports/ai-eval${qs ? `?${qs}` : ""}`);
}

export async function reassessPayflowCase(accountId: number) {
  const res = await apiRequest<{
    account_id: number;
    recommendation: Record<string, unknown>;
    case: PayflowAccount;
  }>(`/payflow/accounts/${accountId}/ai-reassess`, { method: "POST", body: {} });
  invalidateCache("payflow:");
  return res;
}
