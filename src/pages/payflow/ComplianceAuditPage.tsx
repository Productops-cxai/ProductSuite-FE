import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ApiError } from "../../api/client";
import {
  getComplianceRule,
  listComplianceAudit,
  listComplianceRules,
  type ComplianceAuditEntry,
} from "../../api/compliance";
import { listPayflowAccounts, listPayflowClients } from "../../api/payflow";
import { CompareVersions } from "../../components/payflow/compliance/compliance-common";
import { LookupFilter, type LookupOption } from "../../components/payflow/compliance/LookupFilter";
import {
  DataTable,
  EmptyState,
  FilterSelect,
  PageHeader,
  SearchInput,
  StatusPill,
  Td,
  Tr,
} from "../../components/payflow/lovable/payflow-ui";
import { Pagination } from "../../components/ui/Pagination";
import { usePayFlowAccess } from "../../context/PayFlowAccessContext";
import { useOffsetPagination } from "../../hooks/useOffsetPagination";

const PAGE_SIZE = 50;

const ENTITY_TYPES = [
  { value: "", label: "All types" },
  { value: "rule", label: "Rule" },
  { value: "holiday", label: "Holiday" },
  { value: "client_mapping", label: "Client mapping" },
  { value: "evaluation", label: "Evaluation" },
  { value: "account_profile", label: "Account profile" },
  { value: "override", label: "Override" },
];

function findRules(search: string): Promise<LookupOption[]> {
  return listComplianceRules({ search, sort: "name", order: "asc", limit: 20 }).then((res) =>
    res.rules.map((rule) => ({ id: rule.id, label: `${rule.code} · ${rule.name}` })),
  );
}

function findClients(search: string): Promise<LookupOption[]> {
  const needle = search.toLowerCase();
  return listPayflowClients().then((res) =>
    res.clients
      .filter((client) => `${client.name} ${client.code}`.toLowerCase().includes(needle))
      .map((client) => ({ id: client.id, label: client.name })),
  );
}

function findAccounts(search: string): Promise<LookupOption[]> {
  return listPayflowAccounts({ search, limit: 20 }).then((res) =>
    res.accounts.map((account) => ({ id: account.id, label: account.account_reference })),
  );
}

/** Rule entries carry the rule itself, so its code can be shown instead of the id. */
function recordLabel(row: ComplianceAuditEntry) {
  if (row.rule_id != null) {
    const record = (row.after ?? row.before) as { code?: unknown } | null;
    return typeof record?.code === "string" ? record.code : `Rule ${row.rule_id}`;
  }
  return ENTITY_TYPES.find((item) => item.value && item.value === row.entity_type)?.label ?? row.entity_type ?? "";
}

function stamp(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

export function PayFlowComplianceAuditPage() {
  const { isOperationsAdmin } = usePayFlowAccess();
  const [searchParams] = useSearchParams();
  const initialRule = Number(searchParams.get("rule_id") || searchParams.get("ruleId")) || null;
  const [query, setQuery] = useState("");
  const [entityType, setEntityType] = useState("");
  const [rule, setRule] = useState<LookupOption | null>(
    initialRule ? { id: initialRule, label: `Rule ${initialRule}` } : null,
  );
  const [client, setClient] = useState<LookupOption | null>(null);
  const [account, setAccount] = useState<LookupOption | null>(null);
  const [rows, setRows] = useState<ComplianceAuditEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(isOperationsAdmin);
  const [error, setError] = useState("");

  const ruleId = rule?.id;
  const clientId = client?.id;
  const accountId = account?.id;
  const filterKey = `${entityType}|${ruleId}|${clientId}|${accountId}`;
  const { offset, pageSize, goPrev, goNext } = useOffsetPagination(PAGE_SIZE, filterKey);

  // Opened from a link with only the rule's id: show its code and name.
  useEffect(() => {
    if (!initialRule || !isOperationsAdmin) return;
    let cancelled = false;
    getComplianceRule(initialRule)
      .then((found) => {
        if (cancelled) return;
        setRule((current) =>
          current?.id === found.id ? { id: found.id, label: `${found.code} · ${found.name}` } : current,
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [initialRule, isOperationsAdmin]);

  useEffect(() => {
    if (!isOperationsAdmin) {
      setRows([]);
      setTotal(0);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    listComplianceAudit({
      entity_type: entityType || undefined,
      rule_id: ruleId,
      client_id: clientId,
      account_id: accountId,
      limit: pageSize,
      offset,
    })
      .then((res) => {
        if (cancelled) return;
        setRows(res.audit || []);
        setTotal(res.total ?? 0);
      })
      .catch((err) => {
        if (cancelled) return;
        setRows([]);
        setTotal(0);
        setError(err instanceof ApiError ? err.detail : "Failed to load the compliance audit log.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOperationsAdmin, entityType, ruleId, clientId, accountId, pageSize, offset]);

  const needle = query.trim().toLowerCase();
  const visible = needle
    ? rows.filter((row) =>
        [recordLabel(row), row.rule_name, row.client_name, row.account_reference, row.event, row.by, row.reason]
          .join(" ")
          .toLowerCase()
          .includes(needle),
      )
    : rows;

  return (
    <>
      <PageHeader
        title="Compliance Audit Log"
        description={
          rule
            ? `History for ${rule.label}`
            : "Rule changes, historical versions and communication execution checks."
        }
      />
      {isOperationsAdmin ? (
        <div className="mb-4 flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center [&>*]:md:!w-auto">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="Search compliance history"
            className="md:min-w-[280px]"
          />
          <FilterSelect label="Type" value={entityType} onChange={setEntityType} options={ENTITY_TYPES} />
          <LookupFilter
            label="Rule"
            placeholder="Find by rule name or ID"
            value={rule}
            load={findRules}
            onChange={setRule}
          />
          <LookupFilter
            label="Client"
            placeholder="Find by client name"
            value={client}
            load={findClients}
            onChange={setClient}
          />
          <LookupFilter
            label="Account"
            placeholder="Find by account number"
            value={account}
            load={findAccounts}
            onChange={setAccount}
          />
        </div>
      ) : null}

      {!isOperationsAdmin ? (
        <EmptyState title="Audit history is restricted to Operations Admin" />
      ) : error ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-[13px] text-destructive">
          {error}
        </p>
      ) : loading && rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Loading compliance history…</p>
      ) : visible.length === 0 ? (
        <EmptyState
          title={needle && rows.length > 0 ? "No entries on this page match the search" : "No audit entries yet"}
        />
      ) : (
        <>
          <DataTable
            minWidth={1000}
            head={["Timestamp", "Rule / Communication", "Event", "User", "Reason", "Approval", "Values"]}
          >
            {visible.map((row) => (
              <Tr key={row.id}>
                <Td className="text-xs">{stamp(row.at)}</Td>
                <Td className="max-w-[230px] whitespace-normal">
                  {row.rule_name || "—"}
                  <p className="text-xs text-muted-foreground">{recordLabel(row)}</p>
                  {row.client_name || row.account_reference ? (
                    <p className="text-xs text-muted-foreground">
                      {[row.client_name, row.account_reference && `Account ${row.account_reference}`]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  ) : null}
                </Td>
                <Td className="max-w-[180px] whitespace-normal">{row.event || "—"}</Td>
                <Td>{row.by || "—"}</Td>
                <Td className="min-w-[220px] max-w-[320px] whitespace-normal text-xs">
                  {row.reason || "—"}
                </Td>
                <Td>
                  <StatusPill>{row.approval || "—"}</StatusPill>
                </Td>
                <Td>
                  <CompareVersions before={row.before} after={row.after} />
                </Td>
              </Tr>
            ))}
          </DataTable>
          <Pagination
            total={total}
            offset={offset}
            pageSize={pageSize}
            rowCount={rows.length}
            onPrevious={goPrev}
            onNext={goNext}
            disabled={loading}
          />
        </>
      )}
    </>
  );
}
