import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ApiError } from "../../api/client";
import {
  activatePayflowClient,
  createPayflowClient,
  getPayflowClient,
  getPayflowClientMappingCatalog,
  listPayflowUsers,
  updatePayflowClient,
} from "../../api/payflow";
import {
  AiGovernanceSection,
  BrandingSection,
  brandingConfigIssues,
  DataSourceSection,
  ProfileSection,
  SupervisorSection,
  connectionTone,
  draftFromDetail,
  draftToUpdatePayload,
  emptyDraft,
  postalCodeConfigIssues,
  type ClientDraft,
  type ClientDraftConfig,
} from "../../components/payflow/client-config-sections";
import { Btn, PageHeader, Panel, StatusPill, type Tone } from "../../components/payflow/lovable/payflow-ui";
import { acknowledgmentPayload } from "../../components/payflow/replies/InboundReplySettingsCard";
import { ClientComplianceRulesPanel } from "../../components/payflow/ClientComplianceRules";
import {
  getClientComplianceRules,
  syncClientComplianceRules,
  updateClientComplianceRule,
} from "../../api/compliance";
import type { ClientComplianceChoice } from "../../types";
import { usePayFlowAccess } from "../../context/PayFlowAccessContext";
import type { SenderGate } from "../../lib/sender-attribution";
import { cn } from "../../lib/utils";
import type { PayflowUser } from "../../types";
import type { InboundReplySettings } from "../../types/replies";


/** Add Client wizard — Data Mapping omitted (fixed under System Mapping). */
const steps = [
  "Client Profile",
  "Data Source",
  "Branding & Channels",
  "AI & Governance",
  "Assigned Users",
  "Compliance Rules",
  "Review & Activate",
] as const;

const stepDescriptions = [
  "Basic client information.",
  "Select the single primary operational data source.",
  "How customer-facing communications represent this client.",
  "How PayFlow operates collection activity for this client.",
  "Who supervises this client, and what they can access.",
  "Review jurisdiction compliance rules that apply to this client.",
  "Confirm configuration before activation.",
];

export function PayFlowClientNewPage() {
  const { hasPermission } = usePayFlowAccess();
  const canCreate = hasPermission("create_client");
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<ClientDraft>(emptyDraft());
  const [clientId, setClientId] = useState<number | null>(null);
  const [supervisors, setSupervisors] = useState<PayflowUser[]>([]);
  // False for someone who may not list users: the API assigns them to the client they create.
  const [canAssignUsers, setCanAssignUsers] = useState(false);
  const [governanceRules, setGovernanceRules] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [activatedName, setActivatedName] = useState<string | null>(null);
  const [complianceSelection, setComplianceSelection] = useState<ClientComplianceChoice[] | null>(null);
  const [complianceTouched, setComplianceTouched] = useState(false);
  const [senderGate, setSenderGate] = useState<SenderGate | null>(null);
  // Null until the user changes it: the API then keeps its own defaults.
  const [inboundReply, setInboundReply] = useState<InboundReplySettings | null>(null);
  const firstSave = useRef<Promise<number> | null>(null);

  useEffect(() => {
    // Loaded separately: someone who may create clients but not manage users gets
    // a 403 on the user list, and that must not also empty the governance rules.
    listPayflowUsers()
      .then((users) => {
        setSupervisors((users.users || []).filter((u) => u.role_scope === "client_scoped"));
        setCanAssignUsers(true);
      })
      .catch(() => {
        /* no user list: the creator is assigned to the client by the API */
      });
    getPayflowClientMappingCatalog()
      .then((catalog) => setGovernanceRules(catalog.governance_rules || []))
      .catch(() => {
        /* non-blocking for initial render */
      });
  }, []);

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

  const supervisorNames = useMemo(() => {
    const map = new Map(supervisors.map((u) => [String(u.id), u.full_name]));
    return draft.supervisorUserIds.map((id) => map.get(id) || id);
  }, [draft.supervisorUserIds, supervisors]);

  const brandingIssues = brandingConfigIssues(draft, senderGate);
  const postalIssues = postalCodeConfigIssues(draft);
  const issues: string[] = [];
  issues.push(...postalIssues);
  issues.push(...brandingIssues);
  if (canAssignUsers && draft.supervisorUserIds.length === 0) issues.push("Assign at least one supervisor");
  if (!draft.config.dataSource) {
    issues.push("Select a primary data source");
  } else if (draft.config.connection !== "Connected") {
    issues.push(`Connect the ${draft.config.dataSource} data source before activation`);
  }

  /** Checks the required profile fields without saving anything. */
  function checkedPayload() {
    const payload = draftToUpdatePayload(draft);
    if (
      !payload.name ||
      !payload.code ||
      !payload.client_type ||
      !payload.contact_name ||
      !payload.contact_email ||
      !payload.contact_phone ||
      (payload.contact_phone?.length ?? 0) <= 9 ||
      !payload.correspondence_language ||
      !payload.country ||
      !payload.currency_code
    ) {
      throw new ApiError(400, "Please enter all the mandatory fields before proceeding");
    }
    if (!payload.name || !payload.code) {
      throw new ApiError(400, "Client name and code are required before saving");
    }
    
  if (!payload.name.trim()) {
    throw new ApiError(400,("Client Name is required"));
  }

  if (!payload.code.trim()) {
    throw new ApiError(400,("Client Code / Reference is required"));
  }

  if (!payload.client_type?.trim()) {
    throw new ApiError(400,("Client Type is required"));
  }

  if (!payload.contact_name?.trim()) {
    throw new ApiError(400,("Primary Contact Name is required"));
  }

  if (!payload.contact_email?.trim()) {
    throw new ApiError(400,("Primary Contact Email is required"));
  } else if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.contact_email.trim())
  ) {
    throw new ApiError(400,("Enter a valid Primary Contact Email"));
  }

  if (!payload.contact_phone?.trim()) {
    throw new ApiError(400,("Primary Contact Phone is required"));
  }

  if (!payload.country?.trim()) {
    throw new ApiError(400,("Country is required"));
  }

  if (!payload.correspondence_language?.trim()) {
    throw new ApiError(400,("Language is required"));
  }

  if (!payload.currency_code?.trim()) {
    throw new ApiError(400,("Currency is required"));
  }

    const postalError = postalCodeConfigIssues(draft)[0];
    if (postalError) {
      throw new ApiError(400, postalError);
    }
    return payload;
  }

  /** Saves the client as a Draft. Only when the user saves, connects SendGrid, adds a logo or activates. */
  async function ensureDraftSaved(): Promise<number> {
    if (inboundReply?.enabled && !inboundReply.template.trim()) {
      throw new ApiError(400, "Add the acknowledgment text before turning it on.");
    }
    const payload = {
      ...checkedPayload(),
      // An empty list would remove the creator the API has just assigned.
      ...(canAssignUsers ? {} : { supervisor_user_ids: undefined }),
      ...(inboundReply ? { inbound_reply_settings: acknowledgmentPayload(inboundReply) } : {}),
    };
    if (clientId == null) {
      const created = await createPayflowClient({
        name: payload.name,
        code: payload.code,
        client_type: payload.client_type,
        business_domain: payload.business_domain,
        industry: payload.industry,
        ai_mode: payload.ai_mode,
      });
      try {
        const updated = await updatePayflowClient(created.id, payload);
        setDraft(draftFromDetail(updated));
      } finally {
        // Last: the sender list must not load before the update clears the API's placeholder From email.
        setClientId(created.id);
      }
      return created.id;
    }
    const updated = await updatePayflowClient(clientId, payload);
    setDraft(draftFromDetail(updated));
    return clientId;
  }

  async function persistCompliance(id: number) {
    await syncClientComplianceRules(id);
    if (!complianceSelection) return;
    const current = await getClientComplianceRules(id);
    for (const want of complianceSelection) {
      const row = (current.rules || []).find((rule) => rule.id === want.ruleId);
      if (!row || row.locked || row.enabled === want.enabled) continue;
      await updateClientComplianceRule(id, {
        rule_id: want.ruleId,
        enabled: want.enabled,
        reason: "Set during client setup",
      });
    }
  }

  async function saveDraftAndLeave() {
    setBusy(true);
    setError("");
    try {
      const id = await ensureDraftSaved();
      if (complianceTouched) await persistCompliance(id);
      navigate("/payflow/clients");
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Failed to save draft");
    } finally {
      setBusy(false);
    }
  }

  /** SendGrid and the logo belong to a saved client. Two of them at once still create one client. */
  function ensureClient(): Promise<number> {
    if (clientId != null) return Promise.resolve(clientId);
    if (!firstSave.current) {
      try {
        checkedPayload();
      } catch (err) {
        const detail = err instanceof ApiError ? err.detail : "Check the fields";
        return Promise.reject(new ApiError(400, `Complete the Client Profile step first. ${detail}`));
      }
      setBusy(true);
      firstSave.current = ensureDraftSaved().finally(() => {
        firstSave.current = null;
        setBusy(false);
      });
    }
    return firstSave.current;
  }

  async function continueNext() {
    setError("");
    // A new client is not saved by Continue: it becomes a Draft only when the user saves it.
    if (clientId == null) {
      try {
        checkedPayload();
        setStep((s) => Math.min(steps.length - 1, s + 1));
      } catch (err) {
        setError(err instanceof ApiError ? err.detail : "Check the client profile");
      }
      return;
    }
    // Already saved by the user: keep the saved Draft up to date.
    setBusy(true);
    try {
      const id = await ensureDraftSaved();
      if (step === 5 || complianceTouched) await persistCompliance(id);
      setDraft(draftFromDetail(await getPayflowClient(id)));
      setStep((s) => Math.min(steps.length - 1, s + 1));
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Failed to save step");
    } finally {
      setBusy(false);
    }
  }

  async function activate() {
    setBusy(true);
    setError("");
    try {
      const id = await ensureDraftSaved();
      await persistCompliance(id);
      const activated = await activatePayflowClient(id);
      setActivatedName(activated.name);
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Activation failed");
    } finally {
      setBusy(false);
    }
  }

  if (!canCreate) {
    return (
      <Panel title="Client onboarding is restricted">
        <p className="text-sm text-muted-foreground">
          You need the Add Client permission to create clients.
        </p>
        <Link to="/payflow/clients" className="mt-3 inline-block text-[13px] font-medium text-primary">
          Back to clients
        </Link>
      </Panel>
    );
  }

  if (activatedName) {
    return (
      <>
        <PageHeader
          breadcrumb={[
            { label: "Clients", to: "/payflow/clients" },
            { label: activatedName },
          ]}
          title={`${activatedName} is Ready for Operations`}
          description="Configuration saved. Customer accounts will appear once the first data sync completes. Add Sub-Clients / Portfolios from the client detail page when needed."
        />
        <Panel title="Activation summary">
          <div className="flex flex-wrap gap-2">
            <StatusPill tone="success">Active</StatusPill>
            <StatusPill tone="info">{draft.aiMode}</StatusPill>
            <StatusPill>
              {draft.config.dataSource ? `${draft.config.dataSource} data source` : "No data source"}
            </StatusPill>
            <StatusPill>Supervisors: {supervisorNames.join(", ") || "None"}</StatusPill>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {clientId != null && (
              <Link to={`/payflow/clients/${clientId}?tab=Sub-Clients%20%2F%20Portfolios`}>
                <Btn variant="primary">Add Sub-Clients / Portfolios</Btn>
              </Link>
            )}
            {clientId != null && (
              <Link to={`/payflow/clients/${clientId}`}>
                <Btn>View Client</Btn>
              </Link>
            )}
            <Link to="/payflow/clients">
              <Btn variant="ghost">Return to Clients</Btn>
            </Link>
          </div>
        </Panel>
      </>
    );
  }

  const sectionProps = {
    draft,
    patch,
    patchConfig,
    supervisorUsers: supervisors,
    governanceRules,
    clientId,
    senderGate,
    onSenderGateChange: setSenderGate,
    ensureClient,
    inboundReply,
    onInboundReplyChange: setInboundReply,
    onClientUpdated: (updated: { logo_url?: string | null }) => {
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
          { label: "Add Client" },
        ]}
        title="Add Client"
        description="Onboard an organization and configure how PayFlow operates its collections."
        actions={
          <Btn onClick={() => void saveDraftAndLeave()} disabled={busy}>
            Save as Draft
          </Btn>
        }
      />

      {error && (
        <p className="mb-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
          {error}
        </p>
      )}

      <div className="panel mb-5 overflow-x-auto px-4 py-3">
        <ol className="flex min-w-max items-center gap-2">
          {steps.map((label, i) => {
            const state = i === step ? "current" : i < step ? "done" : "todo";
            return (
              <li key={label} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStep(i)}
                  className="flex items-center gap-2 text-left"
                >
                  <span
                    className={cn(
                      "grid size-6 shrink-0 place-items-center rounded-full border text-[11px] font-semibold",
                      state === "current" && "border-primary bg-primary text-primary-foreground",
                      state === "done" && "border-success/30 bg-success/10 text-success",
                      state === "todo" && "border-border text-muted-foreground",
                    )}
                  >
                    {state === "done" ? "✓" : i + 1}
                  </span>
                  <span
                    className={cn(
                      "text-[12px] font-medium whitespace-nowrap",
                      state === "current" ? "text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {label}
                  </span>
                </button>
                {i < steps.length - 1 && <span className="h-px w-6 bg-border" />}
              </li>
            );
          })}
        </ol>
      </div>

      <Panel
        title={`Step ${step + 1} of ${steps.length} · ${steps[step]}`}
        description={stepDescriptions[step] ?? ""}
      >
        {step === 0 && <ProfileSection {...sectionProps} />}
        {step === 1 && <DataSourceSection {...sectionProps} />}
        {step === 2 && <BrandingSection {...sectionProps} />}
        {step === 3 && <AiGovernanceSection {...sectionProps} />}
        {step === 4 && <SupervisorSection {...sectionProps} />}
        {step === 5 && (
          <ClientComplianceRulesPanel
            clientId={clientId}
            country={draft.config.country}
            provinceState={draft.config.provinceState}
            city={draft.config.city}
            postalCode={draft.config.postalCode}
            canEditOptional
            canEditMandatory={hasPermission("modify_governance")}
            onSelectionChange={(selection) => {
              setComplianceSelection(selection);
              setComplianceTouched(true);
            }}
          />
        )}
        {step === 6 && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <ReviewBlock
                title="Client Profile"
                rows={[
                  draft.name || "—",
                  draft.config.code || "—",
                  draft.config.clientType,
                  draft.config.useCase,
                ]}
              />
              <ReviewBlock
                title="Data Source"
                rows={
                  draft.config.dataSource
                    ? [
                        draft.config.dataSource,
                        draft.config.dataSourceType === "file"
                          ? "Daily file upload"
                          : draft.config.connection,
                      ]
                    : ["Not selected", "Choose a data source"]
                }
                tone={connectionTone(draft.config.dataSource ? draft.config.connection : "Not Connected")}
              />
              <ReviewBlock
                title="Branding & Channels"
                rows={[
                  draft.config.clientType === "Third Party"
                    ? "PayFlow operator branding"
                    : `Brand: ${draft.config.brandName || "—"}`,
                  `Sender: ${draft.config.senderName || "—"}`,
                  `Email: ${draft.config.channels.email ? "Enabled" : "Disabled"}`,
                  `SMS: ${draft.config.channels.sms ? "Enabled" : "Disabled"}`,
                  brandingIssues.length
                    ? `Incomplete: ${brandingIssues.length} item(s)`
                    : "Branding complete",
                ]}
                tone={brandingIssues.length ? "warning" : "success"}
              />
              <ReviewBlock title="AI Mode" rows={[draft.aiMode]} />
              <ReviewBlock
                title="Governance"
                rows={
                  draft.aiMode === "Autopilot"
                    ? ["Operating boundaries apply"]
                    : draft.config.governanceRules.length
                      ? [
                          `${draft.config.governanceRules.length} Rules Applied`,
                          ...draft.config.governanceRules,
                        ]
                      : ["No client-specific governance rules configured"]
                }
              />
              <ReviewBlock
                title="Compliance Rules"
                rows={
                  complianceTouched
                    ? [
                        `${complianceSelection?.filter((item) => item.enabled).length ?? 0} optional rules on`,
                      ]
                    : ["Applicable rules will be selected by default"]
                }
              />
              <ReviewBlock
                title="Assigned Users"
                rows={supervisorNames.length ? supervisorNames : ["None assigned"]}
              />
            </div>

            <div
              className={cn(
                "rounded-lg border p-4",
                issues.length ? "border-warning/30 bg-warning/10" : "border-success/20 bg-success/10",
              )}
            >
              <p className="text-[13px] font-semibold text-foreground">
                {issues.length
                  ? `${issues.length} Item${issues.length > 1 ? "s" : ""} Require Attention`
                  : "Ready for Activation"}
              </p>
              {issues.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {issues.map((issue) => (
                    <li key={issue} className="text-[12px] text-muted-foreground">
                      · {issue}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Panel>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <Btn onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0 || busy}>
          Back
        </Btn>
        <div className="flex flex-wrap gap-2">
          <Btn variant="ghost" onClick={() => void saveDraftAndLeave()} disabled={busy}>
            Save as Draft
          </Btn>
          {step < steps.length - 1 ? (
            <Btn variant="primary" onClick={() => void continueNext()} disabled={busy}>
              Continue
            </Btn>
          ) : (
            <Btn
              variant="primary"
              onClick={() => void activate()}
              disabled={busy || issues.length > 0}
            >
              Activate Client
            </Btn>
          )}
        </div>
      </div>
    </>
  );
}

function ReviewBlock({
  title,
  rows,
  tone,
}: {
  title: string;
  rows: string[];
  tone?: Tone;
}) {
  return (
    <div className="rounded-lg border border-border bg-surface px-3.5 py-3">
      <p className="text-eyebrow">{title}</p>
      <div className="mt-1.5 space-y-0.5">
        {rows.map((r, i) => (
          <p
            key={r + i}
            className={cn(
              "text-[13px]",
              i === 0 ? "font-medium text-foreground" : "text-muted-foreground",
            )}
          >
            {r}
          </p>
        ))}
      </div>
      {tone && tone !== "neutral" && <span className="sr-only">{tone}</span>}
    </div>
  );
}
