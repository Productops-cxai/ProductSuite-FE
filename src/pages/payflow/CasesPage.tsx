import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ApiError } from "../../api/client";
import {
  listPayflowAccounts,
  listPayflowClientPortfolios,
  listPayflowClients,
} from "../../api/payflow";
import {
  Btn,
  DataTable,
  FilterBar,
  FilterMultiSelect,
  FilterSelect,
  PageHeader,
  SearchInput,
  StatusPill,
  Td,
  statusTone,
} from "../../components/payflow/lovable/payflow-ui";
import { MobileRecordCard, MobileRecordCards } from "../../components/ui/MobileRecordCards";
import { Pagination } from "../../components/ui/Pagination";
import { usePayFlowAccess } from "../../context/PayFlowAccessContext";
import { useIsMobile } from "../../hooks/useIsMobile";
import { useOffsetPagination } from "../../hooks/useOffsetPagination";
import { accountActionText } from "../../lib/adaptive-workflow";
import { portfolioIdsByName, subClientNames } from "../../lib/sub-clients";
import type {
  PayflowAccount,
  PayflowAccountsIntake,
  PayflowClient,
  PayflowPortfolio,
} from "../../types";

const PAGE_SIZE = 10;

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value);
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("en-US").format(value);
}

function formatStamp(value?: string | null) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function PayFlowCasesPage() {
  const { hasPermission } = usePayFlowAccess();
  const canImport = hasPermission("import_accounts");
  const isMobile = useIsMobile();
  const [searchParams] = useSearchParams();
  const [accounts, setAccounts] = useState<PayflowAccount[]>([]);
  const [total, setTotal] = useState(0);
  const [clients, setClients] = useState<PayflowClient[]>([]);
  const [clientsReady, setClientsReady] = useState(false);
  const [portfolios, setPortfolios] = useState<PayflowPortfolio[]>([]);
  const [statuses, setStatuses] = useState<string[]>([]);
  const [workflows, setWorkflows] = useState<string[]>([]);
  const [intake, setIntake] = useState<PayflowAccountsIntake>({
    files: 0,
    latest_received_at: "—",
    latest_assigned_at: "—",
    accounts_in_files: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [clientFilter, setClientFilter] = useState(searchParams.get("client") || "All Clients");
  const [subClients, setSubClients] = useState<string[]>([]);
  const [status, setStatus] = useState(searchParams.get("status") || "All Statuses");
  const [workflow, setWorkflow] = useState(searchParams.get("workflow") || "All Workflows");
  const [humanReview, setHumanReview] = useState(() => {
    const raw = searchParams.get("human_review");
    return raw === "Yes" || raw === "No" ? raw : "All";
  });

  const filterKey = [
    debouncedSearch,
    clientFilter,
    subClients.join(","),
    status,
    workflow,
    humanReview,
  ].join("|");
  const { offset, pageSize, goPrev, goNext } = useOffsetPagination(PAGE_SIZE, filterKey);

  // Follow the link that was opened; a filter changed by hand stays until the link changes.
  const urlStatus = searchParams.get("status");
  const urlClient = searchParams.get("client");
  const urlWorkflow = searchParams.get("workflow");
  const urlReview = searchParams.get("human_review");
  useEffect(() => {
    setStatus(urlStatus || "All Statuses");
    setClientFilter(urlClient || "All Clients");
    setWorkflow(urlWorkflow || "All Workflows");
    setHumanReview(urlReview === "Yes" || urlReview === "No" ? urlReview : "All");
    setSubClients((current) => (current.length > 0 ? [] : current));
  }, [urlStatus, urlClient, urlWorkflow, urlReview]);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    listPayflowClients({})
      .then((clientRes) => {
        if (!cancelled) setClients(clientRes.clients || []);
      })
      .catch(() => {
        /* filters still work without names */
      })
      .finally(() => {
        if (!cancelled) setClientsReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedClientId = useMemo(() => {
    if (clientFilter === "All Clients") return undefined;
    return clients.find((c) => c.name === clientFilter)?.id;
  }, [clientFilter, clients]);

  useEffect(() => {
    let cancelled = false;
    if (selectedClientId == null) {
      setPortfolios([]);
      return;
    }
    listPayflowClientPortfolios(selectedClientId)
      .then((res) => {
        if (!cancelled) setPortfolios(res.portfolios || []);
      })
      .catch(() => {
        if (!cancelled) setPortfolios([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedClientId]);

  const waitingForClient = clientFilter !== "All Clients" && !clientsReady;
  const clientUnknown =
    clientFilter !== "All Clients" && clientsReady && selectedClientId == null;

  const portfolioIds = useMemo(
    () => portfolioIdsByName(portfolios, subClients),
    [portfolios, subClients],
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    // A client named in the link needs the client list first to become an id;
    // without this the table would show every client's accounts for a moment.
    if (waitingForClient) return;
    if (clientUnknown) {
      setAccounts([]);
      setTotal(0);
      setLoading(false);
      return;
    }
    listPayflowAccounts({
      client_id: selectedClientId,
      portfolio_ids: portfolioIds,
      status: status !== "All Statuses" ? status : undefined,
      workflow: workflow !== "All Workflows" ? workflow : undefined,
      human_review: humanReview !== "All" ? humanReview : undefined,
      search: debouncedSearch || undefined,
      limit: pageSize,
      offset,
    })
      .then((accountRes) => {
        if (cancelled) return;
        setAccounts(accountRes.accounts || []);
        setTotal(accountRes.total ?? (accountRes.accounts || []).length);
        setIntake(accountRes.intake);
        setStatuses(accountRes.statuses || []);
        setWorkflows(accountRes.workflows || []);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.detail : "Failed to load accounts");
          setAccounts([]);
          setTotal(0);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    waitingForClient,
    clientUnknown,
    selectedClientId,
    portfolioIds,
    status,
    workflow,
    humanReview,
    debouncedSearch,
    pageSize,
    offset,
  ]);

  const filtersActive =
    Boolean(debouncedSearch) ||
    clientFilter !== "All Clients" ||
    status !== "All Statuses" ||
    workflow !== "All Workflows" ||
    humanReview !== "All";

  return (
    <>
      <PageHeader
        title="Accounts / Cases"
        description="Customer accounts under collection across all clients in your access scope."
        actions={
          canImport ? (
            <div className="flex flex-wrap items-center gap-2">
              <Link to="/payflow/imports?type=account">
                <Btn variant="ghost">Import History</Btn>
              </Link>
              <Link to="/payflow/cases/import">
                <Btn variant="primary">Upload Daily File</Btn>
              </Link>
            </div>
          ) : undefined
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border border-border bg-card px-4 py-3">
        <div>
          <p className="text-eyebrow">File Received</p>
          <p className="text-[13px] font-semibold text-foreground">{intake.latest_received_at}</p>
        </div>
        <div>
          <p className="text-eyebrow">Assigned To Collections</p>
          <p className="text-[13px] font-semibold text-foreground">{intake.latest_assigned_at}</p>
        </div>
        <div>
          <p className="text-eyebrow">Accounts In Current File</p>
          <p className="tabular text-[13px] font-semibold text-foreground">
            {formatNumber(intake.accounts_in_files)}
          </p>
        </div>
        <p className="text-[11.5px] text-muted-foreground">
          Figures below reflect the most recently received source-system file
          {intake.files > 1 ? `s (${intake.files} clients)` : ""}.
        </p>
      </div>

      <FilterBar>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search account ID or customer"
          className="w-full md:col-span-2 xl:w-64"
        />
        <FilterSelect
          label="Client"
          value={clientFilter}
          onChange={(v) => {
            setClientFilter(v);
            setSubClients([]);
          }}
          options={["All Clients", ...clients.map((c) => c.name)]}
        />
        {selectedClientId != null ? (
          <FilterMultiSelect
            label="Sub-Client"
            allLabel="All Sub-Clients"
            selected={subClients}
            onChange={setSubClients}
            options={subClientNames(portfolios)}
          />
        ) : null}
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
          value={humanReview}
          onChange={setHumanReview}
          options={["All", "Yes", "No"]}
        />
      </FilterBar>

      {error ? <p className="mb-3 text-sm text-destructive">{error}</p> : null}
      {loading ? <p className="text-sm text-muted-foreground">Loading accounts…</p> : null}

      {!loading && !error && total === 0 ? (
        <p className="text-sm text-muted-foreground">
          {filtersActive
            ? "No accounts match these filters."
            : "No accounts yet. Upload a file to create them."}
        </p>
      ) : null}

      {!loading && !error && accounts.length > 0 ? (
        <>
          {isMobile ? (
            <MobileRecordCards>
              {accounts.map((a) => (
                <MobileRecordCard
                  key={a.id}
                  to={`/payflow/cases/${a.id}`}
                  title={a.customer_name}
                  subtitle={`${a.account_reference} · ${a.client_name}`}
                  badges={
                    <StatusPill tone={statusTone(a.collection_status)}>
                      {a.collection_status}
                    </StatusPill>
                  }
                  meta={
                    <div className="flex flex-wrap gap-x-3 gap-y-1">
                      <span>{formatCurrency(a.outstanding_balance)}</span>
                      <span>
                        DPD {a.days_past_due == null ? "—" : a.days_past_due}
                      </span>
                      {a.portfolio_name ? <span>{a.portfolio_name}</span> : null}
                      <span>{a.current_workflow || "No workflow"}</span>
                      <span>Next: {accountActionText(a.next_action)}</span>
                      {a.human_review ? (
                        <span className="font-medium text-destructive">Human review</span>
                      ) : null}
                    </div>
                  }
                />
              ))}
            </MobileRecordCards>
          ) : (
            <DataTable
              minWidth={1480}
              head={[
                "Client",
                "Sub-Client",
                "Customer",
                "Account Reference",
                "Outstanding Balance",
                "Collection Status",
                "Current Workflow",
                "Last Action",
                "Next Action",
                "Human Review",
                "Days Past Due",
                "Last Updated",
              ]}
            >
              {accounts.map((a) => (
                <tr key={a.id} className="border-b border-border last:border-0 hover:bg-surface">
                  <Td>
                    <Link
                      to={`/payflow/clients/${a.client_id}`}
                      className="text-muted-foreground hover:text-foreground hover:underline"
                    >
                      {a.client_name}
                    </Link>
                  </Td>
                  <Td className="text-muted-foreground">{a.portfolio_name || "—"}</Td>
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
                  <Td
                    className={
                      a.human_review ? "font-medium text-destructive" : "text-muted-foreground"
                    }
                  >
                    {a.human_review ? "Yes" : "No"}
                  </Td>
                  <Td className="tabular text-muted-foreground">
                    {a.days_past_due == null ? "—" : a.days_past_due}
                  </Td>
                  <Td className="whitespace-nowrap text-muted-foreground">
                    {formatStamp(a.last_crm_refresh_at || a.updated_at)}
                  </Td>
                </tr>
              ))}
            </DataTable>
          )}
          <Pagination
            total={total}
            offset={offset}
            pageSize={pageSize}
            rowCount={accounts.length}
            onPrevious={goPrev}
            onNext={goNext}
            disabled={loading}
          />
        </>
      ) : null}
    </>
  );
}
