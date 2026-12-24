import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ApiError } from "../../api/client";
import {
  getPayflowDashboard,
  listPayflowAccounts,
  listPayflowComms,
  listPayflowReviews,
  listPayflowRules,
  listPayflowWorkflows,
  type PayflowCommListParams,
} from "../../api/payflow";
import { accountActionText } from "../../lib/adaptive-workflow";
import { dateRangeOrderError, resolveCommDateBounds } from "../../lib/comm-query";
import { displayedFrom, failoverCue } from "../../lib/sender-attribution";
import { portfolioIdsByName, subClientNames } from "../../lib/sub-clients";
import { ClientComplianceRulesPanel } from "./ClientComplianceRules";
import { CommDateRangeControls } from "./CommDateRangeControls";
import { CommunicationExportDialog } from "./CommunicationExportDialog";
import { MobileRecordCard, MobileRecordCards } from "../ui/MobileRecordCards";
import { Pagination } from "../ui/Pagination";
import { useIsMobile } from "../../hooks/useIsMobile";
import { useClientPagedList, useOffsetPagination, usePagePagination } from "../../hooks/useOffsetPagination";
import {
  Btn,
  DataTable,
  EmptyState,
  FilterBar,
  FilterMultiSelect,
  FilterSelect,
  KpiCard,
  Panel,
  SearchInput,
  StatusPill,
  Td,
  Tr,
  statusTone,
  type Tone,
} from "./lovable/payflow-ui";
import type {
  PayflowAccount,
  PayflowAccountsIntake,
  PayflowCommunication,
  PayflowDashboardResponse,
  PayflowPortfolio,
  PayflowReview,
  PayflowRule,
  PayflowStrategy,
} from "../../types";

const PAGE_SIZE = 10;
const ALL_SENDERS = "All Senders";

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value);
}

function strategyStatusTone(status: string): Tone {
  switch (status) {
    case "AI Proposed":
      return "ai";
    case "Under Review":
      return "warning";
    case "Approved":
      return "info";
    case "Active":
      return "success";
    case "Rejected":
      return "danger";
    default:
      return "neutral";
  }
}

function ruleStatusTone(status: string): Tone {
  if (status === "Active") return "success";
  if (status === "Draft") return "warning";
  return "neutral";
}

function reviewStatusTone(status: string): Tone {
  if (status === "Awaiting Review") return "warning";
  if (status === "Approved" || status === "Completed") return "success";
  if (status === "Rejected") return "danger";
  return "neutral";
}

const FUNNEL_DAYS = "30d";
/** Above this many accounts the balance is not added up in the browser. */
const MAX_ACCOUNTS_TO_SUM = 2000;

function kpiValue(data: PayflowDashboardResponse | null, id: string): number | null {
  const row = data?.kpis.find((k) => k.id === id);
  return row ? row.value : null;
}

function formatCount(value: number | null) {
  return value == null ? "—" : new Intl.NumberFormat("en-US").format(value);
}

function formatCompactCurrency(value: number | null) {
  if (value == null) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: value >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: value >= 10_000 ? 1 : 0,
  }).format(value);
}

/** Client detail → Overview. A figure the APIs do not give is left out, not guessed. */
export function ClientOverviewTab({
  clientId,
  clientName,
  portfolios,
}: {
  clientId: number;
  clientName: string;
  portfolios: PayflowPortfolio[];
}) {
  const [lifetime, setLifetime] = useState<PayflowDashboardResponse | null>(null);
  const [recent, setRecent] = useState<PayflowDashboardResponse | null>(null);
  const [intake, setIntake] = useState<PayflowAccountsIntake | null>(null);
  const [outstanding, setOutstanding] = useState<number | null>(null);
  const [flagged, setFlagged] = useState<number | null>(null);
  const [comms, setComms] = useState<PayflowCommunication[] | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLifetime(null);
    setRecent(null);
    setIntake(null);
    setOutstanding(null);
    setFlagged(null);
    setComms(null);

    // Each part loads on its own: a role may see some of these and not others.
    const accountsPart = listPayflowAccounts({ client_id: clientId, limit: 1 })
      .then(async (res) => {
        if (cancelled) return;
        setIntake(res.intake);
        const total = res.total ?? 0;
        const inPortfolios = portfolios.reduce((sum, p) => sum + (p.account_count || 0), 0);
        if (inPortfolios === total) {
          setOutstanding(portfolios.reduce((sum, p) => sum + (p.outstanding || 0), 0));
          return;
        }
        // Some accounts sit on the client itself, so the portfolio totals miss them.
        if (total > MAX_ACCOUNTS_TO_SUM) return;
        const all = await listPayflowAccounts({ client_id: clientId });
        if (cancelled) return;
        setOutstanding(all.accounts.reduce((sum, a) => sum + (a.outstanding_balance || 0), 0));
      })
      .catch(() => undefined);
    const flaggedPart = listPayflowAccounts({ client_id: clientId, human_review: "Yes", limit: 1 })
      .then((res) => {
        if (!cancelled) setFlagged(res.total ?? 0);
      })
      .catch(() => undefined);
    const lifetimePart = getPayflowDashboard({ client_id: clientId, date_range: "all" })
      .then((res) => {
        if (!cancelled) setLifetime(res);
      })
      .catch(() => undefined);
    const recentPart = getPayflowDashboard({ client_id: clientId, date_range: FUNNEL_DAYS })
      .then((res) => {
        if (!cancelled) setRecent(res);
      })
      .catch(() => undefined);
    const commsPart = listPayflowComms({ client_id: clientId, limit: 5 })
      .then((res) => {
        if (!cancelled) setComms(res.communications || []);
      })
      .catch(() => undefined);

    void Promise.all([accountsPart, flaggedPart, lifetimePart, recentPart, commsPart]).then(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [clientId, portfolios]);

  const accounts = kpiValue(lifetime, "accounts");
  const activeCases = kpiValue(lifetime, "active_cases");
  const recovered = kpiValue(lifetime, "recovered");
  const reviews = kpiValue(lifetime, "reviews");
  const recoveryRate =
    recovered != null && outstanding != null && recovered + outstanding > 0
      ? `${Math.round((recovered / (recovered + outstanding)) * 100)}%`
      : null;
  const hasFile = Boolean(intake && intake.files > 0);
  const funnel = (recent?.funnel || []).filter((s) => s.label !== "Payment Initiated");
  const funnelMax = Math.max(1, ...funnel.map((s) => s.value));
  const failedComms = recent?.attention.find((a) => a.id === "failed_comms")?.count ?? 0;
  const openExceptions = lifetime?.attention.find((a) => a.id === "open_exceptions")?.count ?? 0;
  const clientQuery = `client=${encodeURIComponent(clientName)}`;

  const summary: [string, string | null][] = [
    ["Accounts under collection", accounts == null ? null : formatCount(accounts)],
    ["Outstanding balance", outstanding == null ? null : formatCurrency(outstanding)],
    ["Amount recovered", recovered == null ? null : formatCurrency(recovered)],
    ["Recovery rate", recoveryRate],
    ["Accounts in human review", flagged == null ? null : formatCount(flagged)],
  ];
  const summaryRows = summary.filter((row): row is [string, string] => row[1] != null);

  const attention: { key: string; text: string; to?: string }[] = [];
  if (reviews) {
    attention.push({
      key: "reviews",
      text: `${reviews} human review${reviews === 1 ? "" : "s"} awaiting supervisor decision`,
      to: `/payflow/review?${clientQuery}&status=${encodeURIComponent("Awaiting Review")}`,
    });
  }
  if (failedComms) {
    attention.push({
      key: "failed",
      text: `${failedComms} failed communication${failedComms === 1 ? "" : "s"} in the last 30 days`,
      to: `/payflow/comms?${clientQuery}&status=Failed`,
    });
  }
  if (openExceptions) {
    // No link: the exceptions page has no client filter, so it would show other clients too.
    attention.push({
      key: "exceptions",
      text: `${openExceptions} open operational exception${openExceptions === 1 ? "" : "s"}`,
    });
  }

  if (loading) return <p className="text-sm text-muted-foreground">Loading overview…</p>;

  return (
    <>
      <Panel
        title="Latest Source File"
        description="Every figure on this page is based on the most recently received and assigned file"
        className="mb-5"
      >
        {intake && hasFile ? (
          <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <p className="text-eyebrow">File Received</p>
              <p className="text-[13px] font-semibold text-foreground">{intake.latest_received_at}</p>
            </div>
            <div>
              <p className="text-eyebrow">Assigned To Collections</p>
              <p className="text-[13px] font-semibold text-foreground">{intake.latest_assigned_at}</p>
            </div>
            <div>
              <p className="text-eyebrow">Accounts In This File</p>
              <p className="tabular text-[13px] font-semibold text-foreground">
                {formatCount(intake.accounts_in_files)}
              </p>
            </div>
          </div>
        ) : (
          <p className="text-[13px] text-muted-foreground">
            {intake
              ? "No account file has been received for this client yet."
              : "File details could not be loaded."}
          </p>
        )}
      </Panel>

      <div className="mb-5 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-5">
        <KpiCard label="Customer Accounts" value={formatCount(accounts)} />
        <KpiCard label="Active Cases" value={formatCount(activeCases)} />
        <KpiCard label="Outstanding" value={formatCompactCurrency(outstanding)} />
        <KpiCard label="Recovered" value={formatCompactCurrency(recovered)} />
        <KpiCard label="Human Reviews" value={formatCount(reviews)} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Collection Summary"
          description={
            intake && hasFile ? `Based on the file received ${intake.latest_received_at}` : undefined
          }
        >
          {summaryRows.length > 0 ? (
            <dl className="divide-y divide-border">
              {summaryRows.map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-4 py-2.5">
                  <dt className="text-[13px] text-muted-foreground">{label}</dt>
                  <dd className="tabular text-[13px] font-medium text-foreground">{value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-[13px] text-muted-foreground">Figures could not be loaded.</p>
          )}
        </Panel>

        <Panel title="Communication Performance" description="Last 30 days, this client only">
          {funnel.length > 0 ? (
            <div className="space-y-2.5">
              {funnel.map((stage, i) => {
                const prev = funnel[i - 1]?.value;
                return (
                  <div key={stage.label}>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-[13px] text-foreground">{stage.label}</span>
                      <span className="tabular text-[13px] font-medium">
                        {formatCount(stage.value)}
                        {prev ? (
                          <span className="ml-2 text-[11px] text-muted-foreground">
                            {((stage.value / prev) * 100).toFixed(1)}%
                          </span>
                        ) : null}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 rounded-full bg-secondary">
                      <div
                        className="h-full rounded-full bg-primary/70"
                        style={{ width: `${(stage.value / funnelMax) * 100}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-[13px] text-muted-foreground">Figures could not be loaded.</p>
          )}
        </Panel>

        <Panel title="Recent Operational Activity" bodyClassName="p-0">
          <ul className="divide-y divide-border">
            {!comms || comms.length === 0 ? (
              <li className="px-4 py-3 text-[13px] text-muted-foreground">
                {comms ? "No activity recorded yet." : "Activity could not be loaded."}
              </li>
            ) : (
              comms.map((c) => (
                <li key={c.id} className="flex items-start justify-between gap-3 px-4 py-3">
                  <Link to={`/payflow/comms/${c.id}`} className="text-[13px] hover:underline">
                    {`${c.purpose || "Message"} (${c.channel}) to ${c.customer_name || "customer"} · ${c.status}`}
                  </Link>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {[c.date_label, c.time_label].filter(Boolean).join(" · ")}
                  </span>
                </li>
              ))
            )}
          </ul>
        </Panel>

        <Panel title="Attention Required">
          <ul className="space-y-2">
            {attention.map((item) => (
              <li
                key={item.key}
                className="rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-[13px]"
              >
                {item.to ? (
                  <Link to={item.to} className="hover:underline">
                    {item.text}
                  </Link>
                ) : (
                  item.text
                )}
              </li>
            ))}
            {attention.length === 0 ? (
              <li className="text-[13px] text-muted-foreground">
                {lifetime && recent ? "Nothing requires attention." : "Figures could not be loaded."}
              </li>
            ) : null}
          </ul>
        </Panel>
      </div>
    </>
  );
}

export function ClientAccountsTab({
  clientId,
  clientName,
}: {
  clientId: number;
  clientName: string;
}) {
  const isMobile = useIsMobile();
  const [rows, setRows] = useState<PayflowAccount[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [status, setStatus] = useState("All Statuses");
  const [workflow, setWorkflow] = useState("All Workflows");
  const [review, setReview] = useState("All Accounts");
  const [statuses, setStatuses] = useState<string[]>([]);
  const [workflows, setWorkflows] = useState<string[]>([]);
  const [scopeId, setScopeId] = useState(clientId);
  if (scopeId !== clientId) {
    setScopeId(clientId);
    setQuery("");
    setDebouncedQuery("");
    setStatus("All Statuses");
    setWorkflow("All Workflows");
    setReview("All Accounts");
  }
  const filterKey = [clientId, debouncedQuery, status, workflow, review].join("|");
  const { offset, pageSize, goPrev, goNext } = useOffsetPagination(PAGE_SIZE, filterKey);
  const filtersActive =
    Boolean(debouncedQuery) ||
    status !== "All Statuses" ||
    workflow !== "All Workflows" ||
    review !== "All Accounts";

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => window.clearTimeout(t);
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    listPayflowAccounts({
      client_id: clientId,
      search: debouncedQuery || undefined,
      status: status !== "All Statuses" ? status : undefined,
      workflow: workflow !== "All Workflows" ? workflow : undefined,
      human_review:
        review === "Human Review Only" ? "Yes" : review === "No Human Review" ? "No" : undefined,
      limit: pageSize,
      offset,
    })
      .then((res) => {
        if (!cancelled) {
          setRows(res.accounts || []);
          setTotal(res.total ?? (res.accounts || []).length);
          setStatuses(res.statuses || []);
          setWorkflows(res.workflows || []);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.detail : "Failed to load accounts");
          setRows([]);
          setTotal(0);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [clientId, debouncedQuery, status, workflow, review, pageSize, offset]);

  return (
    <Panel
      title="Accounts"
      description={`Customer accounts belonging to ${clientName}. Each row is a customer being collected from, not a client.`}
      action={
        <Link
          to={`/payflow/cases?client=${encodeURIComponent(clientName)}`}
          className="text-[12.5px] font-semibold text-primary hover:underline"
        >
          Open Accounts / Cases
        </Link>
      }
    >
      <FilterBar className="mb-3">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Search customer or reference"
          className="w-full md:col-span-2 xl:w-60"
        />
        <FilterSelect
          label="Status"
          value={status}
          onChange={setStatus}
          options={["All Statuses", ...statuses]}
        />
        <FilterSelect
          label="Workflow"
          value={workflow}
          onChange={setWorkflow}
          options={["All Workflows", ...workflows]}
        />
        <FilterSelect
          label="Human Review"
          value={review}
          onChange={setReview}
          options={["All Accounts", "Human Review Only", "No Human Review"]}
        />
      </FilterBar>
      {error ? <p className="mb-3 text-sm text-destructive">{error}</p> : null}
      {loading ? <p className="text-sm text-muted-foreground">Loading accounts…</p> : null}
      {!loading && !error && total === 0 ? (
        filtersActive ? (
          <p className="text-sm text-muted-foreground">No accounts match these filters.</p>
        ) : (
          <EmptyState
            title="No accounts yet"
            description="Accounts appear here after the first account file for this client."
          />
        )
      ) : null}
      {!loading && rows.length > 0 ? (
        <>
          {isMobile ? (
            <MobileRecordCards>
              {rows.map((a) => (
                <MobileRecordCard
                  key={a.id}
                  to={`/payflow/cases/${a.id}`}
                  title={a.customer_name}
                  subtitle={a.account_reference}
                  badges={
                    <StatusPill tone={statusTone(a.collection_status)}>
                      {a.collection_status}
                    </StatusPill>
                  }
                  meta={
                    <div className="flex flex-wrap gap-x-3 gap-y-1">
                      <span>{formatCurrency(a.outstanding_balance)}</span>
                      <span>{a.current_workflow || "—"}</span>
                      {a.human_review ? <span>Human review</span> : null}
                    </div>
                  }
                />
              ))}
            </MobileRecordCards>
          ) : (
            <DataTable
              minWidth={1180}
              head={[
                "Customer",
                "Account Reference",
                "Outstanding",
                "Status",
                "Workflow",
                "Last Action",
                "Next Action",
                "Human Review",
              ]}
            >
              {rows.map((a) => (
                <Tr key={a.id}>
                  <Td>
                    <Link
                      to={`/payflow/cases/${a.id}`}
                      className="font-medium text-foreground hover:underline"
                    >
                      {a.customer_name}
                    </Link>
                  </Td>
                  <Td className="tabular text-muted-foreground">{a.account_reference}</Td>
                  <Td className="tabular font-medium">
                    {formatCurrency(a.outstanding_balance)}
                  </Td>
                  <Td>
                    <StatusPill tone={statusTone(a.collection_status)}>
                      {a.collection_status}
                    </StatusPill>
                  </Td>
                  <Td className="text-muted-foreground">{a.current_workflow || "—"}</Td>
                  <Td className="text-muted-foreground">{accountActionText(a.last_action)}</Td>
                  <Td className="text-muted-foreground">{accountActionText(a.next_action)}</Td>
                  <Td>
                    {a.human_review ? (
                      <StatusPill tone="danger">Pending</StatusPill>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </Td>
                </Tr>
              ))}
            </DataTable>
          )}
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
      ) : null}
    </Panel>
  );
}

export function ClientWorkflowsTab({
  clientId,
  clientName,
}: {
  clientId: number;
  clientName: string;
}) {
  const [rows, setRows] = useState<PayflowStrategy[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const { pageItems, total, offset, pageSize, goPrev, goNext } = useClientPagedList(
    rows,
    PAGE_SIZE,
    clientId,
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    listPayflowWorkflows({ client_id: clientId })
      .then((res) => {
        if (!cancelled) setRows(res.strategies || []);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.detail : "Failed to load workflows");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [clientId]);

  return (
    <Panel
      title="Workflows"
      description={`Global workflows in use by ${clientName} and ${clientName}-specific workflows`}
      action={
        <Link
          to={`/payflow/workflows?client=${encodeURIComponent(clientName)}`}
          className="text-[12.5px] font-semibold text-primary hover:underline">
          All workflows
        </Link>
      }
    >
      {error ? <p className="mb-3 text-sm text-destructive">{error}</p> : null}
      {loading ? <p className="text-sm text-muted-foreground">Loading workflows…</p> : null}
      {!loading && !error && rows.length === 0 ? (
        <EmptyState
          title="No workflows yet"
          description="AI-proposed and human-created strategies for this client will show here."
        />
      ) : null}
      {!loading && pageItems.length > 0 ? (
        <>
          <ul className="space-y-2">
            {pageItems.map((s) => (
              <li key={s.id}>
                <Link
                  to={`/payflow/workflows/${s.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/80 bg-card px-4 py-3 transition-colors hover:border-primary/40"
                >
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-foreground">{s.name}</p>
                    <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                      {s.portfolio_name || "Client-level"} · {s.origin} · v{s.version}
                    </p>
                  </div>
                  <StatusPill tone={strategyStatusTone(s.status)} dot>
                    {s.status}
                  </StatusPill>
                </Link>
              </li>
            ))}
          </ul>
          <Pagination
            total={total}
            offset={offset}
            pageSize={pageSize}
            rowCount={pageItems.length}
            onPrevious={goPrev}
            onNext={goNext}
          />
        </>
      ) : null}
    </Panel>
  );
}

export function ClientCommunicationsTab({
  clientId,
  clientName,
  portfolios,
}: {
  clientId: number;
  clientName: string;
  portfolios: { id: number; name: string }[];
}) {
  const isMobile = useIsMobile();
  const [rows, setRows] = useState<PayflowCommunication[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [pendingFrom, setPendingFrom] = useState("");
  const [pendingTo, setPendingTo] = useState("");
  const [appliedFrom, setAppliedFrom] = useState("");
  const [appliedTo, setAppliedTo] = useState("");
  const [dateError, setDateError] = useState("");
  const [subClients, setSubClients] = useState<string[]>([]);
  const [senders, setSenders] = useState<string[]>([]);
  const [sender, setSender] = useState(ALL_SENDERS);
  const [exportOpen, setExportOpen] = useState(false);
  const [scopeId, setScopeId] = useState(clientId);
  if (scopeId !== clientId) {
    setScopeId(clientId);
    setQuery("");
    setDebouncedQuery("");
    setPendingFrom("");
    setPendingTo("");
    setAppliedFrom("");
    setAppliedTo("");
    setDateError("");
    setSubClients([]);
    setSender(ALL_SENDERS);
    setExportOpen(false);
  }

  const filterKey = [clientId, debouncedQuery, appliedFrom, appliedTo, subClients.join(","), sender].join("|");
  const { offset, pageSize, goPrev, goNext } = useOffsetPagination(PAGE_SIZE, filterKey);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => window.clearTimeout(t);
  }, [query]);

  const portfolioIds = useMemo(
    () => portfolioIdsByName(portfolios, subClients),
    [portfolios, subClients],
  );

  const dateBounds = useMemo(
    () => resolveCommDateBounds({}, appliedFrom, appliedTo),
    [appliedFrom, appliedTo],
  );

  const listFilters = useMemo<PayflowCommListParams>(
    () => ({
      client_id: clientId,
      portfolio_ids: portfolioIds,
      sender_email: sender !== ALL_SENDERS ? sender : undefined,
      search: debouncedQuery || undefined,
      date_from: dateBounds.date_from,
      date_to: dateBounds.date_to,
    }),
    [clientId, portfolioIds, sender, debouncedQuery, dateBounds.date_from, dateBounds.date_to],
  );

  useEffect(() => {
    let cancelled = false;
    if (dateBounds.error) {
      setLoading(false);
      setError(dateBounds.error);
      setRows([]);
      setTotal(0);
      return;
    }
    setLoading(true);
    setError("");
    listPayflowComms({ ...listFilters, limit: pageSize, offset })
      .then((res) => {
        if (!cancelled) {
          setRows(res.communications || []);
          setSenders(res.senders || []);
          setTotal(res.total ?? (res.communications || []).length);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.detail : "Failed to load communications");
          setRows([]);
          setTotal(0);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [listFilters, dateBounds.error, pageSize, offset]);

  const rangeDirty = pendingFrom !== appliedFrom || pendingTo !== appliedTo;
  const rangeActive = Boolean(appliedFrom || appliedTo);
  const filtersActive = Boolean(debouncedQuery || appliedFrom || appliedTo || portfolioIds.length > 0 || sender !== ALL_SENDERS);

  function applyRange() {
    const message = dateRangeOrderError(pendingFrom, pendingTo);
    if (message) {
      setDateError(message);
      return;
    }
    setDateError("");
    setAppliedFrom(pendingFrom);
    setAppliedTo(pendingTo);
  }

  function resetRange() {
    setPendingFrom("");
    setPendingTo("");
    setAppliedFrom("");
    setAppliedTo("");
    setDateError("");
  }

  return (
    <Panel
      title="Communications"
      description={`Customer communications sent for ${clientName} accounts`}
      action={
        <Link
          to={`/payflow/comms?client=${encodeURIComponent(clientName)}`}
          className="text-[12.5px] font-semibold text-primary hover:underline"
        >
          Full communication log
        </Link>
      }
    >
      <FilterBar className="mb-3">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Search customer, email or account"
          className="w-full md:col-span-2 xl:w-72"
        />
        <CommDateRangeControls
          from={pendingFrom}
          to={pendingTo}
          onFrom={(value) => {
            setPendingFrom(value);
            setDateError("");
          }}
          onTo={(value) => {
            setPendingTo(value);
            setDateError("");
          }}
          showApply={rangeDirty}
          showReset={rangeDirty || rangeActive}
          onApply={applyRange}
          onReset={resetRange}
        />
        {portfolios.length > 0 ? (
          <FilterMultiSelect
            label="Sub-Client"
            allLabel="All Sub-Clients"
            selected={subClients}
            onChange={setSubClients}
            options={subClientNames(portfolios)}
          />
        ) : null}
        {senders.length > 0 || sender !== ALL_SENDERS ? (
          <FilterSelect
            label="Sender"
            value={sender}
            onChange={setSender}
            options={[ALL_SENDERS, ...senders]}
          />
        ) : null}
        <span
          className="inline-flex xl:ml-auto"
          title={
            loading
              ? "Loading communications"
              : total === 0
                ? "No communications match the current filters"
                : "Generate an export of this client's retained emails"
          }
        >
          <Btn
            variant="primary"
            disabled={loading || total === 0 || Boolean(dateBounds.error)}
            onClick={() => setExportOpen(true)}
          >
            Generate Exportable View
          </Btn>
        </span>
      </FilterBar>

      {dateError ? <p className="mb-3 text-sm text-destructive">{dateError}</p> : null}
      {!dateError && !loading ? (
        <p className="mb-3 text-[12px] text-muted-foreground">
          {`${total} communication${total === 1 ? "" : "s"} match the current filters. Records older than this client's retention period are excluded.`}
        </p>
      ) : null}
      {error ? <p className="mb-3 text-sm text-destructive">{error}</p> : null}
      {loading ? <p className="text-sm text-muted-foreground">Loading communications…</p> : null}
      {!loading && !error && rows.length === 0 ? (
        <EmptyState
          title={filtersActive ? "No communications match these filters" : "No communications yet"}
          description={
            filtersActive
              ? "No retained communications match the selected filters. Adjust the filters or check the client's retention period."
              : "Outbound reminders and payment links for this client will appear here."
          }
        />
      ) : null}
      {!loading && !error && rows.length > 0 ? (
        <>
          {isMobile ? (
            <MobileRecordCards>
              {rows.map((c) => (
                <MobileRecordCard
                  key={c.id}
                  to={`/payflow/comms/${c.id}`}
                  title={c.customer_name || "—"}
                  subtitle={[c.recipient, c.channel, displayedFrom(c).email, c.purpose].filter(Boolean).join(" · ")}
                  badges={<StatusPill>{c.status}</StatusPill>}
                  meta={
                    [c.portfolio_name, c.account_reference, c.date_label, c.time_label]
                      .filter(Boolean)
                      .join(" · ") || "—"
                  }
                />
              ))}
            </MobileRecordCards>
          ) : (
            <DataTable
              minWidth={1100}
              head={["Customer", "Recipient", "From Email", "Account", "Portfolio", "Subject", "Status", "When", ""]}
            >
              {rows.map((c) => (
                <Tr key={c.id}>
                  <Td className="font-medium">{c.customer_name || "—"}</Td>
                  <Td className="text-muted-foreground">{c.recipient || "—"}</Td>
                  <Td>
                    <div className="space-y-1">
                      <p>{c.channel === "Email" ? displayedFrom(c).email || "—" : "—"}</p>
                      {failoverCue(c).active ? <StatusPill tone="warning">Sent via failover</StatusPill> : null}
                    </div>
                  </Td>
                  <Td className="tabular text-muted-foreground">
                    {c.account_reference || c.case_reference || "—"}
                  </Td>
                  <Td className="text-muted-foreground">{c.portfolio_name || "—"}</Td>
                  <Td className="text-muted-foreground">{c.subject || c.purpose}</Td>
                  <Td>
                    <StatusPill>{c.status}</StatusPill>
                  </Td>
                  <Td className="text-muted-foreground">
                    {[c.date_label, c.time_label].filter(Boolean).join(" · ") || "—"}
                  </Td>
                  <Td>
                    <Link
                      to={`/payflow/comms/${c.id}`}
                      className="text-[12.5px] font-semibold text-primary hover:underline"
                    >
                      View
                    </Link>
                  </Td>
                </Tr>
              ))}
            </DataTable>
          )}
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
      ) : null}
      <CommunicationExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        filters={listFilters}
        searchLabel={debouncedQuery || undefined}
      />
    </Panel>
  );
}

export function ClientRulesTab({
  clientId,
  clientName,
  country,
  provinceState,
  city,
  postalCode,
  canEditOptional,
  canEditMandatory,
}: {
  clientId: number;
  clientName: string;
  country: string;
  provinceState: string;
  city: string;
  postalCode: string;
  canEditOptional: boolean;
  canEditMandatory: boolean;
}) {
  const isMobile = useIsMobile();
  const [rows, setRows] = useState<PayflowRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const { pageItems, total, offset, pageSize, goPrev, goNext } = useClientPagedList(
    rows,
    PAGE_SIZE,
    clientId,
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    listPayflowRules({ client_id: clientId })
      .then((res) => {
        if (!cancelled) {
          setRows(res.rules || []);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.detail : "Failed to load rules");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [clientId, clientName]);

  return (
    <div className="space-y-5">
      <Panel
        title="Compliance rules"
        description="Jurisdiction rules for this client. Optional selections are saved with the client and newly applicable rules are marked."
      >
        <ClientComplianceRulesPanel
          clientId={clientId}
          country={country}
          provinceState={provinceState}
          city={city}
          postalCode={postalCode}
          canEditOptional={canEditOptional}
          canEditMandatory={canEditMandatory}
          persist
        />
      </Panel>
      <Panel
        title="Rules"
        description={`Client rules for ${clientName}, plus system rules assigned in AI & Governance`}
        action={
          <Link to="/payflow/rules" className="text-[12.5px] font-semibold text-primary hover:underline">
            All rules
          </Link>
        }
      >
      {error ? <p className="mb-3 text-sm text-destructive">{error}</p> : null}
      {loading ? <p className="text-sm text-muted-foreground">Loading rules…</p> : null}
      {!loading && !error && rows.length === 0 ? (
        <EmptyState
          title="No rules yet"
          description="Rules that govern collection behaviour for this client will show here."
        />
      ) : null}
      {!loading && pageItems.length > 0 ? (
        <>
          {isMobile ? (
            <MobileRecordCards>
              {pageItems.map((r) => (
                <MobileRecordCard
                  key={r.id}
                  to={`/payflow/rules/${r.id}`}
                  title={r.name}
                  subtitle={`${r.rule_type} · ${r.category}`}
                  badges={
                    <StatusPill tone={ruleStatusTone(r.status)}>{r.status}</StatusPill>
                  }
                />
              ))}
            </MobileRecordCards>
          ) : (
            <DataTable minWidth={780} head={["Rule", "Type", "Category", "Status", ""]}>
              {pageItems.map((r) => (
                <Tr key={r.id}>
                  <Td className="font-medium">{r.name}</Td>
                  <Td className="text-muted-foreground">{r.rule_type}</Td>
                  <Td className="text-muted-foreground">{r.category}</Td>
                  <Td>
                    <StatusPill tone={ruleStatusTone(r.status)}>{r.status}</StatusPill>
                  </Td>
                  <Td>
                    <Link
                      to={`/payflow/rules/${r.id}`}
                      className="text-[12.5px] font-semibold text-primary hover:underline"
                    >
                      View
                    </Link>
                  </Td>
                </Tr>
              ))}
            </DataTable>
          )}
          <Pagination
            total={total}
            offset={offset}
            pageSize={pageSize}
            rowCount={pageItems.length}
            onPrevious={goPrev}
            onNext={goNext}
          />
        </>
      ) : null}
      </Panel>
    </div>
  );
}

export function ClientReviewsTab({
  clientId,
  clientName,
}: {
  clientId: number;
  clientName: string;
}) {
  const isMobile = useIsMobile();
  const [rows, setRows] = useState<PayflowReview[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const { page, pageSize, goPrev, goNext } = usePagePagination(PAGE_SIZE, clientId);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    listPayflowReviews({ client_id: clientId, page, page_size: pageSize })
      .then((res) => {
        if (!cancelled) {
          setRows(res.reviews || []);
          setTotal(res.total ?? (res.reviews || []).length);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.detail : "Failed to load reviews");
          setRows([]);
          setTotal(0);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [clientId, page, pageSize]);

  return (
    <Panel
      title="Human Reviews"
      description={`Exceptions from ${clientName} awaiting a supervisor decision`}
      action={
        <Link
          to={`/payflow/review?client=${encodeURIComponent(clientName)}`}
          className="text-[12.5px] font-semibold text-primary hover:underline">
          Open review queue
        </Link>
      }
    >
      {error ? <p className="mb-3 text-sm text-destructive">{error}</p> : null}
      {loading ? <p className="text-sm text-muted-foreground">Loading reviews…</p> : null}
      {!loading && !error && total === 0 ? (
        <EmptyState
          title="No reviews for this client"
          description="Human review exceptions raised for this client will appear here."
        />
      ) : null}
      {!loading && rows.length > 0 ? (
        <>
          {isMobile ? (
            <MobileRecordCards>
              {rows.map((r) => (
                <MobileRecordCard
                  key={r.id}
                  to={`/payflow/review/${r.id}`}
                  title={r.customer_name}
                  subtitle={r.reason}
                  badges={
                    <>
                      <StatusPill tone={r.priority === "High" ? "danger" : "neutral"}>
                        {r.priority}
                      </StatusPill>
                      <StatusPill tone={reviewStatusTone(r.status)}>{r.status}</StatusPill>
                    </>
                  }
                  meta={r.waiting_label || "—"}
                />
              ))}
            </MobileRecordCards>
          ) : (
            <DataTable
              minWidth={860}
              head={["Customer", "Reason", "Priority", "Status", "Waiting", ""]}
            >
              {rows.map((r) => (
                <Tr key={r.id}>
                  <Td className="font-medium">{r.customer_name}</Td>
                  <Td className="text-muted-foreground">{r.reason}</Td>
                  <Td>
                    <StatusPill tone={r.priority === "High" ? "danger" : "neutral"}>
                      {r.priority}
                    </StatusPill>
                  </Td>
                  <Td>
                    <StatusPill tone={reviewStatusTone(r.status)}>{r.status}</StatusPill>
                  </Td>
                  <Td className="text-muted-foreground">{r.waiting_label || "—"}</Td>
                  <Td>
                    <Link
                      to={`/payflow/review/${r.id}`}
                      className="text-[12.5px] font-semibold text-primary hover:underline"
                    >
                      Review
                    </Link>
                  </Td>
                </Tr>
              ))}
            </DataTable>
          )}
          <Pagination
            mode="page"
            total={total}
            page={page}
            pageSize={pageSize}
            rowCount={rows.length}
            onPrevious={goPrev}
            onNext={goNext}
            disabled={loading}
          />
        </>
      ) : null}
    </Panel>
  );
}
