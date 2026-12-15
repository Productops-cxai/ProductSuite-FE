import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ApiError } from "../../api/client";
import {
  listComplianceAudit,
  type ComplianceAuditEntry,
} from "../../api/compliance";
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

function digits(value: string) {
  return value.replace(/\D/g, "");
}

function optionalId(value: string) {
  return value ? Number(value) : undefined;
}

function stamp(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

function jsonText(value: unknown) {
  if (value == null) return "—";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function IdFilter({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex h-9 w-full min-w-0 items-center gap-2 rounded-md border border-border bg-card px-2.5 shadow-subtle xl:w-auto">
      <span className="shrink-0 text-[11px] font-medium text-muted-foreground">{label}</span>
      <input
        inputMode="numeric"
        value={value}
        aria-label={label}
        placeholder="Any"
        onChange={(event) => onChange(digits(event.target.value))}
        className="w-24 min-w-0 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
      />
    </label>
  );
}

export function PayFlowComplianceAuditPage() {
  const { isOperationsAdmin } = usePayFlowAccess();
  const [searchParams] = useSearchParams();
  const initialRule = digits(searchParams.get("rule_id") || searchParams.get("ruleId") || "");
  const [query, setQuery] = useState("");
  const [entityType, setEntityType] = useState("");
  const [ruleId, setRuleId] = useState(initialRule);
  const [clientId, setClientId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [rows, setRows] = useState<ComplianceAuditEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(isOperationsAdmin);
  const [error, setError] = useState("");

  const filterKey = `${entityType}|${ruleId}|${clientId}|${accountId}`;
  const { offset, pageSize, goPrev, goNext } = useOffsetPagination(PAGE_SIZE, filterKey);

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
      rule_id: optionalId(ruleId),
      client_id: optionalId(clientId),
      account_id: optionalId(accountId),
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
        `${row.rule_name || ""} ${row.event || ""} ${row.by || ""}`.toLowerCase().includes(needle),
      )
    : rows;

  return (
    <>
      <PageHeader
        title="Compliance Audit Log"
        description={
          ruleId
            ? `History for rule ${ruleId}`
            : "Rule changes, historical versions and communication execution checks."
        }
      />
      <SearchInput
        value={query}
        onChange={setQuery}
        placeholder="Search compliance history"
        className="mb-4 max-w-sm"
      />
      <div className="mb-4 flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center">
        <FilterSelect
          label="Type"
          value={entityType}
          onChange={setEntityType}
          options={ENTITY_TYPES}
        />
        <IdFilter label="Rule" value={ruleId} onChange={setRuleId} />
        <IdFilter label="Client" value={clientId} onChange={setClientId} />
        <IdFilter label="Account" value={accountId} onChange={setAccountId} />
      </div>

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
          title={needle && rows.length > 0 ? "No audit entries match this search" : "No audit entries yet"}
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
                  {row.rule_name || row.entity_type || "—"}
                  <p className="text-xs text-muted-foreground">
                    {row.rule_id != null
                      ? String(row.rule_id)
                      : row.entity_id != null
                        ? `${row.entity_type || "Record"} ${row.entity_id}`
                        : ""}
                  </p>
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
                  <details>
                    <summary className="cursor-pointer text-xs text-primary">Compare versions</summary>
                    <div className="max-w-[300px] space-y-2 py-2">
                      <p className="text-xs font-semibold">Previous</p>
                      <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all text-[10px]">
                        {jsonText(row.before)}
                      </pre>
                      <p className="text-xs font-semibold">Updated</p>
                      <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all text-[10px]">
                        {jsonText(row.after)}
                      </pre>
                    </div>
                  </details>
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
