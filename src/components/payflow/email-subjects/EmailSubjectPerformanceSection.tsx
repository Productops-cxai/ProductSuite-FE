import { useEffect, useMemo, useState } from "react";
import { ApiError } from "../../../api/client";
import { getEmailSubjectsTrend, listEmailSubjects } from "../../../api/emailSubjects";
import {
  EmptyState,
  FilterMultiSelect,
  FilterSelect,
  KpiCard,
  Panel,
  SearchInput,
  Skeleton,
  StatusPill,
  Td,
  Tr,
} from "../lovable/payflow-ui";
import { usePayFlowAccess } from "../../../context/PayFlowAccessContext";
import { formatCount, formatRate } from "../../../lib/emailSubjectFormat";
import type {
  EmailSubjectFilters,
  EmailSubjectRow,
  EmailSubjectsResponse,
  EmailSubjectsTrendResponse,
} from "../../../types/emailSubjects";
import { EmailSubjectDetailsModal } from "./EmailSubjectDetailsModal";
import { SubjectInsightButton } from "./SubjectInsightButton";
import { SubjectTrendChart } from "./SubjectTrendChart";

const DATE_LABELS: Record<string, string> = {
  today: "Today",
  "7d": "Last 7 Days",
  "30d": "Last 30 Days",
  custom: "Custom Range",
};

const SORTS: { key: string; label: string }[] = [
  { key: "subject", label: "Email Subject" },
  { key: "sent", label: "Emails Sent" },
  { key: "delivered", label: "Delivered" },
  { key: "opens", label: "Unique Opens" },
  { key: "open_rate", label: "Open Rate" },
  { key: "clicks", label: "Unique Clicks" },
  { key: "click_rate", label: "Click Rate" },
  { key: "payment_link_clicks", label: "Payment Link Clicks" },
  { key: "initiated", label: "Payment Initiated" },
  { key: "completed", label: "Completed Payments" },
  { key: "conversion", label: "Payment Conversion Rate" },
];

const GHOST_BUTTON =
  "inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-[12.5px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground";

function FiltersIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4" />
    </svg>
  );
}

function ResetIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}

function formatDay(value: Date) {
  return value.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

const KEY_METRIC_KEYS = new Set([
  "subject",
  "delivered",
  "open_rate",
  "click_rate",
  "completed",
  "conversion",
]);

function cell(row: EmailSubjectRow, key: string) {
  switch (key) {
    case "sent":
      return formatCount(row.sent);
    case "delivered":
      return formatCount(row.delivered);
    case "opens":
      return formatCount(row.opens);
    case "open_rate":
      return formatRate(row.open_rate);
    case "clicks":
      return formatCount(row.clicks);
    case "click_rate":
      return formatRate(row.click_rate);
    case "payment_link_clicks":
      return formatCount(row.payment_link_clicks);
    case "initiated":
      return formatCount(row.initiated);
    case "completed":
      return formatCount(row.completed);
    case "conversion":
      return formatRate(row.conversion);
    default:
      return "";
  }
}

export function EmailSubjectPerformanceSection({
  initialClientId,
  initialDateRange,
}: {
  initialClientId?: string;
  initialDateRange?: string;
}) {
  const { loading: accessLoading, hasPermission } = usePayFlowAccess();
  const canView = hasPermission("view_analytics");
  const [dateRange, setDateRange] = useState(
    initialDateRange && ["today", "7d", "30d", "custom"].includes(initialDateRange)
      ? initialDateRange
      : "30d",
  );
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [clientId, setClientId] = useState(
    initialClientId && initialClientId !== "all" ? initialClientId : "",
  );
  const [portfolioIds, setPortfolioIds] = useState<number[]>([]);
  const [strategyId, setStrategyId] = useState("");
  const [reminderStage, setReminderStage] = useState("");
  const [purpose, setPurpose] = useState("");
  const [sender, setSender] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const [sort, setSort] = useState("completed");
  const [order, setOrder] = useState<"asc" | "desc">("desc");
  const [groupBy, setGroupBy] = useState<"overall" | "client" | "workflow" | "stage">("overall");
  const [trendPeriod, setTrendPeriod] = useState<"daily" | "weekly">("daily");
  const [allMetrics, setAllMetrics] = useState(false);
  const [data, setData] = useState<EmailSubjectsResponse | null>(null);
  const [trend, setTrend] = useState<EmailSubjectsTrendResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [trendLoading, setTrendLoading] = useState(false);
  const [error, setError] = useState("");
  const [trendError, setTrendError] = useState("");
  const [openKey, setOpenKey] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 400);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const dateInvalid =
    dateRange === "custom" && (!dateFrom || !dateTo || dateFrom > dateTo);

  const filters: EmailSubjectFilters = useMemo(
    () => ({
      date_range: dateRange,
      date_from: dateRange === "custom" ? dateFrom : undefined,
      date_to: dateRange === "custom" ? dateTo : undefined,
      client_id: clientId ? Number(clientId) : undefined,
      portfolio_ids: clientId ? portfolioIds : [],
      strategy_id: strategyId ? Number(strategyId) : undefined,
      reminder_stage: reminderStage || undefined,
      purpose: purpose || undefined,
      sender: clientId ? sender || undefined : undefined,
      search: search || undefined,
    }),
    [dateRange, dateFrom, dateTo, clientId, portfolioIds, strategyId, reminderStage, purpose, sender, search],
  );

  useEffect(() => {
    if (accessLoading || !canView || dateInvalid) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    listEmailSubjects(filters, sort, order)
      .then((response) => {
        if (!cancelled) setData(response);
      })
      .catch((err) => {
        if (!cancelled) {
          setData(null);
          setError(err instanceof ApiError ? err.detail : "Could not load email subject performance.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [accessLoading, canView, dateInvalid, filters, sort, order]);

  useEffect(() => {
    if (accessLoading || !canView || dateInvalid || !allMetrics) return;
    let cancelled = false;
    setTrendLoading(true);
    setTrendError("");
    getEmailSubjectsTrend(filters, groupBy, trendPeriod)
      .then((response) => {
        if (!cancelled) setTrend(response);
      })
      .catch((err) => {
        if (!cancelled) {
          setTrend(null);
          setTrendError(err instanceof ApiError ? err.detail : "Could not load the performance trend.");
        }
      })
      .finally(() => {
        if (!cancelled) setTrendLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [accessLoading, canView, dateInvalid, allMetrics, filters, groupBy, trendPeriod]);

  const options = data?.filter_options;
  const clients = options?.clients || [];
  const portfolios = (options?.portfolios || []).filter(
    (item) => !clientId || String(item.client_id ?? "") === clientId,
  );
  const workflows = (options?.workflows || []).filter(
    (item) => !clientId || item.client_id == null || String(item.client_id) === clientId,
  );
  const stages = options?.reminder_stages?.length
    ? options.reminder_stages
    : ["First reminder", "Second reminder", "Final reminder", "Payment plan", "Promise to pay"];
  const purposes = options?.purposes || [];
  const senders = clientId ? options?.senders || [] : [];
  const portfolioNames = portfolios.map((item) => item.name);
  const advancedApplied = Boolean(portfolioIds.length || strategyId || reminderStage || purpose);
  const dateRanges = options?.date_ranges?.length
    ? ["30d", "7d", "today", "custom"].filter((value) => options.date_ranges.includes(value))
    : ["30d", "7d", "today", "custom"];

  function resetFilters() {
    setDateRange("30d");
    setDateFrom("");
    setDateTo("");
    setClientId("");
    setPortfolioIds([]);
    setStrategyId("");
    setReminderStage("");
    setPurpose("");
    setSender("");
    setSearchInput("");
    setSearch("");
    setSort("completed");
    setOrder("desc");
  }

  function toggleSort(key: string) {
    if (sort === key) {
      setOrder((current) => (current === "asc" ? "desc" : "asc"));
      return;
    }
    setSort(key);
    setOrder(key === "subject" ? "asc" : "desc");
  }

  const displayedColumns = allMetrics
    ? SORTS
    : SORTS.filter((column) => KEY_METRIC_KEYS.has(column.key));

  function toggleMetrics() {
    setAllMetrics((current) => {
      const next = !current;
      if (!next && !KEY_METRIC_KEYS.has(sort)) {
        setSort("completed");
        setOrder("desc");
      }
      return next;
    });
  }

  const noLeader = `Minimum ${formatCount(data?.measurement.min_deliveries ?? 100)} deliveries for conversion rankings`;
  const leaderRows = data?.leaders;
  const leaders = [
    {
      id: "opened",
      label: "Most Opened",
      metric: "opens" as const,
      row: leaderRows?.opened,
      value: formatCount(leaderRows?.opened?.opens),
      hint: `${formatRate(leaderRows?.opened?.open_rate)} estimated open rate`,
    },
    {
      id: "clicked",
      label: "Most Clicked",
      metric: "clicks" as const,
      row: leaderRows?.clicked,
      value: formatCount(leaderRows?.clicked?.clicks),
      hint: `${formatRate(leaderRows?.clicked?.click_rate)} click rate`,
    },
    {
      id: "payments",
      label: "Most Payments",
      metric: "completed" as const,
      row: leaderRows?.payments,
      value: formatCount(leaderRows?.payments?.completed),
      hint: "Completed payment transactions",
    },
    {
      id: "conversion",
      label: "Best Conversion",
      metric: "conversion" as const,
      row: leaderRows?.conversion,
      value: formatRate(leaderRows?.conversion?.conversion),
      hint: `${formatCount(leaderRows?.conversion?.completed)} completed payments · ${formatCount(leaderRows?.conversion?.delivered)} delivered`,
    },
  ];
  const rows = data?.rows || [];
  const throughDate =
    dateRange === "custom" && dateTo ? new Date(`${dateTo}T12:00:00`) : new Date();
  const measurement = data?.measurement;

  if (!accessLoading && !canView) {
    return (
      <Panel
        title="Email Subject Performance"
        description="Successful payment transactions by email subject"
        className="mb-5"
      >
        <p className="text-[13px] text-muted-foreground">
          Analytics access is required to view email subject performance for your clients.
        </p>
      </Panel>
    );
  }

  return (
    <section className="mb-5 min-w-0" aria-label="Email Subject Performance">
      <Panel
        title="Email Subject Performance"
        description="Successful payment transactions by email subject"
        action={<StatusPill>Live data · through {formatDay(throughDate)}</StatusPill>}
        bodyClassName="!px-0 !pb-0"
      >
        <div className="px-5">
          <div className="flex flex-wrap gap-2">
            <FilterSelect
              label="Date Range"
              className="w-auto"
              value={dateRange}
              onChange={setDateRange}
              options={dateRanges.map((value) => ({ value, label: DATE_LABELS[value] || value }))}
            />
            <FilterSelect
              label="Client"
              className="w-auto"
              value={clientId || "all"}
              onChange={(value) => {
                setClientId(value === "all" ? "" : value);
                setPortfolioIds([]);
                setStrategyId("");
                setSender("");
              }}
              options={[
                { value: "all", label: "All Clients" },
                ...clients.map((client) => ({ value: String(client.id), label: client.name })),
              ]}
            />
            {senders.length > 0 || sender ? (
              <FilterSelect
                label="Sender Email"
                className="w-auto"
                value={sender || "all"}
                onChange={(value) => setSender(value === "all" ? "" : value)}
                options={[
                  { value: "all", label: "All Senders" },
                  ...[...new Set(sender ? [sender, ...senders] : senders)].map((value) => ({
                    value,
                    label: value,
                  })),
                ]}
              />
            ) : null}
            <button
              type="button"
              aria-expanded={advanced}
              onClick={() => setAdvanced((open) => !open)}
              className={GHOST_BUTTON}
            >
              <FiltersIcon />
              Filters{advancedApplied ? " · Applied" : ""}
            </button>
            <button type="button" onClick={resetFilters} className={GHOST_BUTTON}>
              <ResetIcon />
              Reset
            </button>
          </div>

          {advanced ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {clientId ? (
                <FilterMultiSelect
                  label="Sub-Client / Portfolio"
                  allLabel="All Portfolios"
                  selected={portfolios
                    .filter((item) => portfolioIds.includes(item.id))
                    .map((item) => item.name)}
                  onChange={(names) =>
                    setPortfolioIds(
                      portfolios.filter((item) => names.includes(item.name)).map((item) => item.id),
                    )
                  }
                  options={[...new Set(portfolioNames)]}
                />
              ) : null}
              <FilterSelect
                label="Workflow / Strategy"
                className="w-auto"
                value={strategyId || "all"}
                onChange={(value) => setStrategyId(value === "all" ? "" : value)}
                options={[
                  { value: "all", label: "All Workflows" },
                  ...workflows.map((item) => ({ value: String(item.id), label: item.name })),
                ]}
              />
              <FilterSelect
                label="Reminder Type"
                className="w-auto"
                value={reminderStage || "all"}
                onChange={(value) => setReminderStage(value === "all" ? "" : value)}
                options={[
                  { value: "all", label: "All Reminder Types" },
                  ...stages.map((item) => ({ value: item, label: item })),
                ]}
              />
              {allMetrics || purpose ? (
                <FilterSelect
                  label="Purpose"
                  className="w-auto"
                  value={purpose || "all"}
                  onChange={(value) => setPurpose(value === "all" ? "" : value)}
                  options={[
                    { value: "all", label: "All Purposes" },
                    ...purposes.map((item) => ({ value: item, label: item })),
                  ]}
                />
              ) : null}
            </div>
          ) : null}

          {dateRange === "custom" ? (
            <div className="mt-3 flex flex-wrap gap-3">
              {(
                [
                  ["From", dateFrom, setDateFrom],
                  ["To", dateTo, setDateTo],
                ] as const
              ).map(([label, value, setValue]) => (
                <label key={label} className="text-xs text-muted-foreground">
                  {label}{" "}
                  <input
                    type="date"
                    aria-label={label}
                    value={value}
                    onChange={(event) => setValue(event.target.value)}
                    className="rounded-md border border-border bg-card p-2 text-foreground"
                  />
                </label>
              ))}
              {dateInvalid ? (
                <p role="alert" className="self-center text-xs text-destructive">
                  {!dateFrom || !dateTo
                    ? "Choose a start and an end date."
                    : "Choose an end date on or after the start date."}
                </p>
              ) : null}
            </div>
          ) : null}

          <SearchInput
            className="mt-3 max-w-md"
            value={searchInput}
            onChange={setSearchInput}
            placeholder="Search email subjects"
          />

          {error ? (
            <p
              role="alert"
              className="mt-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-[13px] text-destructive"
            >
              {error}
            </p>
          ) : null}

          <div className="my-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {loading && !data
              ? Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-28" />)
              : leaders.map((card) => (
                  <div key={card.id} className="relative min-w-0">
                    <div className="absolute top-2 right-2 z-10">
                      <SubjectInsightButton
                        row={card.row}
                        label={`${card.label} subject`}
                        request={{ ...filters, scope: "kpi", metric: card.metric }}
                        onDetails={(row) => setOpenKey(row.subject_key)}
                      />
                    </div>
                    <KpiCard
                      label={card.label}
                      value={card.row ? card.value : "No qualifying data"}
                      hint={card.row ? card.hint : noLeader}
                    />
                    <p className="mt-2 min-h-9 text-xs leading-relaxed font-medium text-foreground">
                      {card.row?.subject ?? "No data for this selection"}
                    </p>
                  </div>
                ))}
          </div>

          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-muted-foreground">
              Opens are estimates · Payments count successful transactions
            </p>
            <button type="button" onClick={toggleMetrics} className={GHOST_BUTTON}>
              {allMetrics ? "Key metrics" : "All metrics"}
              <svg
                viewBox="0 0 24 24"
                className={`size-3.5 ${allMetrics ? "rotate-180" : ""}`}
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
          </div>

          <details className="mb-3 text-[11px] text-muted-foreground">
            <summary className="cursor-pointer">
              Measurement notes · {formatCount(data?.unattributed_payments)} not attributed
            </summary>
            {measurement ? (
              <p className="mt-2 leading-relaxed">
                Open tracking is estimated due to privacy protections and automated email-client
                activity. All rates use Delivered as the denominator. Conversion rankings require{" "}
                {formatCount(measurement.min_deliveries)} deliveries. Attribution uses the last
                payment-link click within {measurement.attribution_window_days} days; each successful
                transaction is credited once. {formatCount(data?.unattributed_payments)} successful
                transactions have no subject attribution. Outcomes depend on client mix, reminder
                stage and email body, not just the subject.
              </p>
            ) : null}
          </details>
        </div>

        {loading && !data ? (
          <div className="px-5 pb-4" role="status">
            <Skeleton className="h-20" />
            <span className="sr-only">Loading subject performance</span>
          </div>
        ) : error ? null : !rows.length ? (
          <div className="px-5 pb-5">
            <EmptyState
              title="No subject performance data"
              description={
                search
                  ? "No subjects match this search and selected filters."
                  : "No email deliveries are available for this client, period or reminder context."
              }
              action={
                <button
                  type="button"
                  onClick={resetFilters}
                  className="h-9 rounded-md border border-border bg-card px-3 text-[12.5px] font-medium text-foreground hover:bg-accent"
                >
                  Clear filters
                </button>
              }
            />
          </div>
        ) : (
          <div className="max-h-[440px] overflow-auto" aria-busy={loading}>
            <table
              className={`w-full ${allMetrics ? "min-w-[1550px]" : "min-w-[800px]"} border-collapse text-xs`}
            >
              <thead className="sticky top-0 z-10 bg-surface">
                <tr>
                  {displayedColumns.map((column) => (
                    <th
                      key={column.key}
                      aria-sort={
                        sort === column.key ? (order === "asc" ? "ascending" : "descending") : "none"
                      }
                      className="border-y border-border px-3 py-2 text-left whitespace-nowrap"
                    >
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                        onClick={() => toggleSort(column.key)}
                      >
                        {column.label}
                        {sort === column.key ? (order === "asc" ? "↑" : "↓") : ""}
                      </button>
                    </th>
                  ))}
                  <th className="sticky right-0 border-y border-border bg-surface px-3 text-left text-[11px]">
                    Details
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <Tr key={row.subject_key}>
                    <Td className="max-w-[290px] min-w-[250px] whitespace-normal">
                      <p className="leading-relaxed font-semibold">{row.subject}</p>
                      <p className="mt-1 text-[10px] text-muted-foreground">
                        {row.variations} body {row.variations === 1 ? "variation" : "variations"}
                        {row.low_sample ? " · Low sample" : ""}
                      </p>
                    </Td>
                    {displayedColumns.slice(1).map((column) => (
                      <Td key={column.key} className="tabular px-3">
                        {cell(row, column.key)}
                      </Td>
                    ))}
                    <Td className="sticky right-0 bg-card">
                      <span className="inline-flex items-center">
                        <SubjectInsightButton
                          row={row}
                          label={row.subject}
                          request={{ ...filters, scope: "subject", subject_key: row.subject_key }}
                          onDetails={(item) => setOpenKey(item.subject_key)}
                        />
                        <button
                          type="button"
                          onClick={() => setOpenKey(row.subject_key)}
                          className={GHOST_BUTTON}
                        >
                          View Details
                        </button>
                      </span>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {allMetrics ? (
          <div className="border-t border-border px-5 py-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[13px] font-semibold text-foreground">
                Completed payments over time
              </h3>
              <div className="flex flex-wrap gap-2">
                <FilterSelect
                  label="Group by"
                  className="w-auto"
                  value={groupBy}
                  onChange={(value) => setGroupBy(value as typeof groupBy)}
                  options={[
                    { value: "overall", label: "Overall" },
                    { value: "client", label: "Client" },
                    { value: "workflow", label: "Workflow" },
                    { value: "stage", label: "Reminder Type" },
                  ]}
                />
                <FilterSelect
                  label="Period"
                  className="w-auto"
                  value={trendPeriod}
                  onChange={(value) => setTrendPeriod(value === "weekly" ? "weekly" : "daily")}
                  options={[
                    { value: "daily", label: "Daily" },
                    { value: "weekly", label: "Weekly" },
                  ]}
                />
              </div>
            </div>
            {trendError ? <p className="mb-2 text-xs text-destructive">{trendError}</p> : null}
            {trendLoading && !trend ? (
              <Skeleton className="h-36" />
            ) : (
              <SubjectTrendChart
                series={(trend?.series || []).map((item) => ({
                  label: item.label,
                  points: item.points.map((point) => ({ date: point.date, value: point.payments })),
                }))}
                emptyLabel="No completed payments in this selection."
              />
            )}
            {trend && trend.more_groups > 0 ? (
              <p className="mt-1 text-[11px] text-muted-foreground">
                {trend.more_groups} more groups are not shown. The chart keeps the five with the most
                completed payments.
              </p>
            ) : null}
          </div>
        ) : null}
      </Panel>

      <EmailSubjectDetailsModal
        filters={filters}
        subjectKey={openKey}
        onSubjectKey={setOpenKey}
        onClose={() => setOpenKey(null)}
      />
    </section>
  );
}
