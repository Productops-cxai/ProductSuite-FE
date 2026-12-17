import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ApiError } from "../../api/client";
import {
  activatePayflowClient,
  createPayflowClientPortfolio,
  deletePayflowClient,
  getClientEmailProvider,
  getPayflowClient,
  getPayflowClientMappingCatalog,
  listClientSenderIdentities,
  listPayflowUsers,
  updatePayflowClient,
  type UpdatePayflowClientPayload,
} from "../../api/payflow";
import {
  AiGovernanceSection,
  BrandingSection,
  DataSourceSection,
  PaymentSettingsSection,
  ProfileSection,
  SupervisorSection,
  draftFromDetail,
  draftToUpdatePayload,
  emptyDraft,
  generalConfigIssues,
  operationalSourceFromDetail,
  postalCodeConfigIssues,
  retentionDaysIssue,
  type ClientDraft,
  type ClientDraftConfig,
} from "../../components/payflow/client-config-sections";
import {
  ClientAccountsTab,
  ClientCommunicationsTab,
  ClientRulesTab,
  ClientWorkflowsTab,
} from "../../components/payflow/client-detail-tabs";
import { PortfolioSection } from "../../components/payflow/portfolio-section";
import {
  Btn,
  KpiCard,
  PageHeader,
  Panel,
  PrimaryCell,
  SectionHeading,
  StatusPill,
  TabBar,
  type Tone,
} from "../../components/payflow/lovable/payflow-ui";
import { usePayFlowAccess } from "../../context/PayFlowAccessContext";
import { ConfirmDelete } from "../../components/ui/ConfirmDelete";
import { Modal } from "../../components/ui/Modal";
import { SHOW_PAYFLOW_DELETE } from "../../lib/payflow-features";
import {
  buildActivationChecks,
  buildOnboardingStages,
  configSectionHint,
  isClientSettingUp,
  missingSetupChips,
  remainingSetupIssueMessages,
  setupTargetForLabel,
  type OnboardingStage,
  type SetupCheck,
} from "../../lib/client-setup";
import { hasVerifiedPrimary, type SenderGate } from "../../lib/sender-attribution";
import { cn } from "../../lib/utils";
import type { PayflowClientDetail, PayflowUser } from "../../types";

const MAIN_TABS = [
  "Overview",
  "Sub-Clients / Portfolios",
  "Accounts",
  "Communications",
  "Workflows",
  "Rules",
  "Configuration",
] as const;

type MainTab = (typeof MAIN_TABS)[number];

/** null = covered by page view_client gate; otherwise any-of required to show the tab. */
const TAB_ANY_OF: Record<MainTab, string[] | null> = {
  Overview: null,
  "Sub-Clients / Portfolios": null,
  Configuration: null,
  Accounts: ["view_customer_accounts", "view_collection_cases"],
  Communications: ["view_communications"],
  Workflows: ["view_workflows"],
  Rules: ["view_rules"],
};

const CONFIG_SECTIONS = [
  "General",
  "Data Source",
  "Branding & Channels",
  "Payment Options",
  "AI & Governance",
  "Assigned Users",
] as const;

type ConfigSection = (typeof CONFIG_SECTIONS)[number];

const CONFIG_FIELD_KEYS: Record<
  Exclude<ConfigSection, "AI & Governance" | "Assigned Users">,
  string[]
> = {
  General: [
    "name",
    "code",
    "client_type",
    "business_domain",
    "industry",
    "contact_name",
    "contact_title",
    "contact_email",
    "contact_phone",
    "address_line1",
    "address_line2",
    "city",
    "province_state",
    "country",
    "postal_code",
    "correspondence_language",
    "currency_code",
  ],
  "Data Source": [
    "data_source_type",
    "source_system",
    "connection_status",
    "crm_client_number",
    "integration_ref",
    "environment",
    "sync_frequency",
    "mappings",
  ],
  "Branding & Channels": [
    "brand_name",
    "sender_name",
    "email_from",
    "sms_sender_id",
    "channels",
  ],
  "Payment Options": [
    "payment_settings",
    "communication_retention_days",
    "confirm_retention_shorten",
  ],
};

function statusTone(status: string): Tone {
  const s = status.toLowerCase();
  if (s === "active") return "success";
  if (s === "draft") return "neutral";
  if (s === "onboarding") return "info";
  return "warning";
}

export function PayFlowClientDetailPage() {
  const { clientId } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { hasPermission } = usePayFlowAccess();
  const canEdit = hasPermission("edit_client");
  const canModifyConfig =
    canEdit || hasPermission("modify_client_configuration");
  const canModifyAi = canEdit || hasPermission("modify_ai_mode");
  const canModifyGov = canEdit || hasPermission("modify_governance");
  const canDelete = SHOW_PAYFLOW_DELETE && hasPermission("delete_client");
  const id = Number(clientId);

  const visibleTabs = useMemo(
    () =>
      MAIN_TABS.filter((t) => {
        const needed = TAB_ANY_OF[t];
        return !needed || hasPermission(needed);
      }),
    [hasPermission],
  );

  const initialTab = (searchParams.get("tab") as MainTab) || (searchParams.get("section") ? "Configuration" : "Overview");
  const [tab, setTab] = useState<MainTab>(
    MAIN_TABS.includes(initialTab) &&
      (!TAB_ANY_OF[initialTab] || hasPermission(TAB_ANY_OF[initialTab]!))
      ? initialTab
      : "Overview",
  );
  const [configSection, setConfigSection] = useState<ConfigSection>(() => {
    const raw = searchParams.get("section");
    const match = CONFIG_SECTIONS.find((section) => section.toLowerCase() === (raw || "").toLowerCase());
    return match || "General";
  });
  const [detail, setDetail] = useState<PayflowClientDetail | null>(null);
  const [draft, setDraft] = useState<ClientDraft>(emptyDraft());
  const [supervisors, setSupervisors] = useState<PayflowUser[]>([]);
  const [governanceRules, setGovernanceRules] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [retentionConfirm, setRetentionConfirm] = useState<{ from: number; to: number } | null>(
    null,
  );
  const [senderGate, setSenderGate] = useState<SenderGate | null>(null);

  const load = async () => {
    if (!Number.isFinite(id)) {
      setError("Invalid client");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      // Users list needs manage_users — soft-fail so view_client can still open the record.
      const [client, users, catalog] = await Promise.all([
        getPayflowClient(id),
        listPayflowUsers().catch(() => ({ users: [] as PayflowUser[] })),
        getPayflowClientMappingCatalog().catch(() => ({ governance_rules: [] as string[] })),
      ]);
      setDetail(client);
      setDraft(draftFromDetail(client));
      setSupervisors(
        (users.users || []).filter((u) => u.role_scope === "client_scoped"),
      );
      setGovernanceRules(catalog.governance_rules || []);
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Failed to load client");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [id]);

  useEffect(() => {
    if (!detail) return;
    const firstParty =
      detail.client_type === "first_party" || detail.client_type_label === "First Party";
    if (!firstParty || !detail.channels?.email) {
      setSenderGate(null);
      return;
    }
    let cancelled = false;
    Promise.all([getClientEmailProvider(detail.id), listClientSenderIdentities(detail.id)])
      .then(([provider, list]) => {
        if (cancelled) return;
        setSenderGate({
          configured: Boolean(provider.configured && provider.is_active && provider.has_api_key),
          verifiedPrimary: hasVerifiedPrimary(list.items || []),
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [detail]);

  useEffect(() => {
    if (loading || configSection !== "Branding & Channels") return;
    if (window.location.hash !== "#email-senders") return;
    document.getElementById("email-senders")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [loading, configSection]);

  // Drop onto Overview if deep-linked tab is not permitted.
  useEffect(() => {
    if (!visibleTabs.includes(tab)) {
      setTab("Overview");
      setSearchParams({});
    }
  }, [visibleTabs, tab, setSearchParams]);

  // Refresh governance list when returning from Rule Builder (new tab).
  useEffect(() => {
    function refreshGovernance() {
      void getPayflowClientMappingCatalog()
        .then((catalog) => setGovernanceRules(catalog.governance_rules || []))
        .catch(() => {
          /* ignore */
        });
    }
    window.addEventListener("focus", refreshGovernance);
    return () => window.removeEventListener("focus", refreshGovernance);
  }, []);

  const patch = (p: Partial<ClientDraft>) => setDraft((d) => ({ ...d, ...p }));
  const patchConfig = (p: Partial<ClientDraftConfig>) =>
    setDraft((d) => ({ ...d, config: { ...d.config, ...p } }));

  const readOnly = !canEdit;
  const brandingReadOnly = !canModifyConfig || detail?.status !== "draft";
  const sectionCanSave =
    configSection === "Assigned Users"
      ? canEdit
      : configSection === "AI & Governance"
        ? canModifyAi || canModifyGov
        : configSection === "Branding & Channels"
          ? canModifyConfig && detail?.status === "draft"
          : canModifyConfig;

  async function saveConfig(options?: { confirmRetentionShorten?: boolean }) {
    if (!detail || !sectionCanSave) return;
    if (configSection === "Branding & Channels" && detail.status !== "draft") {
      setError("Branding & channels can only be updated while the client is in Draft status");
      return;
    }
    const postalError = postalCodeConfigIssues(draft)[0];
    if (postalError && (canEdit || configSection === "General")) {
      setError(postalError);
      return;
    }
    const confirmRetentionShorten = options?.confirmRetentionShorten === true;
    if (configSection === "Payment Options") {
      const retentionIssue = retentionDaysIssue(draft.config.communicationRetentionDays);
      if (retentionIssue) {
        setError(retentionIssue);
        return;
      }
      const oldDays = detail.communication_retention_days ?? 30;
      const newDays = draft.config.communicationRetentionDays;
      if (newDays < oldDays && !confirmRetentionShorten) {
        setRetentionConfirm({ from: oldDays, to: newDays });
        return;
      }
    }
    setBusy(true);
    setError("");
    setInfo("");
    try {
      const full = draftToUpdatePayload(draft);
      // Branding is Draft-only — omit so other config sections can still save after activation.
      let payload: UpdatePayflowClientPayload = full;
      if (detail.status !== "draft") {
        const {
          brand_name: _brand,
          sender_name: _sender,
          email_from: _email,
          sms_sender_id: _sms,
          channels: _channels,
          ...rest
        } = full;
        payload = rest;
      }
      // Payment options are saved from their own section only. Sending them with
      // every other section wrote this form's defaults over the client's settings.
      if (configSection !== "Payment Options") {
        const { payment_settings: _payments, ...rest } = payload as typeof full;
        payload = rest;
      } else {
        payload = {
          ...payload,
          communication_retention_days: draft.config.communicationRetentionDays,
          ...(confirmRetentionShorten ? { confirm_retention_shorten: true } : {}),
        };
      }
      // Fine-grained modify_* without edit_client: send only fields for this section.
      if (!canEdit) {
        const scoped: Record<string, unknown> = {};
        if (configSection === "AI & Governance") {
          if (canModifyAi) scoped.ai_mode = full.ai_mode;
          if (canModifyGov) scoped.governance_rules = full.governance_rules;
        } else if (configSection !== "Assigned Users") {
          const src = payload as Record<string, unknown>;
          for (const key of CONFIG_FIELD_KEYS[configSection]) {
            if (key in src) scoped[key] = src[key];
          }
        }
        payload = scoped as UpdatePayflowClientPayload;
      }
      const updated = await updatePayflowClient(detail.id, payload);
      setDetail(updated);
      setDraft(draftFromDetail(updated));
      setRetentionConfirm(null);
      setInfo("Changes saved.");
    } catch (err) {
      const message = err instanceof ApiError ? err.detail : "Failed to save";
      if (
        configSection === "Payment Options" &&
        /shortening retention|confirm_retention_shorten/i.test(message)
      ) {
        setRetentionConfirm({
          from: detail.communication_retention_days ?? 30,
          to: draft.config.communicationRetentionDays,
        });
        setError("");
      } else {
        setError(message);
      }
    } finally {
      setBusy(false);
    }
  }

  async function activate() {
    if (!detail || readOnly) return;
    const postalError = postalCodeConfigIssues(draft)[0];
    if (postalError) {
      setError(postalError);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await updatePayflowClient(detail.id, draftToUpdatePayload(draft));
      const updated = await activatePayflowClient(detail.id);
      setDetail(updated);
      setDraft(draftFromDetail(updated));
      setInfo("Client activated.");
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Activation failed");
    } finally {
      setBusy(false);
    }
  }

  async function addPortfolio(payload: { name: string; code: string; status: string }) {
    if (!detail || readOnly) return;
    setBusy(true);
    setError("");
    try {
      await createPayflowClientPortfolio(detail.id, payload);
      await load();
      setInfo("Portfolio added.");
    } catch (err) {
      const message = err instanceof ApiError ? err.detail : "Failed to add portfolio";
      setError(message);
      throw new Error(message);
    } finally {
      setBusy(false);
    }
  }

  async function deleteClient() {
    // Delete is gated by delete_client — not edit_client (readOnly).
    if (!detail || !canDelete) return;
    setBusy(true);
    setError("");
    try {
      await deletePayflowClient(detail.id);
      navigate("/payflow/clients");
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Failed to delete client");
      setBusy(false);
      setConfirmDelete(false);
    }
  }

  const changeTab = (next: MainTab) => {
    setTab(next);
    setSearchParams(next === "Overview" ? {} : { tab: next });
  };

  const goSetupTarget = (target: OnboardingStage["target"]) => {
    if (target === "portfolios") {
      changeTab("Sub-Clients / Portfolios");
      return;
    }
    if (target === "activation") {
      changeTab("Configuration");
      requestAnimationFrame(() => {
        document.getElementById("activation-readiness")?.scrollIntoView({ behavior: "smooth" });
      });
      return;
    }
    if (target === "Supervisors") {
      changeTab("Configuration");
      setConfigSection("Assigned Users");
      return;
    }
    if (target && CONFIG_SECTIONS.includes(target as ConfigSection)) {
      changeTab("Configuration");
      setConfigSection(target as ConfigSection);
    }
  };

  const supervisorLabel = useMemo(
    () =>
      (detail?.supervisors || [])
        .map((s) => s.full_name)
        .filter(Boolean)
        .join(", ") || "None assigned",
    [detail],
  );

  const activationChecks = useMemo(
    () => (detail ? buildActivationChecks(detail) : []),
    [detail],
  );
  const onboardingStages = useMemo(() => {
    if (!detail) return [];
    const stages = buildOnboardingStages(detail);
    const generalBad = generalConfigIssues(draft).length > 0;
    return stages.map((s) =>
      s.key === "profile"
        ? { ...s, done: !generalBad && s.done, pending: generalBad || s.pending }
        : s,
    );
  }, [detail, draft]);
  // Align with list/banner: required onboarding only (portfolios are optional).
  const requiredStepsDone = detail?.onboarding?.completed_required;
  const requiredStepsTotal = detail?.onboarding?.total_required;
  const requiredActivationChecks = activationChecks.filter((c) => c.required);
  const checksDone =
    typeof requiredStepsDone === "number"
      ? requiredStepsDone
      : requiredActivationChecks.filter((c) => c.done).length;
  const checksTotal =
    typeof requiredStepsTotal === "number" && requiredStepsTotal > 0
      ? requiredStepsTotal
      : requiredActivationChecks.length;
  const checksPct = checksTotal ? Math.round((checksDone / checksTotal) * 100) : 0;
  const requiredBlockers = activationChecks.filter((c) => c.required && !c.done);
  const senderBlocksActivation = Boolean(
    detail &&
      (detail.client_type === "first_party" || detail.client_type_label === "First Party") &&
      detail.channels?.email &&
      senderGate &&
      (!senderGate.configured || !senderGate.verifiedPrimary),
  );
  const canActivate =
    Boolean(detail) &&
    isClientSettingUp(detail?.status_label || detail?.status) &&
    (detail?.activation_blockers.length ?? 0) === 0 &&
    requiredBlockers.length === 0 &&
    !senderBlocksActivation;

  if (loading) {
    return <p className="text-[13px] text-muted-foreground">Loading client…</p>;
  }

  if (!detail) {
    return (
      <Panel title="Client not found">
        <p className="text-[13px] text-muted-foreground">{error || "Unable to load this client."}</p>
        <Link to="/payflow/clients" className="mt-3 inline-block text-[13px] font-medium text-primary">
          Back to clients
        </Link>
      </Panel>
    );
  }

  const statusLabel = detail.status_label || detail.status;
  const sectionProps = {
    draft,
    patch,
    patchConfig,
    supervisorUsers: supervisors,
    assignedUsers: detail.supervisors || [],
    governanceRules,
    readOnly: !canModifyConfig,
    aiReadOnly: !canModifyAi,
    governanceReadOnly: !canModifyGov,
    clientId: detail.id,
    senderGate,
    onSenderGateChange: setSenderGate,
    onRefreshClient: () => {
      void getPayflowClient(detail.id)
        .then((client) => setDetail(client))
        .catch(() => undefined);
    },
    onClientUpdated: (updated: { logo_url?: string | null }) => {
      setDetail((prev) => (prev ? { ...prev, logo_url: updated.logo_url ?? null } : prev));
      setDraft((d) => ({
        ...d,
        config: { ...d.config, logoUrl: updated.logo_url || null },
      }));
    },
  };

  return (
    <>
      <PageHeader
        breadcrumb={[
          { label: "Clients", to: "/payflow/clients" },
          { label: detail.name },
        ]}
        title={detail.name}
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="whitespace-nowrap">
              {detail.business_domain_label || detail.industry || "Collections"}
            </span>
            <span className="select-none opacity-40" aria-hidden>
              ·
            </span>
            <span className="whitespace-nowrap tabular-nums">{detail.code}</span>
            <span className="select-none opacity-40" aria-hidden>
              ·
            </span>
            <span className="whitespace-nowrap">{detail.client_type_label || "—"}</span>
          </span>
        }
        actions={
          <>
            <Link
              to="/payflow/clients"
              className="text-[12.5px] font-semibold text-primary hover:underline"
            >
              ← Back to Clients
            </Link>
            {canEdit && isClientSettingUp(statusLabel) ? (
              <>
                <Btn variant="primary" onClick={() => changeTab("Configuration")}>
                  Edit configuration
                </Btn>
                <Btn
                  variant="primary"
                  disabled={!canActivate || busy}
                  onClick={() => void activate()}
                >
                  Activate Client
                </Btn>
              </>
            ) : null}
            {canDelete ? (
              <Btn variant="danger" onClick={() => setConfirmDelete(true)}>
                Delete
              </Btn>
            ) : null}
          </>
        }
      />

      <div className="-mt-5 mb-6 flex flex-wrap items-center gap-2">
        <StatusPill tone={statusTone(statusLabel)}>{statusLabel}</StatusPill>
        <StatusPill
          tone={
            (detail.added_through || "") === "file_upload" ||
            (detail.added_through_label || "").toLowerCase().includes("file upload")
              ? "info"
              : "neutral"
          }
        >
          {detail.added_through_label ||
            ((detail.added_through || "") === "file_upload"
              ? "Created from file upload"
              : "Created")}
        </StatusPill>
        {detail.ai_mode_label ? (
          <StatusPill tone={detail.ai_mode_label === "Autopilot" ? "ai" : "neutral"}>
            {detail.ai_mode_label}
          </StatusPill>
        ) : null}
        <StatusPill
          tone={
            operationalSourceFromDetail(detail) &&
            (detail.connection_status || "").toLowerCase() === "connected"
              ? "info"
              : (detail.added_through || "").toLowerCase() === "file_upload" &&
                  (detail.data_source_type || "").toLowerCase() === "file"
                ? "info"
                : "warning"
          }
        >
          {operationalSourceFromDetail(detail) ||
            ((detail.added_through || "").toLowerCase() === "file_upload" &&
            (detail.data_source_type || "").toLowerCase() === "file"
              ? "File upload"
              : "No data source")}
        </StatusPill>
        <StatusPill>Supervisor: {supervisorLabel}</StatusPill>
      </div>

      {error && (
        <p className="mb-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
          {error}
        </p>
      )}
      {info && (
        <p className="mb-3 rounded-md border border-success/30 bg-success/10 px-3 py-2 text-[13px] text-success">
          {info}
        </p>
      )}

      {(() => {
            const missing = [
              ...missingSetupChips(detail),
              ...(generalConfigIssues(draft).length &&
              !missingSetupChips(detail).some((m) => /profile|general/i.test(m))
                ? ["Client Profile"]
                : []),
            ];
            const issueMessages = remainingSetupIssueMessages(detail, draft, senderGate);
            if (missing.length === 0 && issueMessages.length === 0) return null;
            const drafting = isClientSettingUp(statusLabel);
            // Same remaining count as clients list / required onboarding (chips), not optional portfolios.
            const issueCount = missing.length > 0 ? missing.length : issueMessages.length;
            return (
              <div className="mb-4 rounded-lg border border-warning/40 bg-warning/8 px-4 py-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-foreground">
                      <span className="mr-1.5 inline-block" aria-hidden>
                        ⚠
                      </span>
                      Client setup incomplete — {issueCount} item
                      {issueCount > 1 ? "s" : ""} left
                    </p>
                    <p className="mt-0.5 text-[12px] text-muted-foreground">
                      {drafting
                        ? "Complete the remaining required configuration to activate this Client. Sub-clients / portfolios are optional. It stays in Draft until an Operations Admin activates it."
                        : "Some required onboarding steps are still open. Sub-clients / portfolios remain optional."}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {missing.map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => goSetupTarget(setupTargetForLabel(m))}
                          className="cursor-pointer"
                        >
                          <StatusPill tone="warning">{m}</StatusPill>
                        </button>
                      ))}
                    </div>
                    {issueMessages.length > 0 ? (
                      <ul className="mt-2 list-disc space-y-0.5 pl-5 text-[12px] text-foreground">
                        {issueMessages.map((msg) => (
                          <li key={msg}>
                            <button
                              type="button"
                              className="text-left hover:underline"
                              onClick={() => goSetupTarget(setupTargetForLabel(msg))}
                            >
                              {msg}
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                  {canEdit ? (
                    <Btn
                      variant="primary"
                      className="shrink-0"
                      onClick={() => changeTab("Configuration")}
                    >
                      Complete Setup
                    </Btn>
                  ) : null}
                </div>
              </div>
            );
          })()}

      <TabBar tabs={visibleTabs} active={tab} onChange={changeTab} />

      {tab === "Overview" && (
        <div className="space-y-4">
          <Panel
            title="Latest Source File"
            description="Every figure on this page is based on the most recently received and assigned file."
          >
            <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
              <PrimaryCell
                title={detail.updated_at ? new Date(detail.updated_at).toLocaleString() : "—"}
                subtitle="Last updated"
              />
              <PrimaryCell title="—" subtitle="Assigned to Collections" />
              <PrimaryCell title="—" subtitle="Accounts in this File" />
              <PrimaryCell title="—" subtitle="Change Since Previous File" />
            </div>
          </Panel>
          <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
            <KpiCard label="Customer Accounts" value="0" />
            <KpiCard label="Active Cases" value="0" />
            <KpiCard label="Outstanding" value="—" />
            <KpiCard label="Recovered" value="—" />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Collection Summary">
              <ul className="space-y-2 text-[13px]">
                <li className="flex justify-between"><span className="text-muted-foreground">Accounts under collection</span><span>0</span></li>
                <li className="flex justify-between"><span className="text-muted-foreground">Outstanding balance</span><span>—</span></li>
                <li className="flex justify-between"><span className="text-muted-foreground">Amount recovered</span><span>—</span></li>
                <li className="flex justify-between"><span className="text-muted-foreground">Recovery rate</span><span>—</span></li>
              </ul>
            </Panel>
            <Panel title="File intake">
              <p className="text-[13px] text-muted-foreground">
                Performance panels for communications and human review will return after redesign.
              </p>
            </Panel>
          </div>
        </div>
      )}

      {tab === "Sub-Clients / Portfolios" && (
        <PortfolioSection
          clientId={detail.id}
          clientName={detail.name}
          portfolios={detail.portfolios || []}
          canEdit={canEdit}
          busy={busy}
          onAdd={addPortfolio}
          onError={setError}
          onDeleted={() => void load()}
        />
      )}

      {tab === "Accounts" && (
        <ClientAccountsTab clientId={detail.id} clientName={detail.name} />
      )}

      {tab === "Communications" && (
        <ClientCommunicationsTab
          clientId={detail.id}
          clientName={detail.name}
          portfolios={detail.portfolios || []}
        />
      )}

      {tab === "Workflows" && (
        <ClientWorkflowsTab clientId={detail.id} clientName={detail.name} />
      )}

      {tab === "Rules" && (
        <ClientRulesTab
          clientId={detail.id}
          clientName={detail.name}
          country={detail.country || ""}
          provinceState={detail.province_state || ""}
          city={detail.city || ""}
          postalCode={detail.postal_code || ""}
          canEditOptional={canModifyConfig || canModifyGov}
          canEditMandatory={canModifyGov}
        />
      )}

      {tab === "Configuration" && (
        <div className="space-y-5">
          <Panel
            title="Client configuration overview"
            description="Single source of truth for how this client is set up. Account and case activity lives in the Accounts tab."
            action={
              <StatusPill tone={requiredBlockers.length === 0 ? "success" : "warning"} dot>
                {requiredBlockers.length === 0
                  ? "Ready for activation"
                  : `${requiredBlockers.length} blocker${requiredBlockers.length > 1 ? "s" : ""}`}
              </StatusPill>
            }
          >
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <OverviewCard
                title="Client"
                tone="neutral"
                status={detail.client_type_label || "—"}
                lines={[
                  detail.name,
                  `${detail.industry || detail.category || "Collections"} · ${detail.code || "No code"}`,
                  `${detail.business_domain_label || "Collections"} · ${detail.ai_mode_label || "—"}`,
                ]}
                onClick={() => goSetupTarget("General")}
              />
              <OverviewCard
                title="Sub-Clients / Portfolios"
                tone={(detail.portfolio_count || 0) > 0 ? "success" : "neutral"}
                status={
                  (detail.portfolio_count || 0) > 0
                    ? `${detail.portfolio_count} total`
                    : "Optional"
                }
                lines={[
                  (detail.portfolio_count || 0) > 0
                    ? `${(detail.portfolios || []).filter((p) => (p.status || "").toLowerCase() === "active").length} active`
                    : "Not required — accounts can sit on the parent client",
                  (detail.portfolio_count || 0) > 0
                    ? `${(detail.portfolios || []).filter((p) => (p.status || "").toLowerCase() !== "active").length} onboarding / other`
                    : "Add only if you need separate portfolios",
                ]}
                onClick={() => goSetupTarget("portfolios")}
                cta={
                  (detail.portfolio_count || 0) > 0
                    ? "Manage portfolios"
                    : "Add portfolio (optional)"
                }
              />
              <OverviewCard
                title="Data Source"
                tone={
                  (operationalSourceFromDetail(detail) &&
                    (detail.connection_status || "").toLowerCase() === "connected") ||
                  ((detail.added_through || "").toLowerCase() === "file_upload" &&
                    (detail.data_source_type || "").toLowerCase() === "file")
                    ? "success"
                    : "warning"
                }
                status={
                  operationalSourceFromDetail(detail)
                    ? detail.connection_status_label || "Not Connected"
                    : (detail.added_through || "").toLowerCase() === "file_upload" &&
                        (detail.data_source_type || "").toLowerCase() === "file"
                      ? "Ready for file intake"
                      : "Not selected"
                }
                lines={
                  operationalSourceFromDetail(detail)
                    ? [
                        operationalSourceFromDetail(detail) || "CRM",
                        `${detail.environment || "Sandbox"} · ${detail.sync_frequency || "Every 15 minutes"}`,
                      ]
                    : (detail.added_through || "").toLowerCase() === "file_upload" &&
                        (detail.data_source_type || "").toLowerCase() === "file"
                      ? ["File upload", "Accounts arrive from the uploaded file"]
                      : ["No source selected", "Choose CRM or ACE"]
                }
                onClick={() => goSetupTarget("Data Source")}
              />
              <OverviewCard
                title="Branding & Communication"
                tone={
                  detail.onboarding.steps.find((s) => s.key === "branding")?.status === "complete"
                    ? "success"
                    : "warning"
                }
                status={
                  detail.client_type_label === "Third Party" ? "PayFlow branded" : "Client branded"
                }
                lines={[
                  `${detail.sender_name || "No sender"} · ${detail.email_from || "—"}`,
                  `Channels: ${
                    [detail.channels.email && "Email", detail.channels.sms && "SMS"]
                      .filter(Boolean)
                      .join(", ") || "None"
                  } · WhatsApp coming later`,
                ]}
                onClick={() => goSetupTarget("Branding & Channels")}
              />
              <div className="rounded-lg border border-border bg-surface p-4">
                <div className="flex items-center justify-between">
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Onboarding progress
                  </p>
                  <span className="tabular text-[13px] font-semibold">{checksPct}%</span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary">
                  <div
                    className="h-full bg-primary transition-all"
                    style={{ width: `${checksPct}%` }}
                  />
                </div>
                <p className="mt-2 text-[12px] text-muted-foreground">
                  {checksDone} of {checksTotal} required steps complete
                </p>
              </div>
            </div>

            <OnboardingStepper stages={onboardingStages} onGo={goSetupTarget} />

            <div className="mt-4" id="activation-readiness">
              <SectionHeading title="Activation readiness" />
              <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
                {activationChecks.map((x) => (
                  <ActivationCheckRow key={x.label} check={x} />
                ))}
              </ul>
            </div>
          </Panel>

          <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
            <div className="panel overflow-hidden p-2">
              {CONFIG_SECTIONS.map((s) => {
                const hint = configSectionHint(s, detail, draft, senderGate);
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      setConfigSection(s);
                      if (searchParams.get("section")) {
                        setSearchParams({ tab: "Configuration" }, { replace: true });
                      }
                    }}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-[13px]",
                      configSection === s
                        ? "bg-accent font-semibold text-primary"
                        : "text-muted-foreground hover:bg-surface",
                    )}
                  >
                    <span className="min-w-0 truncate">{s}</span>
                    {hint ? (
                      <span
                        className={cn(
                          "shrink-0 whitespace-nowrap text-[10px] font-semibold uppercase tracking-wide",
                          hint === "Done" ? "text-success" : "text-warning",
                        )}
                      >
                        {hint}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
            <Panel
              title={configSection}
              description={
                configSection === "Branding & Channels"
                  ? brandingReadOnly
                    ? "Branding is read-only after activation (Draft only)."
                    : "Changes save when you click Save."
                  : sectionCanSave
                    ? "Changes save when you click Save."
                    : "Read-only"
              }
              action={
                sectionCanSave ? (
                  <Btn variant="primary" disabled={busy} onClick={() => void saveConfig()}>
                    {busy ? "Saving…" : "Save"}
                  </Btn>
                ) : undefined
              }
            >
              {configSection === "General" && <ProfileSection {...sectionProps} />}
              {configSection === "Data Source" && <DataSourceSection {...sectionProps} />}
              {configSection === "Branding & Channels" && (
                <BrandingSection {...sectionProps} readOnly={brandingReadOnly} />
              )}
              {configSection === "Payment Options" && (
                <PaymentSettingsSection {...sectionProps} />
              )}
              {configSection === "AI & Governance" && <AiGovernanceSection {...sectionProps} />}
              {configSection === "Assigned Users" && (
                <SupervisorSection {...sectionProps} readOnly={!canEdit} />
              )}
            </Panel>
          </div>
        </div>
      )}

      <Modal
        open={retentionConfirm != null}
        title="Shorten communication retention?"
        description={
          retentionConfirm
            ? `Shortening retention from ${retentionConfirm.from} to ${retentionConfirm.to} days will hide older communications from search and export. Confirm to save this shorter period.`
            : undefined
        }
        onClose={() => setRetentionConfirm(null)}
        footer={
          <div className="mt-2 flex justify-end gap-2">
            <Btn variant="secondary" onClick={() => setRetentionConfirm(null)} disabled={busy}>
              Cancel
            </Btn>
            <Btn
              variant="primary"
              disabled={busy}
              onClick={() => {
                setRetentionConfirm(null);
                void saveConfig({ confirmRetentionShorten: true });
              }}
            >
              {busy ? "Saving…" : "Shorten retention"}
            </Btn>
          </div>
        }
      >
        <p className="text-[13px] leading-relaxed text-slate-600">
          Messages older than the new period will no longer appear in communications search or
          exportable views for this client.
        </p>
      </Modal>

      <ConfirmDelete
        open={confirmDelete}
        title={`Delete ${detail.name}?`}
        description="This deletes the client and related portfolios, accounts, cases, rules, workflows, reviews, communications, and supervisor assignments. The full record is saved in Deletion Logs."
        busy={busy}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => void deleteClient()}
      />
    </>
  );
}

function OverviewCard({
  title,
  tone,
  status,
  lines,
  onClick,
  cta = "Configure",
}: {
  title: string;
  tone: Tone;
  status: string;
  lines: string[];
  onClick?: () => void;
  cta?: string;
}) {
  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
          {title}
        </p>
        <StatusPill tone={tone} dot>
          {status}
        </StatusPill>
      </div>
      <ul className="mt-2 space-y-0.5 text-[12.5px] text-foreground">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          className="mt-2 text-[12px] font-semibold text-primary hover:underline"
        >
          {cta}
        </button>
      ) : null}
    </div>
  );
}

function ActivationCheckRow({ check }: { check: SetupCheck }) {
  return (
    <li className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-[12.5px]">
      <span className="flex items-center gap-2">
        <span
          className={cn(
            "inline-block h-2 w-2 rounded-full",
            check.done ? "bg-success" : check.required ? "bg-warning" : "bg-muted-foreground",
          )}
        />
        {check.label}
        {!check.required ? (
          <span className="text-[11px] text-muted-foreground">(optional)</span>
        ) : null}
      </span>
      <span className="text-muted-foreground">{check.detail}</span>
    </li>
  );
}

function OnboardingStepper({
  stages,
  onGo,
}: {
  stages: OnboardingStage[];
  onGo: (target: OnboardingStage["target"]) => void;
}) {
  return (
    <div className="mt-4">
      <SectionHeading title="Onboarding progress" />
      <ol className="mt-2 grid gap-2 sm:grid-cols-3 xl:grid-cols-6">
        {stages.map((st, i) => {
          const optional = Boolean(st.informational);
          const state = st.done
            ? "Completed"
            : st.blocked
              ? "Blocked"
              : optional
                ? "Optional"
                : "Pending";
          const tone: Tone = st.done
            ? "success"
            : st.blocked
              ? "danger"
              : optional
                ? "neutral"
                : "warning";
          const clickable = (!st.done || optional) && !!st.target;
          return (
            <li key={st.key}>
              <button
                type="button"
                disabled={!st.target}
                onClick={() => st.target && onGo(st.target)}
                title={clickable ? `Go to ${st.label}` : undefined}
                className={cn(
                  "flex h-full w-full flex-col gap-1.5 rounded-lg border p-3 text-left transition-colors",
                  st.done
                    ? "border-success/40 bg-success/5"
                    : st.blocked
                      ? "border-destructive/40 bg-destructive/5"
                      : "border-border bg-surface",
                  st.target && "hover:border-primary",
                )}
              >
                <span className="flex items-center gap-2 text-[11px] font-semibold text-muted-foreground">
                  <span
                    className={cn(
                      "grid h-5 w-5 place-items-center rounded-full text-[10px] font-bold",
                      st.done
                        ? "bg-success text-success-foreground"
                        : st.blocked
                          ? "bg-destructive text-destructive-foreground"
                          : "bg-secondary text-foreground",
                    )}
                  >
                    {st.done ? "✓" : st.blocked ? "!" : i + 1}
                  </span>
                  Step {i + 1}
                </span>
                <span className="text-[12.5px] font-semibold text-foreground">{st.label}</span>
                <StatusPill tone={tone} dot>
                  {state}
                </StatusPill>
                {clickable ? (
                  <span className="text-[11px] font-semibold text-primary">
                    {optional && !st.done ? "Add if needed →" : "Complete step →"}
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
