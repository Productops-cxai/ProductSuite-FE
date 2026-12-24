import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { listComplianceRules } from "../../api/compliance";
import { apiMessage, ComplianceNotice } from "../../components/payflow/compliance/compliance-common";
import { ComplianceEffectiveRules } from "../../components/payflow/compliance/ComplianceEffectiveRules";
import { ComplianceHolidays } from "../../components/payflow/compliance/ComplianceHolidays";
import {
  ComplianceRuleFilterBar,
  ComplianceRuleTable,
  NO_FILTERS,
  type ComplianceRuleFilters,
} from "../../components/payflow/compliance/ComplianceRuleList";
import { ComplianceTesting } from "../../components/payflow/compliance/ComplianceTesting";
import {
  Btn,
  EmptyState,
  KpiCard,
  KpiGrid,
  PageHeader,
  StatusPill,
  TabBar,
} from "../../components/payflow/lovable/payflow-ui";
import { Pagination } from "../../components/ui/Pagination";
import { usePayFlowAccess } from "../../context/PayFlowAccessContext";
import type { ComplianceApiRule, ComplianceRulesSummary } from "../../types";

const PAGE_SIZE = 10;
const TABS = ["Rules", "Effective Rules", "Rule Testing", "Holiday Calendar"] as const;
type Tab = (typeof TABS)[number];
/** `?tab=` value of each tab. */
const TAB_KEYS: Record<Tab, string> = {
  Rules: "rules",
  "Effective Rules": "effective",
  "Rule Testing": "testing",
  "Holiday Calendar": "holidays",
};

export function PayFlowComplianceRulesPage() {
  const { hasPermission } = usePayFlowAccess();
  const [searchParams, setSearchParams] = useSearchParams();
  const [summary, setSummary] = useState<ComplianceRulesSummary | null>(null);

  const clientId = Number(searchParams.get("client_id")) || null;
  const tab =
    TABS.find((item) => TAB_KEYS[item] === searchParams.get("tab")) ?? (clientId ? "Effective Rules" : "Rules");

  function open(next: Tab, client: number | null) {
    const params = new URLSearchParams({ tab: TAB_KEYS[next] });
    if (client) params.set("client_id", String(client));
    setSearchParams(params, { replace: true });
  }

  useEffect(() => {
    let cancelled = false;
    listComplianceRules({ limit: 1 })
      .then((res) => {
        if (!cancelled) setSummary(res.summary ?? null);
      })
      .catch(() => {
        if (!cancelled) setSummary(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const kpis = [
    ["Total Compliance Rules", summary?.total],
    ["Active Rules", summary?.active],
    ["Countries / Regions Covered", summary?.regions_covered],
    ["Rules Requiring Review", summary?.requiring_review],
    ["Clients Affected", summary?.clients_affected],
  ] as const;

  return (
    <>
      <PageHeader
        title="Compliance Rules"
        description="Jurisdictional protections, separate from System and Client operational rules."
        actions={
          hasPermission("modify_governance") ? (
            <Link to="/payflow/compliance-rules/new">
              <Btn variant="primary">+ Add Compliance Rule</Btn>
            </Link>
          ) : (
            <StatusPill>Read-only access</StatusPill>
          )
        }
      />
      <ComplianceNotice />
      <KpiGrid columns={5} className="mb-6 max-sm:[&>*:last-child]:col-span-2">
        {kpis.map(([label, value]) => (
          <KpiCard key={label} label={label} value={value == null ? "—" : String(value)} />
        ))}
      </KpiGrid>
      <TabBar tabs={TABS} active={tab} onChange={(next) => open(next, clientId)} />
      {tab === "Rules" ? <RulesTab /> : null}
      {tab === "Effective Rules" ? (
        <ComplianceEffectiveRules clientId={clientId} onClientChange={(next) => open("Effective Rules", next)} />
      ) : null}
      {tab === "Rule Testing" ? <ComplianceTesting clientId={clientId} /> : null}
      {tab === "Holiday Calendar" ? <ComplianceHolidays /> : null}
    </>
  );
}

function RulesTab() {
  const [rules, setRules] = useState<ComplianceApiRule[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filters, setFilters] = useState<ComplianceRuleFilters>(NO_FILTERS);
  const [query, setQuery] = useState({ filters: NO_FILTERS, offset: 0 });

  // One request once typing stops; a changed filter goes back to the first page.
  useEffect(() => {
    const timer = window.setTimeout(
      () => setQuery((current) => (current.filters === filters ? current : { filters, offset: 0 })),
      250,
    );
    return () => window.clearTimeout(timer);
  }, [filters]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    listComplianceRules({ ...query.filters, limit: PAGE_SIZE, offset: query.offset })
      .then((res) => {
        if (cancelled) return;
        setRules(res.rules || []);
        setTotal(res.total || 0);
      })
      .catch((err) => {
        if (cancelled) return;
        setRules([]);
        setTotal(0);
        setError(apiMessage(err, "Failed to load compliance rules."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [query]);

  const move = (delta: number) =>
    setQuery((current) => ({ ...current, offset: Math.max(0, current.offset + delta) }));

  return (
    <>
      <ComplianceRuleFilterBar value={filters} onChange={setFilters} />
      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : loading && rules.length === 0 ? (
        <p className="text-sm text-muted-foreground">Loading compliance rules…</p>
      ) : rules.length === 0 ? (
        <EmptyState title="No compliance rules match" />
      ) : (
        <>
          <ComplianceRuleTable rules={rules} />
          <Pagination
            total={total}
            offset={query.offset}
            pageSize={PAGE_SIZE}
            rowCount={rules.length}
            onPrevious={() => move(-PAGE_SIZE)}
            onNext={() => move(PAGE_SIZE)}
            disabled={loading}
          />
        </>
      )}
    </>
  );
}
