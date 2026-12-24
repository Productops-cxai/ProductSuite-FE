import { useEffect, useState } from "react";
import { evaluateCompliance, getClientComplianceRules } from "../../../api/compliance";
import type { ComplianceEvaluation, ComplianceEvaluationMatch, ComplianceLocation } from "../../../types/compliance";
import {
  Btn,
  Field,
  SelectInput,
  StatusPill,
  TextInput,
  ToggleRow,
  type Tone,
} from "../lovable/payflow-ui";
import {
  apiMessage,
  ClientSelect,
  JurisdictionFields,
  useComplianceCatalog,
  useComplianceClients,
} from "./compliance-common";

const HOUR_MS = 3_600_000;
const EMPTY_LOCATION: ComplianceLocation = {
  country: "",
  state: "",
  region: "",
  city: "",
  postal: "",
  timezone: "",
};

const DECISIONS: Record<ComplianceEvaluation["decision"], { label: string; tone: Tone }> = {
  ALLOW: { label: "Allowed", tone: "success" },
  BLOCK: { label: "Blocked", tone: "danger" },
  RESCHEDULE: { label: "Reschedule", tone: "warning" },
  REVIEW_REQUIRED: { label: "Review Required", tone: "warning" },
};

const NUMBERS = [
  ["attempts", "Previous attempts in rolling period", "Last 7 days, including today"],
  ["attemptsDaily", "Previous attempts today", undefined],
  ["attemptsMonthly", "Previous attempts this month", "Last 30 days, including the ones above"],
  ["balance", "Outstanding Balance", undefined],
  ["daysPastDue", "Days Past Due", undefined],
] as const;

const TOGGLES = [
  ["consent", "Recorded channel consent"],
  ["optedOut", "Customer opted out of this channel"],
  ["senderIdentified", "Sender identified"],
  ["unsubscribeInstructions", "Unsubscribe instructions included"],
  ["templateApproved", "Template approved"],
  ["replyEnabled", "Customer reply handling enabled"],
] as const;

function initialInput() {
  return {
    channel: "Email",
    type: "Collection",
    at: new Date().toISOString().slice(0, 16),
    attempts: "0",
    attemptsDaily: "0",
    attemptsMonthly: "0",
    balance: "0",
    daysPastDue: "0",
    language: "English",
    consentDate: "",
    messageText: "",
    lastContactAt: "",
    consent: true,
    optedOut: false,
    senderIdentified: true,
    unsubscribeInstructions: true,
    templateApproved: true,
    replyEnabled: true,
    flags: [] as string[],
  };
}
type TestInput = ReturnType<typeof initialInput>;

/**
 * The server counts dated contacts, the form asks for totals. Place the contacts inside the
 * day, week and month before the proposed time so each rolling count matches what was typed.
 */
function contactHistory(input: TestInput) {
  const at = new Date(`${input.at}:00Z`).getTime();
  const daily = Number(input.attemptsDaily) || 0;
  const weekly = Math.max(daily, Number(input.attempts) || 0);
  const monthly = Math.max(weekly, Number(input.attemptsMonthly) || 0);
  const placed = (count: number, hoursBefore: number) =>
    Array.from({ length: count }, () => ({
      at: new Date(at - hoursBefore * HOUR_MS).toISOString(),
      channel: input.channel,
    }));
  return [...placed(daily, 1), ...placed(weekly - daily, 3 * 24), ...placed(monthly - weekly, 15 * 24)];
}

function MatchList({ items }: { items: ComplianceEvaluationMatch[] }) {
  return (
    <>
      {items.map((item) => (
        <div key={`${item.rule_code}-${item.reason_code}`} className="border-l-2 border-warning pl-3 text-xs">
          <p className="font-semibold text-foreground">
            {item.rule_code} · {item.name}
          </p>
          <p className="mt-1 text-muted-foreground">{item.explanation}</p>
          <p className="mt-1 text-muted-foreground">
            {item.layer} · {item.action}
          </p>
        </div>
      ))}
    </>
  );
}

function Result({ value }: { value: ComplianceEvaluation }) {
  const decision = DECISIONS[value.decision];
  return (
    <div className="space-y-3 border-t border-border pt-4" role="status">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">Evaluation result</h3>
        <StatusPill tone={decision?.tone ?? "neutral"}>{decision?.label ?? value.decision}</StatusPill>
      </div>
      <p className="text-xs text-muted-foreground">{value.evaluated.length} applicable compliance rules evaluated</p>
      <MatchList items={value.matches} />
      {value.matches.length === 0 ? <p className="text-sm text-success">No restrictions triggered.</p> : null}
      {value.warnings.length ? (
        <>
          <h4 className="text-xs font-semibold text-foreground">Advisory warnings</h4>
          <MatchList items={value.warnings} />
        </>
      ) : null}
      {value.next_permitted_at ? (
        <p className="text-sm font-medium text-foreground">
          Next eligible window: {new Date(value.next_permitted_at).toLocaleString()}{" "}
          <span className="text-xs text-muted-foreground">(your display time)</span>
        </p>
      ) : value.decision === "RESCHEDULE" ? (
        <p className="text-xs text-warning-foreground">
          No eligible window found within 14 days. Human review required.
        </p>
      ) : null}
    </div>
  );
}

export function ComplianceTesting({ clientId: requestedClient }: { clientId: number | null }) {
  const { catalog, countries } = useComplianceCatalog();
  const { clients, error: clientsError } = useComplianceClients();
  const [picked, setPicked] = useState<number | null>(requestedClient);
  const clientId = picked ?? clients?.[0]?.id ?? null;
  const [location, setLocation] = useState<ComplianceLocation>(EMPTY_LOCATION);
  const [input, setInput] = useState<TestInput>(initialInput);
  const [result, setResult] = useState<ComplianceEvaluation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const patch = (partial: Partial<TestInput>) => {
    setInput((current) => ({ ...current, ...partial }));
    setResult(null);
  };

  // Start from the client's own location. It can be changed below.
  useEffect(() => {
    if (clientId == null) return;
    let cancelled = false;
    setResult(null);
    getClientComplianceRules(clientId)
      .then(({ jurisdiction }) => {
        if (cancelled) return;
        setLocation({
          ...EMPTY_LOCATION,
          country: jurisdiction?.country || "",
          state: jurisdiction?.state || "",
          city: jurisdiction?.city || "",
          postal: jurisdiction?.postal || "",
        });
      })
      .catch(() => {
        if (!cancelled) setLocation(EMPTY_LOCATION);
      });
    return () => {
      cancelled = true;
    };
  }, [clientId]);

  async function run() {
    if (clientId == null) return;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      setResult(
        await evaluateCompliance({
          client_id: clientId,
          channel: input.channel,
          activity: input.type,
          at: `${input.at}:00Z`,
          jurisdiction: location,
          consent: input.consent,
          opted_out: input.optedOut,
          flags: input.flags,
          contact_history: contactHistory(input),
          last_contact_at: input.lastContactAt ? `${input.lastContactAt}:00Z` : undefined,
          consent_date: input.consentDate ? `${input.consentDate}T00:00:00Z` : undefined,
          message_text: input.messageText || undefined,
          language: input.language,
          balance: Number(input.balance) || 0,
          days_past_due: Math.trunc(Number(input.daysPastDue) || 0),
          sender_identified: input.senderIdentified,
          unsubscribe_instructions: input.unsubscribeInstructions,
          template_approved: input.templateApproved,
          reply_enabled: input.replyEnabled,
          record: true,
        }),
      );
    } catch (err) {
      setError(apiMessage(err, "The rules could not be evaluated."));
    } finally {
      setBusy(false);
    }
  }

  if (clientsError) return <p className="text-sm text-destructive">{clientsError}</p>;
  if (!clients) return <p className="text-sm text-muted-foreground">Loading clients…</p>;

  return (
    <fieldset disabled={busy} className="min-w-0 space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Client">
          <ClientSelect clients={clients} value={clientId} onChange={setPicked} />
        </Field>
        <Field label="Communication Channel">
          <SelectInput
            value={input.channel}
            options={(catalog?.channels || [input.channel]).filter((item) => item !== "All Channels")}
            onChange={(channel) => patch({ channel })}
          />
        </Field>
      </div>
      <JurisdictionFields
        value={location}
        countries={countries}
        showTimezone
        onChange={(partial) => {
          setLocation((current) => ({ ...current, ...partial }));
          setResult(null);
        }}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Communication Type">
          <SelectInput
            value={input.type}
            options={["Collection", "Transactional", "Promotional", "Manual", "Automated"]}
            onChange={(type) => patch({ type })}
          />
        </Field>
        <Field label="Proposed Date and Time (UTC)">
          <TextInput type="datetime-local" value={input.at} onChange={(at) => patch({ at })} />
        </Field>
        {NUMBERS.map(([key, label, hint]) => (
          <Field key={key} label={label} hint={hint}>
            <TextInput
              value={input[key]}
              onChange={(value) =>
                patch({ [key]: value.replace(key === "balance" ? /[^\d.]/g : /\D/g, "").slice(0, key.startsWith("attempts") ? 3 : 12) })
              }
            />
          </Field>
        ))}
        <Field label="Language">
          <SelectInput
            value={input.language}
            options={["English", "French", "Spanish"]}
            onChange={(language) => patch({ language })}
          />
        </Field>
        <Field label="Consent capture date (UTC)">
          <TextInput type="date" value={input.consentDate} onChange={(consentDate) => patch({ consentDate })} />
        </Field>
        <Field label="Proposed message content">
          <TextInput value={input.messageText} onChange={(messageText) => patch({ messageText })} />
        </Field>
        <Field label="Last contact date and time (UTC)">
          <TextInput
            type="datetime-local"
            value={input.lastContactAt}
            onChange={(lastContactAt) => patch({ lastContactAt })}
          />
        </Field>
      </div>
      <div className="grid gap-x-6 sm:grid-cols-2">
        {TOGGLES.map(([key, label]) => (
          <ToggleRow key={key} label={label} checked={input[key]} onChange={(value) => patch({ [key]: value })} />
        ))}
      </div>
      <details className="border-t border-border pt-3">
        <summary className="cursor-pointer text-sm font-semibold text-foreground">
          Restricted customer circumstances
        </summary>
        <div className="mt-2 grid gap-x-6 sm:grid-cols-2">
          {(catalog?.account_flags || []).map((flag) => (
            <ToggleRow
              key={flag}
              label={flag}
              checked={input.flags.includes(flag)}
              onChange={(on) =>
                patch({ flags: on ? [...input.flags, flag] : input.flags.filter((item) => item !== flag) })
              }
            />
          ))}
        </div>
      </details>
      <Btn
        variant="primary"
        disabled={busy || clientId == null || !input.at || !location.country}
        onClick={() => void run()}
      >
        {busy ? "Evaluating…" : "Evaluate Rules"}
      </Btn>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {result ? <Result value={result} /> : null}
    </fieldset>
  );
}
