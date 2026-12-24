import { useEffect, useMemo, useState } from "react";
import { getClientComplianceRules } from "../../../api/compliance";
import { useClientPagedList } from "../../../hooks/useOffsetPagination";
import type { ClientComplianceRulesResponse } from "../../../types";
import { Pagination } from "../../ui/Pagination";
import { EmptyState } from "../lovable/payflow-ui";
import { apiMessage, ClientSelect, useComplianceClients } from "./compliance-common";
import {
  ComplianceRuleFilterBar,
  ComplianceRuleTable,
  NO_FILTERS,
  type ComplianceRuleFilters,
} from "./ComplianceRuleList";

const PAGE_SIZE = 10;

/** Rules that apply to one client: inherited from governance, plus the client's own. */
export function ComplianceEffectiveRules({
  clientId: requestedClient,
  onClientChange,
}: {
  clientId: number | null;
  onClientChange: (clientId: number) => void;
}) {
  const { clients, error: clientsError } = useComplianceClients();
  const clientId = requestedClient ?? clients?.[0]?.id ?? null;
  const [data, setData] = useState<ClientComplianceRulesResponse | null>(null);
  const [error, setError] = useState("");
  const [filters, setFilters] = useState<ComplianceRuleFilters>(NO_FILTERS);

  useEffect(() => {
    if (clientId == null) return;
    let cancelled = false;
    setData(null);
    setError("");
    getClientComplianceRules(clientId)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) setError(apiMessage(err, "Failed to load the client's rules."));
      });
    return () => {
      cancelled = true;
    };
  }, [clientId]);

  const switchedOff = (data?.rules || []).filter((rule) => !rule.enabled).length;
  const rows = useMemo(() => {
    const needle = filters.search.trim().toLowerCase();
    return (data?.rules || []).filter(
      (rule) =>
        rule.enabled &&
        `${rule.code} ${rule.name}`.toLowerCase().includes(needle) &&
        (!filters.country || rule.country === filters.country) &&
        (!filters.state || rule.state === filters.state) &&
        (!filters.channel || rule.channel === filters.channel || rule.channel === "All Channels") &&
        (!filters.category || rule.category === filters.category) &&
        (!filters.enforcement || rule.enforcement === filters.enforcement) &&
        (!filters.status || rule.status === filters.status),
    );
  }, [data, filters]);
  const paged = useClientPagedList(rows, PAGE_SIZE, `${clientId}|${JSON.stringify(filters)}`);

  const place = data?.jurisdiction;
  const placeText = data?.jurisdiction_resolved
    ? [place?.country, place?.state, place?.city, place?.postal].filter(Boolean).join(" → ")
    : data?.message || "This client has no country yet.";

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-xs font-medium text-foreground">
          Client
          <span className="w-60">
            <ClientSelect clients={clients || []} value={clientId} onChange={onClientChange} />
          </span>
        </label>
        {data ? (
          <span className="text-xs text-muted-foreground">
            {placeText} · All applicable mandatory protections remain enforced.
            {switchedOff
              ? ` ${switchedOff} optional ${switchedOff === 1 ? "rule is" : "rules are"} switched off for this client and not listed.`
              : ""}
          </span>
        ) : null}
      </div>
      <ComplianceRuleFilterBar value={filters} onChange={setFilters} />
      {clientsError || error ? (
        <p className="text-sm text-destructive">{clientsError || error}</p>
      ) : clients && clientId == null ? (
        <EmptyState title="No clients are available to you" />
      ) : !data ? (
        <p className="text-sm text-muted-foreground">Loading effective rules…</p>
      ) : rows.length === 0 ? (
        <EmptyState title="No compliance rules match" />
      ) : (
        <>
          <ComplianceRuleTable rules={paged.pageItems} />
          <Pagination
            total={paged.total}
            offset={paged.offset}
            pageSize={paged.pageSize}
            rowCount={paged.pageItems.length}
            onPrevious={paged.goPrev}
            onNext={paged.goNext}
          />
        </>
      )}
    </>
  );
}
