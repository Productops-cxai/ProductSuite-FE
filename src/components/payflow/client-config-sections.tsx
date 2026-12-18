import { Link } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import {
  Field,
  TextInput,
  SelectInput,
  SearchableSelect,
  ChoiceCard,
  ToggleRow,
  Btn,
  StatusPill,
  DataTable,
  Td,
  type Tone,
} from "./lovable/payflow-ui";
import { resolveAvatarUrl } from "../ui/UserAvatar";
import { LogoCropModal } from "./LogoCropModal";
import { EmailSenderConfig } from "./EmailSenderConfig";
import { InboundReplySettingsCard } from "./replies/InboundReplySettingsCard";
import { ReplyDomainCard } from "./replies/ReplyDomainCard";
import type { SenderGate } from "../../lib/sender-attribution";
import { removePayflowClientLogo, uploadPayflowClientLogo } from "../../api/payflow";
import { ApiError } from "../../api/client";
import { useIsMobile } from "../../hooks/useIsMobile";
import {
  fetchCities,
  fetchCountryNames,
  fetchStates,
  getCountryMeta,
} from "../../lib/geo-api";
import type { PayflowClientMapping, PayflowClientSupervisor, PayflowUser } from "../../types";

export type ClientTypeLabel = "First Party" | "Third Party";
export type AiModeLabel = "Autopilot" | "Supervised AI";
export type ConnectionLabel =
  | "Not Connected"
  | "Connecting"
  | "Connected"
  | "Connection Failed";
export type MappingStatusLabel = "Mapped" | "Needs Attention" | "Unmapped" | "Validated";

export type DataSourceLabel = "CRM" | "ACE";

export const DATA_SOURCE_ENVIRONMENTS = ["Sandbox", "Production"] as const;
export const DATA_SOURCE_SYNC_FREQUENCIES = ["Every 15 minutes", "Hourly", "Daily"] as const;

export interface ClientDraftConfig {
  code: string;
  clientType: ClientTypeLabel;
  useCase: string;
  dataSource: DataSourceLabel | null;
  connection: ConnectionLabel;
  environment: string;
  syncFrequency: string;
  crmClientNumber: string;
  contactName: string;
  contactTitle: string;
  contactEmail: string;
  contactPhone: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  provinceState: string;
  country: string;
  postalCode: string;
  correspondenceLanguage: string;
  currencyCode: string;
  mappings: {
    sourceField: string;
    payflowField: string;
    sampleValue: string;
    status: MappingStatusLabel;
    isRequired: boolean;
  }[];
  brandName: string;
  logoUrl: string | null;
  senderName: string;
  emailFrom: string;
  smsSenderId: string;
  channels: { email: boolean; sms: boolean; whatsapp: boolean };
  governanceRules: string[];
  paymentSettings: {
    allow_partial: boolean;
    allow_plans: boolean;
    min_partial_amount: number;
    min_plan_amount: number;
    /** When false, public portal will not start Stripe Checkout for this client. */
    stripe_payments_enabled: boolean;
    /** Comma-separated ISO codes; empty = allow case/client currency only (no extra list). */
    accepted_currencies: string;
    /** Balance tiers that cap how long a payment plan may run. */
    plan_limits: PlanLimitRule[];
  };
  /** Whole days this client's communications stay searchable and exportable. */
  communicationRetentionDays: number;
}

/** Balance tier that limits how long a payment plan may run. */
export interface PlanLimitRule {
  id: string;
  min_balance: number;
  max_balance: number | null;
  max_term_months: number;
}

/** Best-practice limits auto-created when payment plans are switched on. */
export const DEFAULT_PLAN_LIMITS: PlanLimitRule[] = [
  { id: "pl-1", min_balance: 0, max_balance: 500, max_term_months: 3 },
  { id: "pl-2", min_balance: 500, max_balance: 1000, max_term_months: 5 },
  { id: "pl-3", min_balance: 1000, max_balance: 2000, max_term_months: 6 },
  { id: "pl-4", min_balance: 2000, max_balance: null, max_term_months: 12 },
];

const PLAN_LIMIT_TO_OPTIONS = ["500", "1000", "2000", "No limit"];
const PLAN_LIMIT_TERM_OPTIONS = ["3 months", "5 months", "6 months", "9 months", "12 months"];

export const RETENTION_PRESETS = [30, 60, 90, 180] as const;
export const MAX_RETENTION_DAYS = 3650;
const RETENTION_OPTIONS = ["30 Days", "60 Days", "90 Days", "180 Days", "Custom Days"];

export function retentionDaysIssue(days: number): string | null {
  if (!Number.isInteger(days) || days < 1) {
    return "Communication retention must be a whole number of at least 1 day.";
  }
  if (days > MAX_RETENTION_DAYS) {
    return `Communication retention cannot exceed ${MAX_RETENTION_DAYS} days.`;
  }
  return null;
}

function normalizeRetentionDays(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(n) || n < 1) return 30;
  return Math.min(MAX_RETENTION_DAYS, n);
}

function formatPlanLimitMoney(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value);
}

function normalizePlanLimits(raw: unknown): PlanLimitRule[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_PLAN_LIMITS.map((r) => ({ ...r }));
  }
  const out: PlanLimitRule[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const minRaw = row.min_balance ?? row.minBalance;
    const maxRaw = row.max_balance ?? row.maxBalance;
    const termRaw = row.max_term_months ?? row.maxTermMonths;
    const min_balance = Number(minRaw ?? 0);
    if (!Number.isFinite(min_balance)) continue;
    let max_balance: number | null = null;
    if (maxRaw !== null && maxRaw !== undefined && maxRaw !== "" && maxRaw !== "No limit") {
      const n = Number(maxRaw);
      if (!Number.isFinite(n)) continue;
      max_balance = n;
    }
    const max_term_months = Math.max(1, Math.min(36, Number(termRaw) || 12));
    out.push({
      id: String(row.id || `pl-${i + 1}`),
      min_balance,
      max_balance,
      max_term_months,
    });
  }
  return out.length ? out : DEFAULT_PLAN_LIMITS.map((r) => ({ ...r }));
}

export interface ClientDraft {
  name: string;
  industry: string;
  aiMode: AiModeLabel;
  supervisorUserIds: string[];
  config: ClientDraftConfig;
}

export interface SectionProps {
  draft: ClientDraft;
  patch: (p: Partial<ClientDraft>) => void;
  patchConfig: (p: Partial<ClientDraftConfig>) => void;
  supervisorUsers?: PayflowUser[];
  assignedUsers?: PayflowClientSupervisor[];
  payflowFields?: string[];
  governanceRules?: string[];
  readOnly?: boolean;
  /** AI mode only — falls back to readOnly when unset. */
  aiReadOnly?: boolean;
  /** Governance rules only — falls back to readOnly when unset. */
  governanceReadOnly?: boolean;
  clientId?: number | null;
  senderGate?: SenderGate | null;
  onSenderGateChange?: (gate: SenderGate | null) => void;
  onRefreshClient?: () => void;
  onClientUpdated?: (detail: {
    logo_url?: string | null;
    brand_name?: string;
    sender_name?: string;
    email_from?: string;
    sms_sender_id?: string;
    channels?: { email: boolean; sms: boolean; whatsapp: boolean };
  }) => void;
}

/** Canadian postal code: A1A 1A1 */
export const CLIENT_POSTAL_CODE_PATTERN = /^[A-Z]\d[A-Z] \d[A-Z]\d$/;
const US_ZIP_PATTERN = /^\d{5}(-\d{4})?$/;
const GENERIC_POSTAL_PATTERN = /^[A-Z0-9][A-Z0-9 -]{1,10}[A-Z0-9]$/;

type PostalRegion = "canada" | "us" | "other";

/** Same rule as the API (app/shared/postal.py): no country chosen means Canada. */
function postalRegion(country?: string | null): PostalRegion {
  const key = (country || "").trim().toUpperCase().replace(/\s+/g, " ");
  if (["", "CA", "CAN", "CANADA"].includes(key)) return "canada";
  if (["US", "USA", "UNITED STATES", "UNITED STATES OF AMERICA"].includes(key)) return "us";
  return "other";
}

/** Postal / ZIP code checked for the client's country (it used to be Canada-only). */
export function isValidClientPostalCode(value: string, country?: string | null): boolean {
  const cleaned = value.trim().toUpperCase();
  if (!cleaned) return true;
  const region = postalRegion(country);
  if (region === "canada") return CLIENT_POSTAL_CODE_PATTERN.test(cleaned);
  if (region === "us") return US_ZIP_PATTERN.test(cleaned);
  return GENERIC_POSTAL_PATTERN.test(cleaned);
}

export function postalCodeHint(country?: string | null): { format: string; error: string } {
  const region = postalRegion(country);
  if (region === "canada") {
    return {
      format: "A1A 1A1",
      error: "Use format A1A 1A1 (letter-number-letter space number-letter-number)",
    };
  }
  if (region === "us") {
    return { format: "12345 or 12345-6789", error: "Use a 5-digit ZIP code, or ZIP+4 (12345-6789)" };
  }
  return {
    format: "Letters, numbers, spaces and hyphens",
    error: "Use only letters, numbers, spaces and hyphens (3 to 12 characters)",
  };
}

export function postalCodeConfigIssues(draft: ClientDraft): string[] {
  if (isValidClientPostalCode(draft.config.postalCode, draft.config.country)) return [];
  return [`Postal code: ${postalCodeHint(draft.config.country).error}`];
}

/** General tab issues — required profile/contact/address fields + postal format. */
export function generalConfigIssues(draft: ClientDraft): string[] {
  const c = draft.config;
  const issues: string[] = [];
  if (!draft.name.trim()) issues.push("Client name is required");
  if (!c.code.trim()) issues.push("Client code is required");
  if (!c.clientType.trim()) issues.push("Client type is required");
  if (!c.useCase.trim()) issues.push("Business use case is required");
  if (!c.contactName.trim()) issues.push("Primary contact name is required");
  const email = c.contactEmail.trim();
  if (!email) issues.push("Primary contact email is required");
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    issues.push("Enter a valid primary contact email");
  }
  if (!c.contactPhone.trim()) issues.push("Primary contact phone is required");
  if (!c.country.trim()) issues.push("Country is required");
  if (!c.correspondenceLanguage.trim()) issues.push("Language is required");
  if (!c.currencyCode.trim()) issues.push("Currency is required");
  issues.push(...postalCodeConfigIssues(draft));
  return issues;
}

export function connectionTone(state: ConnectionLabel): Tone {
  switch (state) {
    case "Connected":
      return "success";
    case "Connecting":
      return "info";
    case "Connection Failed":
      return "danger";
    default:
      return "neutral";
  }
}

/** Saved operational source. File intake is not a CRM/ACE selection. */
export function operationalSourceFromDetail(detail: {
  data_source_type?: string | null;
  source_system?: string | null;
  source_system_label?: string | null;
}): DataSourceLabel | null {
  if ((detail.data_source_type || "").toLowerCase() !== "crm") return null;
  const system = `${detail.source_system || ""} ${detail.source_system_label || ""}`.toLowerCase();
  return system.includes("ace") ? "ACE" : "CRM";
}

export function connectionFromDetail(
  label?: string | null,
  status?: string | null,
): ConnectionLabel {
  const raw = `${label || ""} ${status || ""}`.toLowerCase().replace(/_/g, " ");
  if (raw.includes("fail")) return "Connection Failed";
  if (raw.includes("not connected")) return "Not Connected";
  if (raw.includes("connecting")) return "Connecting";
  if (raw.includes("connected")) return "Connected";
  return "Not Connected";
}

export function connectionToApi(label: ConnectionLabel): string {
  switch (label) {
    case "Connecting":
      return "connecting";
    case "Connected":
      return "connected";
    case "Connection Failed":
      return "connection_failed";
    default:
      return "not_connected";
  }
}

function optionsWithCurrent(options: readonly string[], current: string): string[] {
  if (current && !options.includes(current)) return [current, ...options];
  return [...options];
}

export function mappingSummary(config: ClientDraftConfig) {
  return {
    mapped: config.mappings.filter((m) => m.status === "Mapped" || m.status === "Validated").length,
    attention: config.mappings.filter((m) => m.status === "Needs Attention").length,
    unmapped: config.mappings.filter((m) => m.status === "Unmapped").length,
  };
}

export function emptyDraft(): ClientDraft {
  return {
    name: "",
    industry: "",
    aiMode: "Supervised AI",
    supervisorUserIds: [],
    config: {
      code: "",
      clientType: "Third Party",
      useCase: "Collections",
      dataSource: null,
      connection: "Not Connected",
      environment: "Sandbox",
      syncFrequency: "Every 15 minutes",
      crmClientNumber: "",
      contactName: "",
      contactTitle: "",
      contactEmail: "",
      contactPhone: "",
      addressLine1: "",
      addressLine2: "",
      city: "",
      provinceState: "",
      country: "",
      postalCode: "",
      correspondenceLanguage: "",
      currencyCode: "",
      mappings: [],
      brandName: "",
      logoUrl: null,
      senderName: "",
      emailFrom: "collections@payflow.io",
      smsSenderId: "PAYFLOW",
      channels: { email: true, sms: true, whatsapp: false },
      governanceRules: [],
      paymentSettings: {
        allow_partial: true,
        allow_plans: true,
        min_partial_amount: 25,
        min_plan_amount: 100,
        stripe_payments_enabled: true,
        accepted_currencies: "",
        plan_limits: DEFAULT_PLAN_LIMITS.map((r) => ({ ...r })),
      },
      communicationRetentionDays: 30,
    },
  };
}

export function draftFromDetail(
  detail: {
    name: string;
    code: string;
    industry?: string | null;
    category?: string | null;
    client_type_label?: string | null;
    ai_mode_label?: string | null;
    data_source_type?: string | null;
    source_system?: string | null;
    source_system_label?: string | null;
    connection_status?: string | null;
    connection_status_label?: string | null;
    crm_client_number?: string | null;
    contact_name?: string | null;
    contact_title?: string | null;
    contact_email?: string | null;
    contact_phone?: string | null;
    address_line1?: string | null;
    address_line2?: string | null;
    city?: string | null;
    province_state?: string | null;
    country?: string | null;
    postal_code?: string | null;
    correspondence_language?: string | null;
    currency_code?: string | null;
    environment?: string | null;
    sync_frequency?: string | null;
    brand_name?: string;
    logo_url?: string | null;
    sender_name?: string;
    email_from?: string;
    sms_sender_id?: string;
    channels?: { email: boolean; sms: boolean; whatsapp: boolean };
    governance_rules?: string[];
    mappings?: PayflowClientMapping[];
    supervisor_user_ids?: string[];
    communication_retention_days?: number | null;
    payment_settings?: {
      allow_partial?: boolean;
      allow_plans?: boolean;
      allow_payment_plan?: boolean;
      min_partial_amount?: number;
      min_plan_amount?: number;
      stripe_payments_enabled?: boolean;
      accepted_currencies?: string[] | string;
      plan_limits?: unknown;
    } | null;
  },
): ClientDraft {
  const ps = detail.payment_settings || {};
  const acceptedList = Array.isArray(ps.accepted_currencies)
    ? ps.accepted_currencies.join(", ")
    : String(ps.accepted_currencies || "");
  return {
    name: detail.name || "",
    industry: detail.industry || detail.category || "",
    aiMode: (detail.ai_mode_label as AiModeLabel) || "Supervised AI",
    supervisorUserIds: detail.supervisor_user_ids || [],
    config: {
      code: detail.code || "",
      clientType: (detail.client_type_label as ClientTypeLabel) || "Third Party",
      useCase: "Collections",
      dataSource: operationalSourceFromDetail(detail),
      connection:
        (detail.data_source_type || "").toLowerCase() === "crm"
          ? connectionFromDetail(detail.connection_status_label, detail.connection_status)
          : "Not Connected",
      environment: detail.environment || "Sandbox",
      syncFrequency: detail.sync_frequency || "Every 15 minutes",
      crmClientNumber: detail.crm_client_number || "",
      contactName: detail.contact_name || "",
      contactTitle: detail.contact_title || "",
      contactEmail: detail.contact_email || "",
      contactPhone: detail.contact_phone || "",
      addressLine1: detail.address_line1 || "",
      addressLine2: detail.address_line2 || "",
      city: detail.city || "",
      provinceState: detail.province_state || "",
      country: detail.country || "",
      postalCode: detail.postal_code || "",
      correspondenceLanguage: detail.correspondence_language || "",
      currencyCode: detail.currency_code || "",
      mappings: (detail.mappings || []).map((m) => ({
        sourceField: m.source_field,
        payflowField: m.payflow_field || "— Not mapped —",
        sampleValue: m.sample_value || "",
        status: (m.status_label as MappingStatusLabel) || "Unmapped",
        isRequired: m.is_required,
      })),
      brandName: detail.brand_name || "",
      logoUrl: detail.logo_url || null,
      senderName: detail.sender_name || "",
      emailFrom: detail.email_from || "collections@payflow.io",
      smsSenderId: detail.sms_sender_id || "PAYFLOW",
      channels: detail.channels || { email: true, sms: true, whatsapp: false },
      governanceRules: detail.governance_rules || [],
      paymentSettings: {
        allow_partial: ps.allow_partial !== false,
        allow_plans:
          ps.allow_payment_plan !== false && ps.allow_plans !== false,
        min_partial_amount: Number(ps.min_partial_amount ?? 25),
        min_plan_amount: Number(ps.min_plan_amount ?? 100),
        stripe_payments_enabled: ps.stripe_payments_enabled !== false,
        accepted_currencies: acceptedList,
        plan_limits: normalizePlanLimits(ps.plan_limits),
      },
      communicationRetentionDays: normalizeRetentionDays(detail.communication_retention_days),
    },
  };
}

export function draftToUpdatePayload(draft: ClientDraft) {
  const source = draft.config.dataSource;
  return {
    name: draft.name.trim(),
    code: draft.config.code.trim(),
    client_type: draft.config.clientType,
    business_domain: "Collections",
    industry: draft.industry.trim() || undefined,
    ai_mode: draft.aiMode,
    // CRM and ACE are operational connections. Omit until one is chosen so a
    // file-upload client is not rewritten on an unrelated save.
    ...(source
      ? {
          data_source_type: "crm" as const,
          source_system: source === "ACE" ? ("ace" as const) : ("crm" as const),
          connection_status: connectionToApi(draft.config.connection),
        }
      : {}),
    crm_client_number: draft.config.crmClientNumber.trim() || undefined,
    // Empty text is sent as "": the API clears the stored value on "" and ignores a
    // missing key, so leaving these out meant a cleared box was never saved.
    contact_name: draft.config.contactName.trim(),
    contact_title: draft.config.contactTitle.trim(),
    contact_email: draft.config.contactEmail.trim(),
    contact_phone: draft.config.contactPhone.trim(),
    address_line1: draft.config.addressLine1.trim(),
    address_line2: draft.config.addressLine2.trim(),
    city: draft.config.city.trim(),
    province_state: draft.config.provinceState.trim(),
    country: draft.config.country.trim(),
    postal_code: draft.config.postalCode.trim().toUpperCase(),
    correspondence_language: draft.config.correspondenceLanguage.trim(),
    currency_code: draft.config.currencyCode.trim() || undefined,
    integration_ref: draft.config.crmClientNumber.trim() || undefined,
    environment: draft.config.environment,
    sync_frequency: draft.config.syncFrequency,
    brand_name: draft.config.brandName,
    sender_name: draft.config.senderName,
    email_from: draft.config.emailFrom,
    sms_sender_id: draft.config.smsSenderId,
    channels: draft.config.channels,
    governance_rules: draft.config.governanceRules,
    payment_settings: {
      allow_partial: draft.config.paymentSettings.allow_partial,
      allow_plans: draft.config.paymentSettings.allow_plans,
      allow_payment_plan: draft.config.paymentSettings.allow_plans,
      min_partial_amount: draft.config.paymentSettings.min_partial_amount,
      min_plan_amount: draft.config.paymentSettings.min_plan_amount,
      stripe_payments_enabled: draft.config.paymentSettings.stripe_payments_enabled,
      accepted_currencies: draft.config.paymentSettings.accepted_currencies
        .split(",")
        .map((c) => c.trim().toUpperCase())
        .filter(Boolean),
      plan_limits: draft.config.paymentSettings.plan_limits.map((r) => ({
        id: r.id,
        min_balance: r.min_balance,
        max_balance: r.max_balance,
        max_term_months: r.max_term_months,
      })),
    },
    mappings: draft.config.mappings.map((m) => ({
      source_field: m.sourceField,
      payflow_field: m.payflowField,
      sample_value: m.sampleValue,
      status: m.status,
    })),
    supervisor_user_ids: draft.supervisorUserIds,
  };
}

/* ---------------- Payment options ---------------- */

export function PaymentSettingsSection({ draft, patchConfig, readOnly }: SectionProps) {
  const ps = draft.config.paymentSettings;
  const retentionDays = draft.config.communicationRetentionDays ?? 30;
  const [customRetention, setCustomRetention] = useState(
    () => !RETENTION_PRESETS.includes(retentionDays as (typeof RETENTION_PRESETS)[number]),
  );
  const retentionChoice = customRetention
    ? "Custom Days"
    : `${RETENTION_PRESETS.includes(retentionDays as (typeof RETENTION_PRESETS)[number]) ? retentionDays : 30} Days`;
  const retentionIssue = retentionDaysIssue(retentionDays);
  const planLimits = ps.plan_limits?.length
    ? ps.plan_limits
    : DEFAULT_PLAN_LIMITS.map((r) => ({ ...r }));

  const patchPs = (p: Partial<typeof ps>) =>
    patchConfig({ paymentSettings: { ...ps, ...p } });

  const patchRule = (id: string, p: Partial<PlanLimitRule>) =>
    patchPs({
      plan_limits: planLimits.map((r) => (r.id === id ? { ...r, ...p } : r)),
    });

  const addRule = () => {
    const last = planLimits[planLimits.length - 1];
    patchPs({
      plan_limits: [
        ...planLimits.map((r) =>
          r.max_balance === null
            ? { ...r, max_balance: (last?.min_balance ?? 0) + 1000 }
            : r,
        ),
        {
          id: `pl-${Date.now()}`,
          min_balance: (last?.max_balance ?? last?.min_balance ?? 0) || 0,
          max_balance: null,
          max_term_months: 12,
        },
      ],
    });
  };

  return (
    <div className="space-y-4">
      <div>
        <p className="text-[13px] font-semibold text-foreground">Customer payment options</p>
        <p className="text-[12px] text-muted-foreground">
          Controls what the public payment portal offers for this client. Future instalments are
          never auto-charged.
        </p>
      </div>
      <ToggleRow
        label="Allow partial payments"
        description="Customer can enter an amount within configured limits"
        checked={ps.allow_partial}
        onChange={
          readOnly ? undefined : (v) => patchPs({ allow_partial: v })
        }
        disabled={readOnly}
      />
      {ps.allow_partial ? (
        <div className="sm:max-w-xs">
          <Field label="Minimum partial amount">
            <TextInput
              value={String(ps.min_partial_amount)}
              onChange={(v) =>
                !readOnly &&
                patchPs({ min_partial_amount: Math.max(0, Number(v) || 0) })
              }
              disabled={readOnly}
            />
          </Field>
        </div>
      ) : null}
      <ToggleRow
        label="Allow payment plans"
        description="Show instalment schedule options on the portal"
        checked={ps.allow_plans}
        onChange={
          readOnly
            ? undefined
            : (v) =>
                patchPs({
                  allow_plans: v,
                  plan_limits:
                    v && (!ps.plan_limits || ps.plan_limits.length === 0)
                      ? DEFAULT_PLAN_LIMITS.map((r) => ({ ...r }))
                      : ps.plan_limits,
                })
        }
        disabled={readOnly}
      />
      {ps.allow_plans ? (
        <div className="space-y-3 pt-1">
          <div className="sm:max-w-xs">
            <Field label="Minimum plan total">
              <TextInput
                value={String(ps.min_plan_amount)}
                onChange={(v) =>
                  !readOnly &&
                  patchPs({ min_plan_amount: Math.max(0, Number(v) || 0) })
                }
                disabled={readOnly}
              />
            </Field>
          </div>
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[13px] font-semibold text-foreground">Payment plan limits</p>
              <p className="text-[11px] text-muted-foreground">
                How long a plan may run, based on the customer&apos;s balance. Applied
                automatically on the payment page.
              </p>
            </div>
            {!readOnly ? <Btn onClick={addRule}>+ Add limit</Btn> : null}
          </div>
          <div className="overflow-hidden rounded-lg border border-border">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-border bg-surface">
                  <th className="px-3 py-2 text-[11px] font-semibold text-muted-foreground">
                    If balance is
                  </th>
                  <th className="px-3 py-2 text-[11px] font-semibold text-muted-foreground">To</th>
                  <th className="px-3 py-2 text-[11px] font-semibold text-muted-foreground">
                    Allow plans up to
                  </th>
                  <th className="w-10 px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {planLimits.map((rule) => (
                  <tr key={rule.id}>
                    <td className="px-3 py-2">
                      <span className="tabular text-[13px] font-medium text-foreground">
                        {rule.min_balance === 0
                          ? "Up to"
                          : `Greater than ${formatPlanLimitMoney(rule.min_balance)}`}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <SelectInput
                        value={
                          rule.max_balance === null ? "No limit" : String(rule.max_balance)
                        }
                        options={PLAN_LIMIT_TO_OPTIONS}
                        disabled={readOnly}
                        onChange={(v) =>
                          !readOnly &&
                          patchRule(rule.id, {
                            max_balance: v === "No limit" ? null : Number(v),
                          })
                        }
                      />
                    </td>
                    <td className="px-3 py-2">
                      <SelectInput
                        value={`${rule.max_term_months} months`}
                        options={PLAN_LIMIT_TERM_OPTIONS}
                        disabled={readOnly}
                        onChange={(v) =>
                          !readOnly &&
                          patchRule(rule.id, {
                            max_term_months: Number(v.split(" ")[0]) || 12,
                          })
                        }
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      {!readOnly ? (
                        <button
                          type="button"
                          onClick={() =>
                            patchPs({
                              plan_limits: planLimits.filter((r) => r.id !== rule.id),
                            })
                          }
                          className="text-[12px] font-medium text-muted-foreground transition-colors hover:text-destructive"
                          aria-label="Remove limit"
                        >
                          Remove
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Example: a balance greater than {formatPlanLimitMoney(1000)} can be paid over up to 6
            months. The payment page suggests the best-practice plan within these limits.
          </p>
        </div>
      ) : null}
      <ToggleRow
        label="Enable Stripe online payments"
        description="When off, this client cannot start Checkout even if platform Stripe keys are set"
        checked={ps.stripe_payments_enabled}
        onChange={
          readOnly
            ? undefined
            : (v) => patchPs({ stripe_payments_enabled: v })
        }
        disabled={readOnly}
      />
      <Field label="Accepted currencies (optional)">
        <TextInput
          value={ps.accepted_currencies}
          onChange={(v) => !readOnly && patchPs({ accepted_currencies: v })}
          disabled={readOnly}
          placeholder="e.g. CAD, USD — leave blank to use case currency"
        />
        <p className="mt-1 text-[11px] text-muted-foreground">
          Comma-separated ISO codes. Blank = no extra restriction beyond the case currency.
        </p>
      </Field>

      <div className="border-t border-border pt-4">
        <p className="text-[13px] font-semibold text-foreground">Communication Retention Period</p>
        <p className="mb-3 text-[12px] leading-relaxed text-muted-foreground">
          Determines how long this Client&apos;s communication history and content remain available
          for search and export, subject to applicable retention requirements.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Retention period" className="w-full sm:w-44">
            <SelectInput
              value={retentionChoice}
              options={RETENTION_OPTIONS}
              disabled={readOnly}
              onChange={(v) => {
                if (readOnly) return;
                if (v === "Custom Days") {
                  setCustomRetention(true);
                  return;
                }
                setCustomRetention(false);
                patchConfig({ communicationRetentionDays: Number(v.split(" ")[0]) });
              }}
            />
          </Field>
          {customRetention ? (
            <Field label="Custom days" className="w-full sm:w-36">
              <TextInput
                value={retentionDays >= 1 ? String(retentionDays) : ""}
                disabled={readOnly}
                placeholder="30"
                onChange={(v) => {
                  if (readOnly) return;
                  const digits = v.replace(/[^0-9]/g, "").slice(0, 4);
                  patchConfig({
                    communicationRetentionDays: digits === "" ? 0 : Number(digits),
                  });
                }}
              />
            </Field>
          ) : null}
        </div>
        {retentionIssue ? (
          <p className="mt-2 text-[12px] text-destructive">{retentionIssue}</p>
        ) : (
          <p className="mt-2 text-[12px] text-muted-foreground">
            Currently retained:{" "}
            <span className="font-medium text-foreground">{retentionDays} days</span> of
            communication history.
          </p>
        )}
        <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
          Shortening the period hides older communications from search and export. They remain
          stored, and saving a shorter period asks you to confirm.
        </p>
      </div>
    </div>
  );
}

/* ---------------- Profile ---------------- */

export function ProfileSection({ draft, patch, patchConfig, readOnly }: SectionProps) {
  const [countries, setCountries] = useState<string[]>([]);
  const [provinces, setProvinces] = useState<string[]>([]);
  const [cities, setCities] = useState<string[]>([]);
  const [languages, setLanguages] = useState<string[]>([]);
  const [currencies, setCurrencies] = useState<string[]>([]);
  const [geoError, setGeoError] = useState("");
  const [loadingCountries, setLoadingCountries] = useState(true);
  const [loadingProvinces, setLoadingProvinces] = useState(false);
  const [loadingCities, setLoadingCities] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoadingCountries(true);
    setGeoError("");
    fetchCountryNames()
      .then((names) => {
        if (cancelled) return;
        setCountries(names);
        if (draft.config.country) {
          const meta = getCountryMeta(draft.config.country);
          setLanguages(meta.languages);
          setCurrencies(meta.currencies);
        }
      })
      .catch(() => {
        if (!cancelled) setGeoError("Could not load country list. Check your network and try again.");
      })
      .finally(() => {
        if (!cancelled) setLoadingCountries(false);
      });
    return () => {
      cancelled = true;
    };
    // Intentionally once on mount; country meta refreshes in the country effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const country = draft.config.country;
    if (!country) {
      setProvinces([]);
      setCities([]);
      setLanguages([]);
      setCurrencies([]);
      return;
    }
    const meta = getCountryMeta(country);
    setLanguages(meta.languages);
    setCurrencies(meta.currencies);

    let cancelled = false;
    setLoadingProvinces(true);
    setGeoError("");
    fetchStates(country)
      .then((states) => {
        if (!cancelled) {
          setProvinces(states);
          if (!states.length) {
            setGeoError(
              "Province list unavailable for this country — you can still type a province / state.",
            );
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setProvinces([]);
          setGeoError(
            "Could not load provinces / states — type the value manually, or retry after Save.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingProvinces(false);
      });
    return () => {
      cancelled = true;
    };
  }, [draft.config.country]);

  useEffect(() => {
    const country = draft.config.country;
    const province = draft.config.provinceState;
    if (!country || !province) {
      setCities([]);
      return;
    }
    let cancelled = false;
    setLoadingCities(true);
    // Soft: don't block edit when CRM stored a city name in province, etc.
    fetchCities(country, province)
      .then((list) => {
        if (!cancelled) {
          setCities(list);
          if (!list.length) {
            setGeoError(
              "City list unavailable for this province — pick a real province (e.g. Ontario) or type the city.",
            );
          } else {
            setGeoError("");
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCities([]);
          setGeoError(
            "Could not load cities — type the city manually, or choose a valid province / state first.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingCities(false);
      });
    return () => {
      cancelled = true;
    };
  }, [draft.config.country, draft.config.provinceState]);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Client Name *">
          <TextInput
            value={draft.name}
            onChange={(v) => patch({ name: v })}
            placeholder="PayPal"
            disabled={readOnly}
          />
        </Field>
        <Field label="Client Code / Reference *">
          <TextInput
            value={draft.config.code}
            onChange={(v) => patchConfig({ code: v })}
            placeholder="PP-CLT-004"
            disabled={readOnly}
          />
        </Field>
        <Field label="CRM Client Number" hint="Used to link PayFlow ↔ CRM later (two-way).">
          <TextInput
            value={draft.config.crmClientNumber}
            onChange={(v) => patchConfig({ crmClientNumber: v })}
            placeholder="2022-0001-001"
            disabled={readOnly}
          />
        </Field>
        <Field label="Client Type *">
          <SelectInput
            value={draft.config.clientType}
            options={["First Party", "Third Party"]}
            onChange={(v) => patchConfig({ clientType: v as ClientTypeLabel })}
            disabled={readOnly}
          />
        </Field>
        <Field label="Industry">
          <TextInput
            value={draft.industry}
            onChange={(v) => patch({ industry: v })}
            placeholder="Payments"
            disabled={readOnly}
          />
        </Field>
        <Field label="Business Use Case" hint="Additional use cases arrive in a later phase.">
          <SelectInput
            value={draft.config.useCase || "Collections"}
            options={["Collections"]}
            onChange={(v) => patchConfig({ useCase: v })}
            disabled={readOnly}
          />
        </Field>
      </div>

      <div>
        <p className="mb-3 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
          Primary contact
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Contact Name *">
            <TextInput
              value={draft.config.contactName}
              onChange={(v) => patchConfig({ contactName: v })}
              disabled={readOnly}
            />
          </Field>
          <Field label="Contact Title">
            <TextInput
              value={draft.config.contactTitle}
              onChange={(v) => patchConfig({ contactTitle: v })}
              disabled={readOnly}
            />
          </Field>
          <Field label="Email *">
            <TextInput
              value={draft.config.contactEmail}
              onChange={(v) => patchConfig({ contactEmail: v })}
              disabled={readOnly}
            />
          </Field>
          <Field label="Phone *">
  <TextInput
    value={`+1${draft.config.contactPhone || ""}`}
    placeholder="+1 123-456-7799"
    onChange={(v) => {
      const digits = v.replace(/\D/g, "").replace(/^1/, "").slice(0, 10);
      patchConfig({ contactPhone: digits });
    }}
    
    disabled={readOnly}
  />

    {draft.config.contactPhone?.length !== 10 && (
    <div className="text-[11px] text-red-500">
      Phone number must contain exactly 10 digits after +1.
    </div>
  )}
</Field>
        </div>
      </div>

      <div>
        <p className="mb-3 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
          Address
        </p>
        <p className="mb-3 text-[11px] leading-relaxed text-muted-foreground">
          Country drives province, city, language, and currency. You can always type a custom
          province or city if the list is incomplete or CRM data is messy — Save keeps your edits.
        </p>
        {geoError ? (
          <p className="mb-3 text-[12px] text-warning">{geoError}</p>
        ) : null}
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field label="Address line 1">
            <TextInput
              value={draft.config.addressLine1}
              onChange={(v) => patchConfig({ addressLine1: v })}
              disabled={readOnly}
            />
          </Field>
          <Field label="Address line 2">
            <TextInput
              value={draft.config.addressLine2}
              onChange={(v) => patchConfig({ addressLine2: v })}
              disabled={readOnly}
            />
          </Field>
          <Field label="Country *">
            <SearchableSelect
              value={draft.config.country}
              options={countries}
              placeholder={loadingCountries ? "Loading countries…" : "Search countries…"}
              emptyLabel={loadingCountries ? "Loading…" : "No countries found"}
              disabled={readOnly || loadingCountries}
              allowCustom
              onChange={(country) => {
                const meta = getCountryMeta(country);
                patchConfig({
                  country,
                  provinceState: "",
                  city: "",
                  correspondenceLanguage: meta.languages[0] || "",
                  currencyCode: meta.currencies[0] || "",
                });
              }}
            />
          </Field>
          <Field label="Province / State">
            <SearchableSelect
              value={draft.config.provinceState}
              options={provinces}
              placeholder={
                !draft.config.country
                  ? "Select country first"
                  : loadingProvinces
                    ? "Loading provinces…"
                    : "Search or type province / state…"
              }
              emptyLabel={loadingProvinces ? "Loading…" : "Type a province / state"}
              disabled={readOnly || !draft.config.country}
              allowCustom
              onChange={(provinceState) => {
                patchConfig({
                  provinceState,
                  city: "",
                });
              }}
            />
          </Field>
          <Field label="City">
            <SearchableSelect
              value={draft.config.city}
              options={cities}
              placeholder={
                !draft.config.country
                  ? "Select country first"
                  : !draft.config.provinceState
                    ? "Select province / state first"
                    : loadingCities
                      ? "Loading cities…"
                      : "Search or type city…"
              }
              emptyLabel={loadingCities ? "Loading…" : "Type a city"}
              disabled={readOnly || !draft.config.country || !draft.config.provinceState}
              allowCustom
              onChange={(city) => patchConfig({ city })}
            />
          </Field>
          <Field
            label="Postal code"
            hint={
              draft.config.postalCode.trim() &&
              !isValidClientPostalCode(draft.config.postalCode, draft.config.country)
                ? undefined
                : `Format: ${postalCodeHint(draft.config.country).format}`
            }
          >
            <TextInput
              value={draft.config.postalCode}
              onChange={(v) => patchConfig({ postalCode: v.toUpperCase() })}
              placeholder={postalCodeHint(draft.config.country).format}
              disabled={readOnly}
              className={
                draft.config.postalCode.trim() &&
                !isValidClientPostalCode(draft.config.postalCode, draft.config.country)
                  ? "border-destructive focus:border-destructive focus:ring-destructive/15"
                  : undefined
              }
            />
            {draft.config.postalCode.trim() &&
            !isValidClientPostalCode(draft.config.postalCode, draft.config.country) ? (
              <span className="mt-1 block text-[11px] text-destructive">
                {postalCodeHint(draft.config.country).error}
              </span>
            ) : null}
          </Field>
          <Field label="Language *">
            <SearchableSelect
              value={draft.config.correspondenceLanguage}
              options={languages}
              placeholder={draft.config.country ? "Search language…" : "Select country first"}
              emptyLabel="Type a language"
              disabled={readOnly || !draft.config.country}
              allowCustom
              onChange={(correspondenceLanguage) => patchConfig({ correspondenceLanguage })}
            />
          </Field>
          <Field label="Currency *">
            <SearchableSelect
              value={draft.config.currencyCode}
              options={currencies}
              placeholder={draft.config.country ? "Search currency…" : "Select country first"}
              emptyLabel="Type a currency code"
              disabled={readOnly || !draft.config.country}
              allowCustom
              onChange={(currencyCode) => patchConfig({ currencyCode })}
            />
          </Field>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Data source (CRM or ACE) ---------------- */

export function DataSourceSection({ draft, patchConfig, readOnly }: SectionProps) {
  const { dataSource, connection } = draft.config;
  const connectTimer = useRef<number | null>(null);

  const clearConnectTimer = () => {
    if (connectTimer.current != null) {
      window.clearTimeout(connectTimer.current);
      connectTimer.current = null;
    }
  };

  useEffect(() => clearConnectTimer, []);

  const select = (source: DataSourceLabel) => {
    if (readOnly || source === "ACE") return;
    clearConnectTimer();
    patchConfig({
      dataSource: source,
      connection: source === dataSource ? connection : "Not Connected",
    });
  };

  const test = () => {
    if (readOnly || !dataSource || connection === "Connecting") return;
    clearConnectTimer();
    patchConfig({ connection: "Connecting" });
    connectTimer.current = window.setTimeout(() => {
      connectTimer.current = null;
      patchConfig({ connection: "Connected" });
    }, 900);
  };

  return (
    <div className="space-y-4">
      <p className="text-[13px] text-muted-foreground">
        Where will PayFlow receive customer and account data for this client? One primary
        operational source only.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <ChoiceCard
          title="CRM"
          description="PayFlow receives customer and account records from the client's CRM system."
          selected={dataSource === "CRM"}
          disabled={readOnly}
          onSelect={() => select("CRM")}
        />
        <ChoiceCard
          title="ACE"
          description="PayFlow receives customer and account records from the ACE collection platform."
          selected={dataSource === "ACE"}
          disabled
        />
      </div>

      {dataSource && (
        <div className="rounded-lg border border-border bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[13px] font-semibold text-foreground">{dataSource} connection</p>
              <p className="text-[11px] text-muted-foreground">
                Connection details are confirmed with the client during technical setup.
              </p>
            </div>
            <StatusPill tone={connectionTone(connection)}>{connection}</StatusPill>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Environment">
              <SelectInput
                value={draft.config.environment}
                options={optionsWithCurrent(DATA_SOURCE_ENVIRONMENTS, draft.config.environment)}
                onChange={(environment) => patchConfig({ environment })}
                disabled={readOnly}
              />
            </Field>
            <Field label="Sync Frequency">
              <SelectInput
                value={draft.config.syncFrequency}
                options={optionsWithCurrent(DATA_SOURCE_SYNC_FREQUENCIES, draft.config.syncFrequency)}
                onChange={(syncFrequency) => patchConfig({ syncFrequency })}
                disabled={readOnly}
              />
            </Field>
          </div>
          <div className="mt-3 flex gap-2">
            <Btn onClick={test} disabled={readOnly || connection === "Connecting"}>
              Test Connection
            </Btn>
            <Btn
              variant="ghost"
              onClick={() => {
                clearConnectTimer();
                patchConfig({ connection: "Connection Failed" });
              }}
              disabled={readOnly}
            >
              Simulate failure
            </Btn>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- Mapping ---------------- */

const mappingStatuses: MappingStatusLabel[] = [
  "Mapped",
  "Validated",
  "Needs Attention",
  "Unmapped",
];

export function MappingSection({
  draft,
  patchConfig,
  payflowFields = ["— Not mapped —"],
  readOnly,
}: SectionProps) {
  const isMobile = useIsMobile();
  const summary = mappingSummary(draft.config);

  const setField = (index: number, payflowField: string) => {
    const mappings = draft.config.mappings.map((m, i) =>
      i === index
        ? {
            ...m,
            payflowField,
            status: (payflowField === "— Not mapped —" ? "Unmapped" : "Mapped") as MappingStatusLabel,
          }
        : m,
    );
    patchConfig({ mappings });
  };

  const setStatus = (index: number, status: MappingStatusLabel) => {
    patchConfig({
      mappings: draft.config.mappings.map((m, i) => (i === index ? { ...m, status } : m)),
    });
  };

  if (!draft.config.dataSource && draft.config.mappings.length === 0) {
    return (
      <p className="text-[13px] text-muted-foreground">
        Select a data source first to map incoming fields.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <StatusPill tone="info">{summary.mapped} Mapped</StatusPill>
        <StatusPill tone="warning">{summary.attention} Need Attention</StatusPill>
        <StatusPill tone={summary.unmapped ? "danger" : "neutral"}>
          {summary.unmapped} Unmapped
        </StatusPill>
      </div>
      {isMobile ? (
        <div className="flex flex-col gap-2">
          {draft.config.mappings.map((m, i) => (
            <div
              key={m.sourceField}
              className="space-y-2 rounded-lg border border-border bg-card px-3.5 py-3"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 text-[13px] font-semibold text-foreground">
                  {m.sourceField}
                  {m.isRequired ? " *" : ""}
                </p>
                <StatusPill
                  tone={
                    m.status === "Mapped" || m.status === "Validated"
                      ? "success"
                      : m.status === "Needs Attention"
                        ? "warning"
                        : "neutral"
                  }
                >
                  {m.status}
                </StatusPill>
              </div>
              {m.sampleValue ? (
                <p className="text-[12px] text-muted-foreground">Sample · {m.sampleValue}</p>
              ) : null}
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-muted-foreground">PayFlow field</span>
                <SelectInput
                  value={m.payflowField}
                  options={payflowFields}
                  onChange={(v) => setField(i, v)}
                  disabled={readOnly}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-muted-foreground">Status</span>
                <select
                  value={m.status}
                  onChange={(e) => setStatus(i, e.target.value as MappingStatusLabel)}
                  disabled={readOnly}
                  className="w-full rounded-md border border-border bg-card px-2 py-1.5 text-[12px] outline-none"
                >
                  {mappingStatuses.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ))}
        </div>
      ) : (
        <DataTable head={["CRM Source", "PayFlow Field", "Sample", "Status"]}>
          {draft.config.mappings.map((m, i) => (
            <tr key={m.sourceField} className="border-b border-border last:border-0">
              <Td className="tabular text-muted-foreground">
                {m.sourceField}
                {m.isRequired ? " *" : ""}
              </Td>
              <Td>
                <SelectInput
                  value={m.payflowField}
                  options={payflowFields}
                  onChange={(v) => setField(i, v)}
                  disabled={readOnly}
                />
              </Td>
              <Td className="tabular text-muted-foreground">{m.sampleValue || "—"}</Td>
              <Td>
                <select
                  value={m.status}
                  onChange={(e) => setStatus(i, e.target.value as MappingStatusLabel)}
                  disabled={readOnly}
                  className="rounded-md border border-border bg-card px-2 py-1 text-[12px] outline-none"
                >
                  {mappingStatuses.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </Td>
            </tr>
          ))}
        </DataTable>
      )}
      <p className="text-[11px] text-muted-foreground">
        Catalog v0.3 — CRM placement columns → PayFlow fields. Required (*). Contact needs at least
        one channel (email and/or phone). History fields are PayFlow-built. Ambiguous / missing
        required fields show as Needs Attention.
      </p>
    </div>
  );
}

/* ---------------- Branding ---------------- */

/** Shared FE checks aligned with BE activation / onboarding branding rules. */
export function brandingConfigIssues(draft: ClientDraft, gate?: SenderGate | null): string[] {
  const c = draft.config;
  const issues: string[] = [];
  if (!c.channels.email && !c.channels.sms) {
    issues.push("At least one communication channel must be enabled");
  }
  // Lovable: brandName + senderName required for all client types (no name fallback).
  if (!c.brandName.trim()) {
    issues.push("Display / brand name is required (set in Branding & Channels)");
  }
  if (!c.senderName.trim()) {
    issues.push("Sender name is required (set in Branding & Channels)");
  }
  if (c.clientType === "First Party") {
    if (c.channels.email) {
      if (gate) {
        if (!gate.configured || !gate.verifiedPrimary) {
          issues.push(
            "Connect SendGrid and verify a primary From email (DNS) when Email is enabled",
          );
        }
      } else if (!c.emailFrom.trim()) {
        issues.push("Email from address is required when Email is enabled");
      }
    }
    if (c.channels.sms && !c.smsSenderId.trim()) {
      issues.push("SMS sender ID is required when SMS is enabled");
    }
  }
  return issues;
}

export function BrandingSection({
  draft,
  patchConfig,
  readOnly,
  clientId,
  onClientUpdated,
  onSenderGateChange,
  onRefreshClient,
}: SectionProps) {
  const c = draft.config;
  const thirdParty = c.clientType === "Third Party";
  const clientBrand = c.brandName || draft.name || "Client";
  // Customer-facing brand: First Party = client; Third Party = PayFlow operator.
  const brand = thirdParty ? "PayFlow Collections" : clientBrand;
  const previewInitials = brand.slice(0, 2).toUpperCase();
  const clientLogoSrc = resolveAvatarUrl(c.logoUrl);
  // Third Party previews never show the client logo — PayFlow operator identity only.
  const previewLogoSrc = thirdParty ? null : clientLogoSrc;
  const fileRef = useRef<HTMLInputElement>(null);
  const cropObjectUrlRef = useRef<string | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoError, setLogoError] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [cropOpen, setCropOpen] = useState(false);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [cropFileName, setCropFileName] = useState("logo.png");
  const previewSender = thirdParty
    ? c.senderName.trim() || "PayFlow Collections"
    : c.senderName.trim() || brand;
  const previewFrom = c.emailFrom.trim()
    ? c.emailFrom
    : thirdParty
      ? "PayFlow operator"
      : "No sender email yet";

  function clearCropObjectUrl() {
    if (cropObjectUrlRef.current) {
      URL.revokeObjectURL(cropObjectUrlRef.current);
      cropObjectUrlRef.current = null;
    }
  }

  function closeCrop() {
    if (logoBusy) return;
    setCropOpen(false);
    setCropSrc(null);
    clearCropObjectUrl();
    if (fileRef.current) fileRef.current.value = "";
  }

  function openCrop(src: string, fileName: string, revokeOnClose = false) {
    if (revokeOnClose) {
      clearCropObjectUrl();
      cropObjectUrlRef.current = src;
    }
    setCropFileName(fileName);
    setCropSrc(src);
    setCropOpen(true);
    setLogoError("");
  }

  useEffect(() => {
    return () => clearCropObjectUrl();
  }, []);

  useEffect(() => {
    if (!previewOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPreviewOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previewOpen]);

  function onLogoSelected(file: File | null) {
    if (!file || readOnly || thirdParty) return;
    if (clientId == null) {
      setLogoError("Save earlier steps first so this client exists, then upload a logo.");
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    openCrop(objectUrl, file.name || "logo.png", true);
  }

  async function onAdjustLogo() {
    if (!clientLogoSrc || readOnly || thirdParty || clientId == null || logoBusy || cropOpen) return;
    setLogoError("");
    try {
      const res = await fetch(clientLogoSrc, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load logo for adjusting");
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      openCrop(objectUrl, "logo.png", true);
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : "Failed to load logo for adjusting");
    }
  }

  async function onCropApply(file: File) {
    if (clientId == null || readOnly || thirdParty) return;
    setLogoBusy(true);
    setLogoError("");
    try {
      const updated = await uploadPayflowClientLogo(clientId, file);
      patchConfig({ logoUrl: updated.logo_url || null });
      onClientUpdated?.(updated);
      setCropOpen(false);
      setCropSrc(null);
      clearCropObjectUrl();
      if (fileRef.current) fileRef.current.value = "";
    } catch (err) {
      setLogoError(err instanceof ApiError ? err.detail : "Failed to upload logo");
    } finally {
      setLogoBusy(false);
    }
  }

  async function onRemoveLogo() {
    if (clientId == null || readOnly || thirdParty || !c.logoUrl) return;
    setLogoBusy(true);
    setLogoError("");
    try {
      const updated = await removePayflowClientLogo(clientId);
      patchConfig({ logoUrl: null });
      onClientUpdated?.(updated);
      setPreviewOpen(false);
    } catch (err) {
      setLogoError(err instanceof ApiError ? err.detail : "Failed to remove logo");
    } finally {
      setLogoBusy(false);
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <LogoCropModal
        open={cropOpen}
        imageSrc={cropSrc}
        fileName={cropFileName}
        busy={logoBusy}
        onClose={closeCrop}
        onApply={onCropApply}
      />
      {previewOpen && clientLogoSrc && !thirdParty ? (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/80 p-5 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Client logo"
          onClick={() => setPreviewOpen(false)}
        >
          <button
            type="button"
            className="absolute right-5 top-5 grid size-9 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"
            aria-label="Close"
            onClick={() => setPreviewOpen(false)}
          >
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
            </svg>
          </button>
          <img
            src={clientLogoSrc}
            alt={`${clientBrand} logo`}
            className="max-h-[min(80vh,640px)] max-w-[min(90vw,520px)] rounded-2xl object-contain shadow-2xl ring-1 ring-white/10"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      ) : null}

      <div className="space-y-4">
        <p className="rounded-lg border border-border bg-surface px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
          {thirdParty
            ? `This is a Third Party client, so customer-facing communications and the payment page use PayFlow collection-operator branding on behalf of ${clientBrand}.`
            : `This is a First Party client, so customer-facing communications and the payment page use ${clientBrand} branding.`}
        </p>
        {readOnly ? (
          <p className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-[11px] text-foreground">
            Branding &amp; channels can only be edited while the client is in Draft status.
          </p>
        ) : null}

        {thirdParty ? (
          <div className="flex items-start gap-3 rounded-lg border border-border bg-card px-3 py-2.5">
            <div className="grid size-14 shrink-0 place-items-center rounded-md border border-border bg-surface text-[13px] font-semibold text-foreground">
              PF
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium text-foreground">PayFlow operator branding</p>
              <p className="text-[11px] text-muted-foreground">
                Customer-facing email/SMS use PayFlow Collections identity. Configure the client
                display/reference name below so the obligation can be identified where required.
              </p>
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-3">
            <button
              type="button"
              disabled={logoBusy || (readOnly && !clientLogoSrc)}
              title={clientLogoSrc ? "View logo" : readOnly ? undefined : "Upload logo"}
              onClick={() => {
                if (clientLogoSrc) setPreviewOpen(true);
                else if (!readOnly) fileRef.current?.click();
              }}
              className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-md border border-border bg-surface text-[13px] font-semibold text-foreground transition hover:ring-2 hover:ring-primary/40 disabled:cursor-default disabled:hover:ring-0"
            >
              {clientLogoSrc ? (
                <img src={clientLogoSrc} alt="" className="size-full object-contain p-0.5" />
              ) : (
                previewInitials
              )}
            </button>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium text-foreground">Client Logo</p>
              <p className="text-[11px] text-muted-foreground">
                JPG, PNG, WEBP or GIF · up to 2 MB. Adjust framing after selecting — landscape
                logos stay full width. Used on customer-facing communications.
              </p>
              {!readOnly ? (
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => onLogoSelected(e.target.files?.[0] || null)}
                  />
                  <button
                    type="button"
                    className="text-[12px] font-semibold text-primary hover:text-primary-hover disabled:opacity-50"
                    disabled={logoBusy || clientId == null}
                    onClick={() => fileRef.current?.click()}
                  >
                    {logoBusy ? "Uploading…" : c.logoUrl ? "Change logo" : "Upload logo"}
                  </button>
                  {c.logoUrl ? (
                    <>
                      <button
                        type="button"
                        className="text-[12px] font-medium text-muted-foreground hover:text-foreground disabled:opacity-50"
                        disabled={logoBusy || !clientLogoSrc || clientId == null}
                        onClick={() => void onAdjustLogo()}
                      >
                        Adjust
                      </button>
                      <button
                        type="button"
                        className="text-[12px] font-medium text-muted-foreground hover:text-foreground disabled:opacity-50"
                        disabled={logoBusy}
                        onClick={() => setPreviewOpen(true)}
                      >
                        View
                      </button>
                      <button
                        type="button"
                        className="text-[12px] font-medium text-muted-foreground hover:text-red-600 dark:hover:text-red-400 disabled:opacity-50"
                        disabled={logoBusy}
                        onClick={() => void onRemoveLogo()}
                      >
                        Remove
                      </button>
                    </>
                  ) : null}
                  {clientId == null ? (
                    <span className="text-[11px] text-muted-foreground">
                      Save earlier steps first to enable upload.
                    </span>
                  ) : null}
                </div>
              ) : c.logoUrl ? (
                <button
                  type="button"
                  className="mt-2 text-[12px] font-semibold text-primary"
                  onClick={() => setPreviewOpen(true)}
                >
                  View logo
                </button>
              ) : null}
              {logoError ? (
                <p className="mt-1.5 text-[11px] text-red-600 dark:text-red-400">{logoError}</p>
              ) : null}
            </div>
          </div>
        )}

        <Field label={thirdParty ? "Client display / reference name" : "Display / Brand Name"}>
          <TextInput
            value={c.brandName}
            onChange={(v) => patchConfig({ brandName: v })}
            disabled={readOnly}
            placeholder={thirdParty ? draft.name || "Shown when identifying the obligation" : undefined}
          />
        </Field>
        <Field label="Sender Name">
          <TextInput
            value={c.senderName}
            onChange={(v) => patchConfig({ senderName: v })}
            disabled={readOnly}
            placeholder={thirdParty ? "PayFlow Collections" : undefined}
          />
        </Field>

        <div className="divide-y divide-border rounded-lg border border-border bg-card px-3">
          <ToggleRow
            label="Email"
            description="Reminders, statements and payment links"
            checked={c.channels.email}
            onChange={(v) => patchConfig({ channels: { ...c.channels, email: v } })}
            disabled={readOnly}
          />
          <ToggleRow
            label="SMS"
            description="Short reminders and payment links"
            checked={c.channels.sms}
            onChange={(v) => patchConfig({ channels: { ...c.channels, sms: v } })}
            disabled={readOnly}
          />
          <ToggleRow label="WhatsApp" badge="Coming Later" checked={false} disabled />
        </div>

        {c.channels.sms && (
          <Field label="SMS Sender ID">
            <TextInput
              value={c.smsSenderId}
              onChange={(v) => patchConfig({ smsSenderId: v })}
              disabled={readOnly}
            />
          </Field>
        )}
      </div>

      <div className="space-y-3">
        <p className="text-eyebrow">Customer-facing preview</p>
        <p className="text-[11px] text-muted-foreground">
          {thirdParty
            ? "Preview uses PayFlow collection-operator branding."
            : "Preview uses this client’s configured branding."}
        </p>
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="flex items-center gap-2 border-b border-border pb-2.5">
            <div className="grid size-7 place-items-center overflow-hidden rounded bg-surface text-[11px] font-semibold">
              {previewLogoSrc ? (
                <img src={previewLogoSrc} alt="" className="size-full object-contain p-px" />
              ) : (
                previewInitials
              )}
            </div>
            <div className="text-[12px]">
              <p className="font-medium text-foreground">{previewSender}</p>
              <p className="text-muted-foreground">{previewFrom}</p>
            </div>
          </div>
          <p className="mt-3 text-[13px] font-medium text-foreground">
            Your {brand} balance is past due
          </p>
          <p className="mt-1.5 text-[12px] leading-relaxed text-muted-foreground">
            Hello John, your outstanding balance of $4,250 is now overdue
            {thirdParty ? ` (on behalf of ${clientBrand})` : ""}. You can settle it securely, or
            set up a payment plan that works for you.
          </p>
          <span
            className="mt-3 inline-block rounded-md bg-primary px-3 py-1.5 text-[12px] font-medium text-primary-foreground"
            title="Preview only — live links open the customer payment portal at /pay/{token}"
          >
            Pay now
          </span>
          <p className="mt-1.5 text-[11px] text-muted-foreground">
            Preview control · live communications open the branded payment portal
          </p>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-eyebrow mb-2">SMS · {c.smsSenderId || "SENDER"}</p>
          <p className="rounded-lg bg-surface px-3 py-2 text-[12px] text-foreground">
            {brand}: your balance of $4,250 is overdue
            {thirdParty ? ` (${clientBrand})` : ""}. Pay or arrange a plan here: /pay/••••••••
          </p>
        </div>
      </div>

      {c.channels.email ? (
        <div className="lg:col-span-2">
          <p className="text-eyebrow mb-2">Email Configuration</p>
          <EmailSenderConfig
            clientId={clientId}
            emailEnabled={c.channels.email}
            requireVerifiedPrimary={!thirdParty}
            onGateChange={onSenderGateChange}
            onRefreshClient={onRefreshClient}
            onPrimaryChange={(email, displayName) =>
              patchConfig({
                emailFrom: email,
                ...(displayName ? { senderName: c.senderName.trim() ? c.senderName : displayName } : {}),
              })
            }
          />
        </div>
      ) : null}
      {clientId ? <InboundReplySettingsCard clientId={clientId} /> : null}
      {clientId && !thirdParty ? <ReplyDomainCard clientId={clientId} /> : null}
    </div>
  );
}

/* ---------------- AI & governance ---------------- */

export function AiGovernanceSection({
  draft,
  patch,
  patchConfig,
  governanceRules = [],
  readOnly,
  aiReadOnly,
  governanceReadOnly,
}: SectionProps) {
  const rules = draft.config.governanceRules;
  // Active system rules from Rules + any already-selected names (so edits stay visible).
  const library = Array.from(new Set([...governanceRules, ...rules]));
  const aiLocked = aiReadOnly ?? readOnly;
  const govLocked = governanceReadOnly ?? readOnly;

  const toggleRule = (rule: string) =>
    patchConfig({
      governanceRules: rules.includes(rule) ? rules.filter((r) => r !== rule) : [...rules, rule],
    });

  return (
    <div className="space-y-4">
      <div>
        <p className="text-[13px] font-semibold text-foreground">AI Operating Mode</p>
        <p className="text-[12px] text-muted-foreground">
          How should PayFlow operate collection activity for this client?
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <ChoiceCard
          title="Autopilot"
          description="PayFlow performs routine collection decisions and actions autonomously within configured operating boundaries. Routine human approval is not required; security and compliance controls still apply."
          selected={draft.aiMode === "Autopilot"}
          onSelect={aiLocked ? undefined : () => patch({ aiMode: "Autopilot" })}
          disabled={aiLocked}
        />
        <ChoiceCard
          title="Supervised AI"
          description="PayFlow performs the operational work, while configured governance rules determine when supervisor review is required."
          selected={draft.aiMode === "Supervised AI"}
          onSelect={aiLocked ? undefined : () => patch({ aiMode: "Supervised AI" })}
          disabled={aiLocked}
        />
      </div>

      {draft.aiMode === "Supervised AI" && (
        <div className="rounded-lg border border-border bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px] font-semibold text-foreground">Governance Rules</p>
            {!govLocked ? (
              <Link to="/payflow/rules/new" target="_blank" rel="noreferrer">
                <Btn variant="ghost" className="text-primary hover:text-primary-hover">
                  + Create Rule
                </Btn>
              </Link>
            ) : null}
          </div>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Select active system rules for this client. Use Create Rule to open the Rule Builder in a
            new tab, then refresh this step.
          </p>
          <div className="mt-3 space-y-1">
            {library.length === 0 ? (
              <p className="px-2 py-1.5 text-[13px] text-muted-foreground">
                No active system rules yet. Create a System Rule to assign governance here.
              </p>
            ) : (
              library.map((rule) => (
                <label
                  key={rule}
                  className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-card"
                >
                  <input
                    type="checkbox"
                    checked={rules.includes(rule)}
                    onChange={() => !govLocked && toggleRule(rule)}
                    disabled={govLocked}
                    className="size-3.5 rounded border-border-strong accent-[var(--color-primary)] dark:border-slate-500"
                  />
                  <span className="text-[13px] text-foreground">{rule}</span>
                </label>
              ))
            )}
          </div>
          {rules.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border pt-3">
              {rules.map((r) => (
                <StatusPill key={r} tone="info">
                  {r}
                </StatusPill>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- Assigned users (role permissions managed under Users) ---------------- */

export function SupervisorSection({
  draft,
  patch,
  supervisorUsers = [],
  assignedUsers = [],
  readOnly,
}: SectionProps) {
  const toggle = (userId: string) =>
    patch({
      supervisorUserIds: draft.supervisorUserIds.includes(userId)
        ? draft.supervisorUserIds.filter((id) => id !== userId)
        : [...draft.supervisorUserIds, userId],
    });

  return (
    <div>
      <p className="text-[13px] font-semibold text-foreground">Assigned Users</p>
      <p className="mb-2 text-[11px] text-muted-foreground">
        Assignment decides where a user works. Supervisors and Collection Agents are assigned here.
        What they may do comes from their role in Users &amp; Permissions. A client still needs at
        least one supervisor.
      </p>
      <div className="divide-y divide-border rounded-lg border border-border bg-card">
        {supervisorUsers.length === 0 && (
          <p className="px-3 py-3 text-[13px] text-muted-foreground">
            No client-scoped users available. Create a supervisor or Collection Agent under Users
            &amp; Permissions first.
          </p>
        )}
        {supervisorUsers.map((user) => {
          const selected = draft.supervisorUserIds.includes(String(user.id));
          const assignment = assignedUsers.find((item) => item.user_id === String(user.id));
          const portfolioNote = !selected
            ? ""
            : assignment?.portfolio_restricted
              ? assignment.portfolio_ids?.length
                ? ` · ${assignment.portfolio_ids.length} portfolio${assignment.portfolio_ids.length === 1 ? "" : "s"}`
                : " · no portfolios"
              : assignment
                ? " · all portfolios"
                : "";
          return (
            <label
              key={user.id}
              className="flex cursor-pointer items-center gap-2.5 px-3 py-2.5"
            >
              <input
                type="checkbox"
                checked={selected}
                onChange={() => !readOnly && toggle(String(user.id))}
                disabled={readOnly}
                className="size-3.5 accent-[var(--color-primary)]"
              />
              <span className="text-[13px] text-foreground">{user.full_name}</span>
              <span className="ml-auto text-[11px] text-muted-foreground">
                {user.role_name ? `${user.role_name} · ` : ""}
                {user.status_label || user.status}
                {portfolioNote}
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
