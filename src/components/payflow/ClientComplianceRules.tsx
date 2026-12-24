import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ApiError } from "../../api/client";
import {
  getClientComplianceRules,
  previewActiveComplianceRules,
  updateClientComplianceRule,
} from "../../api/compliance";
import { usePayFlowAccess } from "../../context/PayFlowAccessContext";
import type { ClientComplianceChoice, ClientComplianceRule, ComplianceApiRule } from "../../types";
import { ComplianceNotice, complianceStatusTone } from "./compliance/compliance-common";
import { Btn, StatusPill } from "./lovable/payflow-ui";

interface ShownRule {
  id: number;
  code: string;
  name: string;
  category: string;
  enforcement: string;
  status: string;
  channel: string;
  place: string;
  enabled: boolean;
  savedEnabled: boolean;
  locked: boolean;
  inherited: boolean;
}

/** A rule that is not saved on a client yet (preview) starts switched on. */
function toShown(rule: ComplianceApiRule | ClientComplianceRule): ShownRule {
  const enabled = "enabled" in rule ? rule.enabled : true;
  return {
    id: rule.id,
    code: rule.code,
    name: rule.name,
    category: rule.category,
    enforcement: rule.enforcement,
    status: rule.status,
    channel: rule.channel || "All Channels",
    place: [rule.country, rule.state, rule.region, rule.city, rule.postal].filter(Boolean).join(" · "),
    enabled,
    savedEnabled: enabled,
    locked: rule.enforcement === "Mandatory" || ("locked" in rule && rule.locked),
    inherited: "inherited" in rule ? rule.inherited : rule.client_id == null,
  };
}

export function ClientComplianceRulesPanel({
  clientId,
  country,
  provinceState,
  city,
  postalCode,
  canEditOptional,
  canEditMandatory,
  persist,
  onSelectionChange,
}: {
  clientId?: number | null;
  country: string;
  provinceState: string;
  city: string;
  postalCode: string;
  canEditOptional: boolean;
  canEditMandatory: boolean;
  /** When true, Save writes each changed rule with POST .../compliance-rules/update. */
  persist?: boolean;
  onSelectionChange?: (selection: ClientComplianceChoice[]) => void;
}) {
  const [rules, setRules] = useState<ShownRule[]>([]);
  const { hasPermission } = usePayFlowAccess();
  /** Country, state, city and postal code the rules were matched with. */
  const [place, setPlace] = useState<(string | null | undefined)[]>([]);
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");

  const placeKey = [clientId ?? "", country, provinceState, city, postalCode].join("|");

  useEffect(() => {
    if (clientId == null && !country.trim()) {
      setRules([]);
      setPlace([]);
      setPreview(false);
      setMessage("Add a country on the client profile to identify applicable compliance rules.");
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    setNotice("");
    const load =
      clientId != null
        ? getClientComplianceRules(clientId).then((res) => {
            const where = res.jurisdiction;
            return {
              preview: false,
              place: [where?.country, where?.state, where?.city, where?.postal],
              message: res.jurisdiction_resolved
                ? res.message || ""
                : res.message || "This client has no country yet, so no jurisdiction rules are linked.",
              rules: (res.rules || []).map(toShown),
            };
          })
        : previewActiveComplianceRules(country, provinceState).then((rows) => ({
            preview: true,
            place: [country, provinceState, city, postalCode],
            message:
              "Preview of active rules for this country and state. Saving the client links the jurisdiction rules, including any you leave selected.",
            rules: rows.map(toShown),
          }));

    load
      .then((res) => {
        if (cancelled) return;
        setRules(res.rules);
        setPlace(res.place);
        setPreview(res.preview);
        setMessage(res.message);
      })
      .catch((err) => {
        if (cancelled) return;
        setRules([]);
        setError(err instanceof ApiError ? err.detail : "Failed to load applicable compliance rules.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [placeKey, clientId, country, provinceState, city, postalCode]);

  function emit(next: ShownRule[]) {
    onSelectionChange?.(
      next.filter((rule) => !rule.locked).map((rule) => ({ ruleId: rule.id, enabled: rule.enabled })),
    );
  }

  function toggle(rule: ShownRule) {
    if (rule.locked || (rule.enforcement === "Mandatory" && !canEditMandatory)) return;
    if (!rule.locked && !canEditOptional) return;
    const next = rules.map((item) => (item.id === rule.id ? { ...item, enabled: !item.enabled } : item));
    setRules(next);
    setNotice("");
    emit(next);
  }

  async function save() {
    if (clientId == null) return;
    const reasonText = reason.trim();
    const changed = rules.filter((rule) => !rule.locked && rule.enabled !== rule.savedEnabled);
    if (!changed.length) {
      setNotice("No compliance rule changes to save.");
      return;
    }
    if (!reasonText) {
      setError("A reason is required to change a client's compliance rules.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      for (const rule of changed) {
        await updateClientComplianceRule(clientId, {
          rule_id: rule.id,
          enabled: rule.enabled,
          reason: reasonText,
        });
      }
      const res = await getClientComplianceRules(clientId);
      const next = (res.rules || []).map(toShown);
      setRules(next);
      setReason("");
      setNotice("Compliance rule selections saved.");
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Could not save compliance rule selections.");
    } finally {
      setBusy(false);
    }
  }

  const selectedCount = rules.filter((rule) => rule.enabled).length;
  const dirty = rules.some((rule) => !rule.locked && rule.enabled !== rule.savedEnabled);

  const categories = [...new Set(rules.map((rule) => rule.category))];
  const canViewRules = hasPermission("view_rules");
  // In the client wizard, leaving the page would lose unsaved steps.
  const linkTarget = persist ? undefined : "_blank";

  return (
    <div className="space-y-4">
      <ComplianceNotice />
      {place.some(Boolean) ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs">
          <span className="font-semibold text-muted-foreground">Loaded location</span>
          {["Country", "State/Province", "City", "Postal"].map((name, index) => (
            <span key={name}>
              <span className="text-muted-foreground">{name}:</span>{" "}
              <span className="font-medium text-foreground">{place[index] || "—"}</span>
            </span>
          ))}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">
          Compliance Rules <span className="text-muted-foreground">· {selectedCount} selected</span>
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          {clientId != null && canViewRules ? (
            <Link to={`/payflow/compliance-rules?tab=effective&client_id=${clientId}`} target={linkTarget}>
              <Btn variant="ghost">View Effective Rules</Btn>
            </Link>
          ) : null}
          {clientId != null && canViewRules && hasPermission("modify_governance") ? (
            <Link to={`/payflow/compliance-rules/new?client_id=${clientId}`} target={linkTarget}>
              <Btn>+ Add Compliance Rule</Btn>
            </Link>
          ) : null}
          {persist && clientId != null && canEditOptional ? (
            <Btn variant="primary" onClick={() => void save()} disabled={busy || loading || !dirty}>
              Save rule selections
            </Btn>
          ) : null}
        </div>
      </div>
      {persist && dirty ? (
        <label className="block text-[13px] text-foreground">
          Reason for this change
          <textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={2}
            className="mt-1 w-full rounded-md border border-border bg-card px-3 py-2"
          />
        </label>
      ) : null}
      {loading ? <p className="text-[13px] text-muted-foreground">Loading applicable rules…</p> : null}
      {error ? <p className="text-[13px] text-destructive">{error}</p> : null}
      {notice ? <p className="text-[13px] text-success">{notice}</p> : null}
      {!loading && message ? <p className="text-[13px] text-muted-foreground">{message}</p> : null}
      {!loading && !error && !message && rules.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">
          {preview
            ? "No active compliance rules match this country and state."
            : "No rules match this jurisdiction. Legal validation is still required."}
        </p>
      ) : null}
      {loading
        ? null
        : categories.map((category) => (
            <div key={category} className="border-t border-border pt-3">
              <h4 className="mb-2 text-xs font-semibold text-muted-foreground">{category}</h4>
              {rules
                .filter((rule) => rule.category === category)
                .map((rule) => (
                  <div key={rule.id} className="border-b border-border/50 py-2 last:border-0">
                    <label className="flex items-start gap-3 py-2">
                      <input
                        type="checkbox"
                        className="mt-1 size-4 shrink-0 accent-[var(--color-primary)]"
                        checked={rule.enabled}
                        disabled={rule.locked || !canEditOptional}
                        aria-label={`Select ${rule.name}`}
                        onChange={() => toggle(rule)}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium text-foreground">{rule.name}</span>
                          <StatusPill>{rule.locked ? "Mandatory · locked" : rule.enforcement}</StatusPill>
                        </span>
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {[rule.code, rule.place, rule.channel].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill>
                        {rule.inherited ? "Inherited from Governance" : "Client Configuration"}
                      </StatusPill>
                      <StatusPill tone={complianceStatusTone(rule.status)}>{rule.status}</StatusPill>
                      {canViewRules ? (
                        <Link
                          to={`/payflow/compliance-rules/${rule.id}`}
                          target={linkTarget}
                          className="text-xs font-medium text-primary hover:underline"
                        >
                          View rule
                        </Link>
                      ) : null}
                    </div>
                  </div>
                ))}
            </div>
          ))}
      <p className="text-xs text-muted-foreground">
        Client-specific restrictions add to inherited protections. Recommended rules are selected by default and can
        be deselected. Mandatory legal protections stay locked.
        {canEditMandatory ? "" : " Optional rules can be changed with governance access."}
      </p>
    </div>
  );
}
