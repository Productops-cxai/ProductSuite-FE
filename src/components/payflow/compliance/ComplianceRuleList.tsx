import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { duplicateComplianceRule, getComplianceJurisdictions } from "../../../api/compliance";
import { usePayFlowAccess } from "../../../context/PayFlowAccessContext";
import { useIsMobile } from "../../../hooks/useIsMobile";
import type { ClientComplianceRule, ComplianceApiRule } from "../../../types";
import { MobileRecordCard, MobileRecordCards } from "../../ui/MobileRecordCards";
import { DataTable, FilterSelect, SearchInput, StatusPill, Td, Tr } from "../lovable/payflow-ui";
import { apiMessage, complianceStatusTone, useComplianceCatalog } from "./compliance-common";

export const NO_FILTERS = {
  search: "",
  country: "",
  state: "",
  channel: "",
  category: "",
  enforcement: "",
  status: "",
};
export type ComplianceRuleFilters = typeof NO_FILTERS;

function withAll(label: string, values: string[] = []) {
  return [{ value: "", label }, ...values.map((value) => ({ value, label: value }))];
}

export function ComplianceRuleFilterBar({
  value,
  onChange,
}: {
  value: ComplianceRuleFilters;
  onChange: (next: ComplianceRuleFilters) => void;
}) {
  const { catalog, countries } = useComplianceCatalog();
  const [states, setStates] = useState<Record<string, string[]>>({});
  const patch = (partial: Partial<ComplianceRuleFilters>) => onChange({ ...value, ...partial });

  useEffect(() => {
    let cancelled = false;
    for (const country of catalog?.countries || []) {
      getComplianceJurisdictions(country.name)
        .then((res) => {
          if (cancelled) return;
          setStates((current) => ({ ...current, [country.name]: (res.states || []).map((item) => item.name) }));
        })
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [catalog]);

  const regions = value.country ? states[value.country] : countries.flatMap((name) => states[name] || []);
  return (
    <div className="mb-4 flex flex-col gap-2 md:flex-row md:flex-wrap [&>*]:md:!w-auto">
      <SearchInput
        value={value.search}
        onChange={(search) => patch({ search })}
        placeholder="Search compliance rules"
        className="md:min-w-[240px]"
      />
      <FilterSelect
        label="Country"
        value={value.country}
        onChange={(country) => patch({ country, state: "" })}
        options={withAll("All Countries", countries)}
      />
      <FilterSelect
        label="Region"
        value={value.state}
        onChange={(state) => patch({ state })}
        options={withAll("All Regions", regions)}
      />
      <FilterSelect
        label="Channel"
        value={value.channel}
        onChange={(channel) => patch({ channel })}
        options={withAll(
          "All Channels",
          (catalog?.channels || []).filter((item) => item !== "All Channels"),
        )}
      />
      <FilterSelect
        label="Category"
        value={value.category}
        onChange={(category) => patch({ category })}
        options={withAll("All Categories", catalog?.categories)}
      />
      <FilterSelect
        label="Enforcement"
        value={value.enforcement}
        onChange={(enforcement) => patch({ enforcement })}
        options={withAll("All Types", catalog?.enforcements)}
      />
      <FilterSelect
        label="Status"
        value={value.status}
        onChange={(status) => patch({ status })}
        options={withAll("All Statuses", catalog?.statuses)}
      />
    </div>
  );
}

function InForcePill({ rule }: { rule: ComplianceApiRule | ClientComplianceRule }) {
  if (!("in_force" in rule)) return null;
  return <StatusPill tone={rule.in_force ? "success" : "neutral"}>{rule.in_force ? "In force" : "Not in force"}</StatusPill>;
}

function RuleActions({ rule, includeView }: { rule: ComplianceApiRule; includeView: boolean }) {
  const navigate = useNavigate();
  const { hasPermission, isOperationsAdmin } = usePayFlowAccess();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canChange = hasPermission("modify_governance");
  const canEdit = canChange && rule.status !== "Archived" && (rule.status !== "Active" || isOperationsAdmin);

  async function duplicate() {
    setBusy(true);
    setError("");
    try {
      const copy = await duplicateComplianceRule(rule.id);
      navigate(`/payflow/compliance-rules/${copy.id}`);
    } catch (err) {
      setError(apiMessage(err, "The rule could not be duplicated."));
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        {includeView ? (
          <Link to={`/payflow/compliance-rules/${rule.id}`} className="text-primary hover:underline">
            {canEdit ? "View / Edit" : "View"}
          </Link>
        ) : null}
        {canChange ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void duplicate()}
            className="font-medium text-muted-foreground hover:text-primary disabled:opacity-50"
          >
            Duplicate
          </button>
        ) : null}
        {/* The audit log is for Operations Admin; everyone else sees the rule's own history. */}
        <Link
          to={
            isOperationsAdmin
              ? `/payflow/compliance-audit?rule_id=${rule.id}`
              : `/payflow/compliance-rules/${rule.id}?tab=audit`
          }
          className="text-primary hover:underline"
        >
          History
        </Link>
      </div>
      {error ? <p className="mt-1 max-w-[220px] text-xs whitespace-normal text-destructive">{error}</p> : null}
    </div>
  );
}

function ruleOrigin(rule: ComplianceApiRule) {
  return rule.client_id == null ? "Inherited from Governance" : "Client Configuration";
}

/** The rules table. Rows from a client's effective rules also show whether each is in force. */
export function ComplianceRuleTable({ rules }: { rules: (ComplianceApiRule | ClientComplianceRule)[] }) {
  const isMobile = useIsMobile();
  if (isMobile) {
    return (
      <MobileRecordCards>
        {rules.map((rule) => (
          <MobileRecordCard
            key={rule.id}
            to={`/payflow/compliance-rules/${rule.id}`}
            title={rule.name}
            subtitle={`${rule.code} · ${rule.category}`}
            badges={
              <>
                <StatusPill tone={complianceStatusTone(rule.status)}>{rule.status}</StatusPill>
                <InForcePill rule={rule} />
              </>
            }
            meta={
              <p>
                {ruleOrigin(rule)} · {rule.country} · {rule.state || rule.region || "All"} · {rule.channel}
              </p>
            }
            footer={<RuleActions rule={rule} includeView={false} />}
          />
        ))}
      </MobileRecordCards>
    );
  }
  return (
    <DataTable
      minWidth={1450}
      head={[
        "Rule ID",
        "Rule Name",
        "Category",
        "Country",
        "Region / State",
        "Postal Code",
        "Channel",
        "Enforcement",
        "Status",
        "Effective Date",
        "Actions",
      ]}
    >
      {rules.map((rule) => (
        <Tr key={rule.id}>
          <Td className="text-xs text-muted-foreground">{rule.code}</Td>
          <Td className="w-[240px] max-w-[280px] min-w-[240px] whitespace-normal">
            <Link
              to={`/payflow/compliance-rules/${rule.id}`}
              className="font-semibold text-primary hover:underline"
            >
              {rule.name}
            </Link>
            <p className="mt-1 text-xs text-muted-foreground">{ruleOrigin(rule)}</p>
          </Td>
          <Td className="max-w-[140px] whitespace-normal">{rule.category}</Td>
          <Td>{rule.country}</Td>
          <Td className="max-w-[180px] whitespace-normal">
            {[rule.state, rule.region, rule.city].filter(Boolean).join(" · ") || "All"}
          </Td>
          <Td>{rule.postal || "Any"}</Td>
          <Td>{rule.channel}</Td>
          <Td>
            <StatusPill tone={rule.enforcement === "Mandatory" ? "info" : "neutral"}>{rule.enforcement}</StatusPill>
          </Td>
          <Td>
            <div className="flex flex-col items-start gap-1">
              <StatusPill tone={complianceStatusTone(rule.status)}>{rule.status}</StatusPill>
              <InForcePill rule={rule} />
            </div>
          </Td>
          <Td>{rule.effective_from || "—"}</Td>
          <Td>
            <RuleActions rule={rule} includeView />
          </Td>
        </Tr>
      ))}
    </DataTable>
  );
}
