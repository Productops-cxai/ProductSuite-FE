import { useState, type ReactNode } from "react";
import { createComplianceRule, submitComplianceRule, updateComplianceRule } from "../../api/compliance";
import {
  complianceSaveIssues,
  settingGroupsFor,
  settingKeysFor,
  settingsAfterTypeChange,
  toComplianceSaveBody,
  WEEKDAYS,
} from "../../lib/compliance-rule";
import { cn } from "../../lib/utils";
import type { ComplianceApiRule, ComplianceConditionDraft, ComplianceRuleTypeOption } from "../../types";
import type { ComplianceRuleCatalog, ComplianceRuleDraft } from "../../types/compliance";
import { Modal } from "../ui/Modal";
import {
  apiMessage,
  controlClass,
  JurisdictionFields,
  useComplianceCatalog,
  useComplianceClients,
} from "./compliance/compliance-common";
import {
  Btn,
  Field,
  SectionHeading,
  SelectInput,
  TextArea,
  TextInput,
  ToggleRow,
} from "./lovable/payflow-ui";

const CATEGORY_HELP: Record<string, string> = {
  "Unsubscribe Option": "Only contact people who agreed, and stop when they opt out.",
  "Reply Handling": "What to do when a customer replies or texts STOP/HELP.",
  Frequency: "Limit how often a customer can be contacted.",
  "Permitted Hours": "Only send messages during allowed local hours.",
  "Holidays & Restricted Dates": "Don't contact customers on holidays or blocked dates.",
  Content: "Text every message must include, like opt-out wording.",
  "Contact Restrictions": "Stop contact in special situations (e.g. dispute, hardship).",
  "Notice & Waiting Periods": "Send required notices first and wait before contacting.",
  "Additional Controls": "Record keeping and other safeguards.",
};

const REPLY_MODES = [
  "One-way",
  "Two-way",
  "Two-way + Human Escalation",
  "Two-way + Automatic Acknowledgment",
];

type Settings = Record<string, unknown>;

/** Keep a stored value selectable even when the catalog no longer lists it. */
function withCurrent(options: string[] | undefined, current: string) {
  const list = options || [];
  return current && !list.includes(current) ? [...list, current] : list;
}

function Step({ number, title, hint }: { number: number; title: string; hint: string }) {
  return (
    <div className="mb-3 flex items-start gap-3">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
        {number}
      </span>
      <div className="min-w-0">
        <h3 className="font-display text-sm font-semibold text-foreground">{title}</h3>
        <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>
      </div>
    </div>
  );
}

/** The settings that belong to this kind of rule. Other stored settings are kept but not shown. */
function RuleSettings({
  settings,
  type,
  category,
  onChange,
}: {
  settings: Settings;
  type: ComplianceRuleTypeOption | undefined;
  category: string;
  onChange: (partial: Settings) => void;
}) {
  // Some provinces set their own Saturday / Sunday hours, which win over the weekend ones.
  const [ownDays] = useState(() =>
    (["saturday", "sunday"] as const).filter((day) => settings[`${day}_start`] || settings[`${day}_end`]),
  );
  const text = (key: string) => String(settings[key] ?? "");
  const number = (key: string, label: string, hint?: string) => (
    <Field key={key} label={label} hint={hint}>
      <TextInput value={text(key)} onChange={(value) => onChange({ [key]: value.replace(/[^\d.]/g, "") })} />
    </Field>
  );
  const time = (key: string, label: string) => (
    <Field key={key} label={label}>
      <input
        type="time"
        value={text(key)}
        onChange={(event) => onChange({ [key]: event.target.value })}
        className={controlClass}
      />
    </Field>
  );
  const days = Array.isArray(settings.days) ? settings.days.map(Number) : [];

  const blocks: Record<ReturnType<typeof settingGroupsFor>[number], ReactNode> = {
    hours: (
      <div key="hours">
        <SectionHeading title="Recipient-local sending windows" />
        <div className="grid gap-3 sm:grid-cols-2">
          {time("start", "Weekday start")}
          {time("end", "Weekday end")}
          {time("weekend_start", "Weekend start")}
          {time("weekend_end", "Weekend end")}
          {ownDays.flatMap((day) => {
            const label = day === "saturday" ? "Saturday" : "Sunday";
            return [time(`${day}_start`, `${label} start`), time(`${day}_end`, `${label} end`)];
          })}
        </div>
        <div className="mt-3 flex flex-wrap gap-4">
          {WEEKDAYS.map((label, index) => (
            <label key={label} className="flex items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                className="accent-[var(--color-primary)]"
                checked={days.includes(index)}
                onChange={(event) =>
                  onChange({
                    days: event.target.checked ? [...days, index].sort() : days.filter((day) => day !== index),
                  })
                }
              />
              {label}
            </label>
          ))}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Leave weekend hours empty to use the weekday hours. Recipient time zone and daylight saving changes apply
          to every sending window.
        </p>
      </div>
    ),
    limits: (
      <div key="limits">
        <SectionHeading title="Contact frequency limits" />
        <div className="grid gap-3 sm:grid-cols-2">
          {number("daily", "Maximum per day", "0 means no additional limit")}
          {number("weekly", "Maximum per week", "0 means no additional limit")}
          {number("monthly", "Maximum per month", "0 means no additional limit")}
          {number("interval_hours", "Minimum interval (hours)", "0 means no additional limit")}
        </div>
        <ToggleRow
          label="Combine attempts across channels"
          checked={settings.combined !== false}
          onChange={(combined) => onChange({ combined })}
        />
      </div>
    ),
    consent: (
      <div key="consent">
        <SectionHeading title="Consent and preferences" />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Consent capture method">
            <TextInput value={text("consent_method")} onChange={(consent_method) => onChange({ consent_method })} />
          </Field>
          {number("consent_expiry_days", "Consent expiry (days)", "0 = no configured expiry")}
        </div>
        <ToggleRow
          label="Re-subscription eligible"
          checked={settings.resubscribe === true}
          onChange={(resubscribe) => onChange({ resubscribe })}
        />
        <ToggleRow
          label="Promotional communications only"
          checked={settings.promotional_only === true}
          onChange={(promotional_only) => onChange({ promotional_only })}
        />
      </div>
    ),
    reply: (
      <div key="reply">
        <SectionHeading title="Reply and inbound handling" />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Communication capability">
            <SelectInput
              value={text("reply")}
              options={[...(text("reply") ? [] : [""]), ...withCurrent(REPLY_MODES, text("reply"))]}
              onChange={(reply) => onChange({ reply })}
            />
          </Field>
          <Field label="Unsubscribe / help keywords">
            <TextInput value={text("keywords")} onChange={(keywords) => onChange({ keywords })} />
          </Field>
        </div>
      </div>
    ),
    content: (
      <Field key="content" label="Required disclosure / opt-out language">
        <TextInput value={text("required_text")} onChange={(required_text) => onChange({ required_text })} />
      </Field>
    ),
    retention: <div key="retention">{number("retention_days", "Record retention period (days)")}</div>,
  };
  return <>{settingGroupsFor(type, category).map((group) => blocks[group])}</>;
}

function RuleConditions({
  draft,
  catalog,
  place,
  patch,
}: {
  draft: ComplianceRuleDraft;
  catalog: ComplianceRuleCatalog | null;
  place: string;
  patch: (partial: Partial<ComplianceRuleDraft>) => void;
}) {
  const rows = draft.conditions;
  const update = (id: string, partial: Partial<ComplianceConditionDraft>) =>
    patch({ conditions: rows.map((row) => (row.id === id ? { ...row, ...partial } : row)) });
  const clauses = rows.map((row) => `${row.field} ${row.operator.toLowerCase()} ${row.value}`);

  return (
    <div>
      <SectionHeading
        title="Rule conditions"
        action={
          <Btn
            onClick={() =>
              patch({
                conditions: [
                  ...rows,
                  { id: `c${Date.now()}`, field: "Consent", operator: "Equals", value: "No", period: 7 },
                ],
              })
            }
          >
            + Add condition
          </Btn>
        }
      />
      <div className="mb-3 max-w-xs">
        <Field label="Match conditions">
          <SelectInput
            value={draft.logic}
            options={["AND", "OR"]}
            onChange={(logic) => patch({ logic: logic === "OR" ? "OR" : "AND" })}
          />
        </Field>
      </div>
      <div className="space-y-3">
        {rows.map((row) => (
          <div
            key={row.id}
            className="grid items-end gap-2 border-b border-border pb-3 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_80px_auto]"
          >
            <Field label="Condition Type">
              <SelectInput
                value={row.field}
                options={withCurrent(catalog?.condition_fields, row.field)}
                onChange={(field) => update(row.id, { field })}
              />
            </Field>
            <Field label="Operator">
              <SelectInput
                value={row.operator}
                options={withCurrent(catalog?.operators, row.operator)}
                onChange={(operator) => update(row.id, { operator })}
              />
            </Field>
            <Field label="Value">
              <TextInput value={row.value} onChange={(value) => update(row.id, { value })} />
            </Field>
            <Field label="Days">
              <TextInput
                value={row.period ? String(row.period) : ""}
                onChange={(value) => update(row.id, { period: Number(value.replace(/\D/g, "")) })}
              />
            </Field>
            <Btn variant="ghost" onClick={() => patch({ conditions: rows.filter((item) => item.id !== row.id) })}>
              Remove
              <span className="sr-only"> condition</span>
            </Btn>
          </div>
        ))}
      </div>
      {clauses.length ? (
        <p className="mt-3 rounded-md bg-surface p-3 text-xs leading-relaxed text-foreground">
          If recipient is in {place} AND {clauses.join(` ${draft.logic} `)}, then {draft.action.toLowerCase()} the
          communication.
        </p>
      ) : null}
    </div>
  );
}

/** Add / edit a compliance rule. One layout for both. */
export function ComplianceRuleForm({
  rule,
  initial,
  disabled,
  onSaved,
}: {
  /** The saved rule being edited. Leave out to create one. */
  rule?: ComplianceApiRule;
  initial: ComplianceRuleDraft;
  disabled?: boolean;
  onSaved: (rule: ComplianceApiRule) => void;
}) {
  const { catalog, countries, error: catalogError } = useComplianceCatalog();
  const { clients } = useComplianceClients();
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmSave, setConfirmSave] = useState(false);
  // Set after a first save too: a later failure to submit must not create the rule twice.
  const [savedId, setSavedId] = useState<number | null>(rule?.id ?? null);

  const ruleTypes = catalog?.rule_types || [];
  const type = ruleTypes.find((item) => item.code === draft.rule_type);
  const active = rule?.status === "Active";
  const canSubmit = !rule || rule.status === "Draft" || rule.status === "Inactive";
  const patch = (partial: Partial<ComplianceRuleDraft>) => setDraft((current) => ({ ...current, ...partial }));
  const patchSettings = (partial: Settings) =>
    setDraft((current) => ({ ...current, settings: { ...current.settings, ...partial } }));

  function settingsFor(nextType: ComplianceRuleTypeOption | undefined, category: string) {
    return settingsAfterTypeChange(
      draft.settings,
      settingKeysFor(type, draft.category),
      nextType,
      category,
      catalog?.default_settings,
    );
  }

  function chooseType(code: string) {
    const next = ruleTypes.find((item) => item.code === code);
    if (!next) {
      patch({ rule_type: "" });
      return;
    }
    patch({
      rule_type: next.code,
      category: next.category,
      action: next.action || draft.action,
      settings: settingsFor(next, next.category),
      conditions: next.field
        ? [
            {
              id: "c1",
              field: next.field,
              operator: next.operator || "Equals",
              value: next.value ?? "",
              period: 7,
            },
          ]
        : draft.conditions,
    });
  }

  function chooseCategory(category: string) {
    if (category === draft.category) return;
    // A topic with its own rule types needs one of them. A topic without (Reply Handling)
    // keeps the nearest type already picked.
    const hasOwnTypes = ruleTypes.some((item) => item.category === category);
    const nextType = type && (type.category === category || !hasOwnTypes) ? type : undefined;
    patch({ category, rule_type: nextType?.code ?? "", settings: settingsFor(nextType, category) });
  }

  async function save(submit: boolean) {
    setConfirmSave(false);
    const issues = complianceSaveIssues(draft, ruleTypes, {
      strict: submit || active,
      requireReason: savedId != null,
    });
    if (issues.length) {
      setError(issues.join(" "));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const body = toComplianceSaveBody(draft);
      let saved = savedId == null ? await createComplianceRule(body) : await updateComplianceRule(savedId, body);
      setSavedId(saved.id);
      if (submit) saved = await submitComplianceRule(saved.id, body.reason);
      onSaved(saved);
    } catch (err) {
      setError(apiMessage(err, "The rule could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  const place = [draft.country, draft.state, draft.region].filter(Boolean).join(" / ") || "any location";
  const clientOptions = clients || [];

  return (
    <fieldset disabled={disabled || busy} className="min-w-0 space-y-7">
      {active ? (
        <p className="rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-[13px] text-foreground">
          This rule is active. Saving changes can affect associated clients and future collection activity.
        </p>
      ) : rule?.status === "Pending Approval" ? (
        <p className="rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-[13px] text-foreground">
          This rule is waiting for approval. Saving changes returns it to Draft, and it has to be submitted again.
        </p>
      ) : null}

      <div className="max-w-xl">
        <Field label="Rule type">
          <select
            value={draft.rule_type}
            onChange={(event) => chooseType(event.target.value)}
            className={controlClass}
          >
            <option value="">Select a rule type</option>
            {ruleTypes.map((item) => (
              <option key={item.code} value={item.code}>
                {item.code} · {item.name}
              </option>
            ))}
          </select>
        </Field>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          {type
            ? `${type.name} — ${CATEGORY_HELP[type.category] ?? "Other compliance controls."} Default action: ${type.action}.`
            : draft.category && catalog && !ruleTypes.some((item) => item.category === draft.category)
              ? `${draft.category} has no rule type of its own. Pick the nearest type, then choose ${draft.category} again below.`
              : "Pick a type to pre-fill the form."}
        </p>
      </div>

      <div className="rounded-lg border border-primary/30 bg-primary/5 p-4 text-sm text-foreground">
        <p className="text-xs font-semibold tracking-wide text-primary uppercase">In plain words</p>
        <p className="mt-1">
          For customers in <b>{place}</b> contacted by <b>{draft.channel}</b>, this{" "}
          <b>{draft.category || "compliance"}</b> rule will <b>{draft.action.toLowerCase()}</b> the message when it
          applies.
        </p>
      </div>

      <section>
        <Step
          number={1}
          title="What kind of rule is this?"
          hint="Pick the topic that best matches what you want to control."
        />
        {!catalog ? (
          <p className="text-[13px] text-muted-foreground">
            {catalogError ? "Rule topics could not be loaded." : "Loading categories…"}
          </p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {catalog.categories.map((category) => (
              <button
                key={category}
                type="button"
                aria-pressed={draft.category === category}
                onClick={() => chooseCategory(category)}
                className={cn(
                  "rounded-md border p-3 text-left transition",
                  draft.category === category ? "border-primary bg-primary/10" : "border-border hover:bg-surface",
                )}
              >
                <p className="text-sm font-medium text-foreground">{category}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {CATEGORY_HELP[category] ?? "Other compliance controls."}
                </p>
              </button>
            ))}
          </div>
        )}
      </section>

      <section>
        <Step
          number={2}
          title="Name it and choose where it applies"
          hint="Location and channel decide which customers this rule covers."
        />
        <div className="mb-3 grid gap-3 sm:grid-cols-2">
          <Field label="Rule name" hint="A short name your team will recognise">
            <TextInput value={draft.name} onChange={(name) => patch({ name })} />
          </Field>
          <Field label="Channel">
            <SelectInput
              value={draft.channel}
              options={withCurrent(catalog?.channels, draft.channel)}
              onChange={(channel) => patch({ channel })}
            />
          </Field>
        </div>
        <JurisdictionFields
          value={{ ...draft, timezone: "" }}
          countries={countries}
          onChange={({ timezone: _timezone, ...partial }) => patch({ ...partial, jurisdiction_type: "" })}
        />
      </section>

      <section>
        <Step
          number={3}
          title="What should happen?"
          hint="Choose what PayFlow does when this rule applies, then fill in the details."
        />
        <div className="sm:max-w-xs">
          <Field label="Action">
            <SelectInput
              value={draft.action}
              options={withCurrent(
                (catalog?.actions || []).filter((action) => draft.client_id == null || action !== "Allow"),
                draft.action,
              )}
              onChange={(action) => patch({ action })}
            />
          </Field>
        </div>
        <div className="mt-4 space-y-3">
          <RuleSettings
            key={draft.rule_type}
            settings={draft.settings}
            type={type}
            category={draft.category}
            onChange={patchSettings}
          />
        </div>
      </section>

      {/* Open by default: the reference and effective date are required before review. */}
      <details open className="rounded-lg border border-border p-4">
        <summary className="cursor-pointer text-sm font-medium text-foreground">
          Advanced settings{" "}
          <span className="font-normal text-muted-foreground">
            — conditions, legal references, enforcement, dates
          </span>
        </summary>
        <div className="mt-5 space-y-7">
          <div>
            <SectionHeading title="Details & references" />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Rule ID">
                <TextInput value={rule?.code || "Assigned when saved"} onChange={() => undefined} disabled />
              </Field>
              <Field label="Client scope" hint={savedId == null ? undefined : "Cannot be changed after the rule is created"}>
                <select
                  value={draft.client_id ?? ""}
                  disabled={savedId != null}
                  onChange={(event) =>
                    patch({ client_id: event.target.value ? Number(event.target.value) : null })
                  }
                  className={controlClass}
                >
                  <option value="">Global</option>
                  {draft.client_id != null && !clientOptions.some((item) => item.id === draft.client_id) ? (
                    <option value={draft.client_id}>Client {draft.client_id}</option>
                  ) : null}
                  {clientOptions.map((client) => (
                    <option key={client.id} value={client.id}>
                      {client.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Description">
                <TextInput value={draft.description} onChange={(description) => patch({ description })} />
              </Field>
              <Field label="Regulatory Reference" hint="Required before review">
                <TextInput
                  value={draft.legal_reference}
                  onChange={(legal_reference) => patch({ legal_reference })}
                />
              </Field>
              <Field label="Regulatory Source / URL">
                <TextInput
                  value={draft.source}
                  placeholder="Source requiring legal validation"
                  onChange={(source) => patch({ source: source.slice(0, 255) })}
                />
              </Field>
              <Field label="Regulatory authority">
                <TextInput
                  value={draft.regulatory_authority}
                  onChange={(value) => patch({ regulatory_authority: value.slice(0, 255) })}
                />
              </Field>
            </div>
          </div>

          <div>
            <RuleConditions draft={draft} catalog={catalog} place={place} patch={patch} />
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <Field label="Collector type" hint="Leave empty for any">
                <SelectInput
                  value={draft.collector_type}
                  options={["", ...withCurrent(catalog?.collector_types, draft.collector_type)]}
                  onChange={(collector_type) => patch({ collector_type })}
                />
              </Field>
              <Field label="Debt type" hint="Leave empty for any">
                <SelectInput
                  value={draft.debt_type}
                  options={["", ...withCurrent(catalog?.debt_types, draft.debt_type)]}
                  onChange={(debt_type) => patch({ debt_type })}
                />
              </Field>
            </div>
          </div>

          <div>
            <SectionHeading title="Enforcement & lifecycle" />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Enforcement">
                <SelectInput
                  value={draft.enforcement}
                  options={withCurrent(catalog?.enforcements, draft.enforcement)}
                  onChange={(enforcement) => patch({ enforcement })}
                />
              </Field>
              <Field label="Priority">
                <TextInput
                  value={draft.priority}
                  onChange={(value) => patch({ priority: value.replace(/\D/g, "").slice(0, 9) })}
                />
              </Field>
              <Field label="Override policy">
                <SelectInput
                  value={draft.override_policy}
                  options={withCurrent(catalog?.override_policies, draft.override_policy)}
                  onChange={(override_policy) => patch({ override_policy })}
                />
              </Field>
              <Field label="Effective From" hint="Required before review">
                <input
                  type="date"
                  value={draft.effective_from}
                  onChange={(event) => patch({ effective_from: event.target.value })}
                  className={controlClass}
                />
              </Field>
              <Field label="Effective Until">
                <input
                  type="date"
                  value={draft.effective_until}
                  onChange={(event) => patch({ effective_until: event.target.value })}
                  className={controlClass}
                />
              </Field>
            </div>
          </div>
        </div>
      </details>

      <Field
        label="Reason for change"
        hint={savedId == null ? "Optional for a new rule" : "Required — saved to the audit log"}
      >
        <TextArea value={draft.change_reason} rows={2} onChange={(change_reason) => patch({ change_reason })} />
      </Field>

      {error || catalogError ? (
        <p role="alert" className="text-sm text-destructive">
          {error || catalogError}
        </p>
      ) : null}

      {!disabled ? (
        <div className="flex flex-wrap gap-2">
          <Btn
            variant="primary"
            disabled={busy || !catalog}
            onClick={() => (active ? setConfirmSave(true) : void save(false))}
          >
            Save Compliance Rule
          </Btn>
          {canSubmit ? (
            <Btn disabled={busy || !catalog} onClick={() => void save(true)}>
              Submit for Review
            </Btn>
          ) : null}
        </div>
      ) : null}

      <Modal
        title="Save active rule?"
        description="Changes apply to associated clients and future collection activity."
        open={confirmSave}
        onClose={() => setConfirmSave(false)}
        footer={
          <div className="flex justify-end gap-2">
            <Btn onClick={() => setConfirmSave(false)}>Cancel</Btn>
            <Btn variant="primary" onClick={() => void save(false)}>
              Save changes
            </Btn>
          </div>
        }
      >
        <p className="text-[13px] text-muted-foreground">
          Confirm only if this update should remain in effect for every client covered by the rule.
        </p>
      </Modal>
    </fieldset>
  );
}
