import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { ApiError } from "../../api/client";
import {
  getPayflowClientMappingCatalog,
  listPayflowClients,
  listPayflowIntegrations,
} from "../../api/payflow";
import {
  Btn,
  DataTable,
  EmptyState,
  FilterBar,
  FilterSelect,
  KpiCard,
  KpiGrid,
  PageHeader,
  Panel,
  PrimaryCell,
  SectionHeading,
  StatusPill,
  TabBar,
  Td,
  Tr,
  type Tone,
} from "../../components/payflow/lovable/payflow-ui";
import { MobileRecordCard, MobileRecordCards } from "../../components/ui/MobileRecordCards";
import { Pagination } from "../../components/ui/Pagination";
import { useIsMobile } from "../../hooks/useIsMobile";
import { useClientPagedList } from "../../hooks/useOffsetPagination";
import type {
  PayflowClient,
  PayflowIntegrationsListResponse,
  PayflowMappingCatalogField,
  PayflowMappingOutboundField,
} from "../../types";

const PAGE_SIZE = 10;

function availableTone(available?: string): Tone {
  switch ((available || "").trim()) {
    case "Yes":
    case "Derived":
    case "PayFlow-built":
      return "success";
    case "Partial":
    case "Ambiguous":
      return "warning";
    case "No":
      return "danger";
    case "Optional":
      return "neutral";
    default:
      return "neutral";
  }
}

function MappingFieldsTable({
  fields,
  emptyTitle,
  emptyDescription,
  resetKey,
}: {
  fields: PayflowMappingCatalogField[];
  emptyTitle: string;
  emptyDescription: string;
  resetKey: string;
}) {
  const isMobile = useIsMobile();
  const { pageItems, total, offset, pageSize, goPrev, goNext } = useClientPagedList(
    fields,
    PAGE_SIZE,
    resetKey,
  );

  if (fields.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }

  return (
    <>
      {isMobile ? (
        <MobileRecordCards>
          {pageItems.map((f) => (
            <MobileRecordCard
              key={`${f.feed || "map"}-${f.group}-${f.source_field}-${f.payflow_field}`}
              title={f.source_field}
              subtitle={f.payflow_field || "—"}
              badges={
                <>
                  <StatusPill tone={f.required ? "warning" : "neutral"}>
                    {f.required ? "Required" : "Optional"}
                  </StatusPill>
                  <StatusPill tone={availableTone(f.available)}>
                    {f.available || "—"}
                  </StatusPill>
                </>
              }
              meta={
                <div className="space-y-0.5">
                  <p>{f.group}</p>
                  {f.meaning ? <p>{f.meaning}</p> : null}
                  {f.sample_value ? <p>Sample: {f.sample_value}</p> : null}
                </div>
              }
            />
          ))}
        </MobileRecordCards>
      ) : (
        <DataTable
          minWidth={880}
          head={["Group", "CRM / source field", "PayFlow field", "Required", "Available", "Sample"]}
        >
          {pageItems.map((f) => (
            <Tr key={`${f.feed || "map"}-${f.group}-${f.source_field}-${f.payflow_field}`}>
              <Td className="align-top text-muted-foreground">
                <div className="w-[8.5rem] whitespace-normal">{f.group}</div>
              </Td>
              <Td className="align-top">
                <div className="max-w-[22rem] whitespace-normal">
                  <span className="font-medium text-foreground">{f.source_field}</span>
                  {f.meaning ? (
                    <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{f.meaning}</p>
                  ) : null}
                </div>
              </Td>
              <Td className="align-top font-medium text-foreground">
                <div className="w-[10.5rem] whitespace-normal">{f.payflow_field || "—"}</div>
              </Td>
              <Td>
                <StatusPill tone={f.required ? "warning" : "neutral"}>
                  {f.required ? "Required" : "Optional"}
                </StatusPill>
              </Td>
              <Td>
                <StatusPill tone={availableTone(f.available)}>{f.available || "—"}</StatusPill>
              </Td>
              <Td className="tabular text-muted-foreground">
                <div className="max-w-[9rem] truncate" title={f.sample_value || undefined}>
                  {f.sample_value || "—"}
                </div>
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
  );
}

function OutboundFieldsTable({ fields }: { fields: PayflowMappingOutboundField[] }) {
  const isMobile = useIsMobile();
  const { pageItems, total, offset, pageSize, goPrev, goNext } = useClientPagedList(
    fields,
    PAGE_SIZE,
    fields.length,
  );

  if (fields.length === 0) return null;

  return (
    <>
      {isMobile ? (
        <MobileRecordCards>
          {pageItems.map((o) => (
            <MobileRecordCard
              key={`${o.file}-${o.field}`}
              title={o.field}
              subtitle={o.file}
              badges={
                <StatusPill tone={o.required ? "warning" : "neutral"}>
                  {o.required ? "Required" : "Optional"}
                </StatusPill>
              }
              meta={
                <div className="space-y-0.5">
                  <p>{o.meaning}</p>
                  {o.format ? <p>Format: {o.format}</p> : null}
                </div>
              }
            />
          ))}
        </MobileRecordCards>
      ) : (
        <DataTable minWidth={880} head={["File", "Field", "Meaning", "Required", "Format"]}>
          {pageItems.map((o) => (
            <Tr key={`${o.file}-${o.field}`}>
              <Td className="text-muted-foreground">{o.file}</Td>
              <Td className="font-medium">{o.field}</Td>
              <Td className="text-muted-foreground">{o.meaning}</Td>
              <Td>
                <StatusPill tone={o.required ? "warning" : "neutral"}>
                  {o.required ? "Required" : "Optional"}
                </StatusPill>
              </Td>
              <Td className="text-muted-foreground">{o.format || "—"}</Td>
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
  );
}

/** Connection list at /integrations; the field mapping catalogue stays at /system-mapping. */
export function PayFlowIntegrationsPage() {
  const { pathname } = useLocation();
  return /\/integrations\/?$/.test(pathname) ? <IntegrationConnections /> : <SystemMapping />;
}

function integrationTone(status: string): Tone {
  switch (status) {
    case "Connected":
      return "success";
    case "Attention Required":
      return "danger";
    case "Configuration Pending":
      return "warning";
    case "Testing":
      return "info";
    default:
      return "neutral";
  }
}

const CATEGORY_NOTES: Record<string, string> = {
  "Data Source": "Each client uses one primary operational data source.",
  Communication: "Channel connections used to execute customer communications.",
  Payments:
    "Payment provider is not finalised; the customer payment experience stays provider neutral.",
};

function IntegrationConnections() {
  const [searchParams] = useSearchParams();
  const isMobile = useIsMobile();
  const [data, setData] = useState<PayflowIntegrationsListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const urlStatus = searchParams.get("status");
  const [status, setStatus] = useState(urlStatus || "All Statuses");
  const [client, setClient] = useState("All Clients");
  const [category, setCategory] = useState("All Categories");

  useEffect(() => {
    setStatus(urlStatus || "All Statuses");
  }, [urlStatus]);

  useEffect(() => {
    let cancelled = false;
    listPayflowIntegrations()
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.detail : "Failed to load integrations");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const integrations = data?.integrations || [];
  const clientNames = Array.from(
    new Set(integrations.filter((i) => i.client_id != null).map((i) => i.client_name)),
  );
  const rows = integrations.filter(
    (i) =>
      (status === "All Statuses" || i.status === status) &&
      (client === "All Clients" || i.client_name === client) &&
      (category === "All Categories" || i.category === category),
  );
  const count = (value?: number) => (value == null ? "—" : String(value));

  return (
    <>
      <PageHeader
        title="Integrations"
        description="Monitor the external systems and services connected to PayFlow."
        actions={
          <Link to="/payflow/system-mapping">
            <Btn>System Mapping</Btn>
          </Link>
        }
      />

      <KpiGrid>
        <KpiCard label="Connected" value={count(data?.summary.connected)} tone="primary" />
        <KpiCard label="Attention Required" value={count(data?.summary.attention)} />
        <KpiCard label="Configuration Pending" value={count(data?.summary.pending)} />
        <KpiCard label="Disconnected" value={count(data?.summary.disconnected)} />
      </KpiGrid>

      <FilterBar>
        <FilterSelect
          label="Status"
          value={status}
          onChange={setStatus}
          options={["All Statuses", ...(data?.statuses || [])]}
        />
        <FilterSelect
          label="Client"
          value={client}
          onChange={setClient}
          options={["All Clients", ...clientNames]}
        />
        <FilterSelect
          label="Category"
          value={category}
          onChange={setCategory}
          options={["All Categories", ...(data?.categories || [])]}
        />
      </FilterBar>

      {error ? <p className="mb-3 text-sm text-destructive">{error}</p> : null}
      {loading ? <p className="text-sm text-muted-foreground">Loading integrations…</p> : null}

      {data ? (
        <div className="space-y-6">
          {data.categories.map((cat) => {
            const inCategory = rows.filter((i) => i.category === cat);
            if (inCategory.length === 0) return null;
            return (
              <div key={cat}>
                <SectionHeading
                  title={cat === "Future" ? "Future Channels" : cat}
                  description={CATEGORY_NOTES[cat] ?? "Not active yet."}
                />
                {isMobile ? (
                  <MobileRecordCards>
                    {inCategory.map((i) => (
                      <MobileRecordCard
                        key={i.id}
                        to={`/payflow/integrations/${encodeURIComponent(i.id)}`}
                        title={i.name}
                        subtitle={i.client_name}
                        badges={<StatusPill tone={integrationTone(i.status)}>{i.status}</StatusPill>}
                      />
                    ))}
                  </MobileRecordCards>
                ) : (
                  <DataTable
                    minWidth={820}
                    head={["Integration", "Category", "Client", "Status", ""]}
                  >
                    {inCategory.map((i) => (
                      <Tr key={i.id}>
                        <Td>
                          <Link to={`/payflow/integrations/${encodeURIComponent(i.id)}`}>
                            <PrimaryCell
                              title={i.name}
                              subtitle={i.data_source ? "Primary data source" : undefined}
                            />
                          </Link>
                        </Td>
                        <Td className="text-muted-foreground">{i.category}</Td>
                        <Td>
                          {i.client_id != null ? (
                            <Link to={`/payflow/clients/${i.client_id}`} className="hover:underline">
                              {i.client_name}
                            </Link>
                          ) : (
                            <span className="text-muted-foreground">{i.client_name}</span>
                          )}
                        </Td>
                        <Td>
                          <StatusPill tone={integrationTone(i.status)}>{i.status}</StatusPill>
                        </Td>
                        <Td>
                          <Link
                            to={`/payflow/integrations/${encodeURIComponent(i.id)}`}
                            className="text-[13px] font-medium text-primary hover:underline"
                          >
                            View
                          </Link>
                        </Td>
                      </Tr>
                    ))}
                  </DataTable>
                )}
              </div>
            );
          })}

          {rows.length === 0 ? (
            <Panel title="Integrations">
              <EmptyState
                title="No integrations match these filters"
                description="Clear the status, client or category filter to see all connected systems."
              />
            </Panel>
          ) : null}

          {data.summary.attention === 0 ? (
            <p className="text-[12px] text-muted-foreground">
              No recent integration issues across your clients.
            </p>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

const MAPPING_TABS = ["CRM", "ACE"] as const;

function SystemMapping() {
  const [tab, setTab] = useState<(typeof MAPPING_TABS)[number]>("CRM");
  return (
    <>
      <PageHeader
        title="System Mapping"
        description="How each source system's files map to PayFlow. CRM uses one global mapping for all CRM clients; ACE uses a mapping per client."
      />
      <TabBar tabs={MAPPING_TABS} active={tab} onChange={setTab} />
      {tab === "CRM" ? <CrmMapping /> : <AceMapping />}
    </>
  );
}

function AceMapping() {
  const isMobile = useIsMobile();
  const [clients, setClients] = useState<PayflowClient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    listPayflowClients({ source: "ace" })
      .then((res) => {
        if (!cancelled) setClients(res.clients || []);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.detail : "Failed to load ACE clients");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <Panel
        title="How ACE mapping works"
        description="ACE has no global catalog. Every ACE client gets its own mapping. ACE file upload is coming in the next phase."
      >
        <ol className="list-decimal space-y-1 pl-5 text-[13px] text-foreground">
          <li>The client is set up with ACE as its source system.</li>
          <li>On the first file, the suggested column mapping is confirmed.</li>
          <li>Later files reuse the same columns; changed columns ask for an update.</li>
        </ol>
      </Panel>
      <div className="mt-5">
        <Panel title="ACE clients">
          {error ? (
            <p className="text-[13px] text-destructive">{error}</p>
          ) : loading ? (
            <p className="text-sm text-muted-foreground">Loading ACE clients…</p>
          ) : clients.length === 0 ? (
            <EmptyState
              title="No ACE clients yet"
              description="Clients whose source system is ACE will be listed here."
            />
          ) : isMobile ? (
            <MobileRecordCards>
              {clients.map((client) => (
                <MobileRecordCard
                  key={client.id}
                  title={client.name}
                  subtitle={`${client.code} · ${client.status_label || client.status}`}
                  badges={<StatusPill tone="warning">Not set up</StatusPill>}
                />
              ))}
            </MobileRecordCards>
          ) : (
            <DataTable embedded head={["Client", "Code", "Status", "File mapping"]}>
              {clients.map((client) => (
                <Tr key={client.id}>
                  <Td>
                    <Link
                      to={`/payflow/clients/${client.id}`}
                      className="font-medium text-primary hover:underline"
                    >
                      {client.name}
                    </Link>
                  </Td>
                  <Td className="tabular">{client.code}</Td>
                  <Td>{client.status_label || client.status}</Td>
                  <Td>
                    <StatusPill tone="warning">Not set up</StatusPill>
                  </Td>
                </Tr>
              ))}
            </DataTable>
          )}
        </Panel>
      </div>
    </>
  );
}

function CrmMapping() {
  const [accountFields, setAccountFields] = useState<PayflowMappingCatalogField[]>([]);
  const [clientFields, setClientFields] = useState<PayflowMappingCatalogField[]>([]);
  const [outbound, setOutbound] = useState<PayflowMappingOutboundField[]>([]);
  const [version, setVersion] = useState<string>("");
  const [accountGroup, setAccountGroup] = useState("All groups");
  const [clientGroup, setClientGroup] = useState("All groups");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    getPayflowClientMappingCatalog()
      .then((res) => {
        if (cancelled) return;
        const accounts = res.account_fields?.length
          ? res.account_fields
          : (res.fields || []).filter((f) => (f.feed || "daily_accounts") !== "client_hierarchy");
        const clients = res.client_fields?.length
          ? res.client_fields
          : (res.fields || []).filter((f) => f.feed === "client_hierarchy");
        setAccountFields(accounts);
        setClientFields(clients);
        setOutbound(res.outbound_fields || []);
        setVersion(res.catalog_version || "");
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.detail : "Failed to load system mapping");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const accountGroups = useMemo(() => {
    const set = new Set(accountFields.map((f) => f.group).filter(Boolean));
    return ["All groups", ...Array.from(set)];
  }, [accountFields]);

  const clientGroups = useMemo(() => {
    const set = new Set(clientFields.map((f) => f.group).filter(Boolean));
    return ["All groups", ...Array.from(set)];
  }, [clientFields]);

  const filteredAccounts = useMemo(() => {
    if (accountGroup === "All groups") return accountFields;
    return accountFields.filter((f) => f.group === accountGroup);
  }, [accountFields, accountGroup]);

  const filteredClients = useMemo(() => {
    if (clientGroup === "All groups") return clientFields;
    return clientFields.filter((f) => f.group === clientGroup);
  }, [clientFields, clientGroup]);

  const totalFields = accountFields.length + clientFields.length;
  const mappedCount = [...accountFields, ...clientFields].filter(
    (f) => f.payflow_field && f.payflow_field !== "— Not mapped —",
  ).length;
  const requiredCount = [...accountFields, ...clientFields].filter((f) => f.required).length;

  return (
    <>
      <KpiGrid>
        <KpiCard label="Inbound fields" value={String(totalFields)} />
        <KpiCard label="Mapped targets" value={String(mappedCount)} />
        <KpiCard label="Required fields" value={String(requiredCount)} />
        <KpiCard label="Catalog version" value={version || "—"} />
      </KpiGrid>

      {error ? (
        <p className="mb-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading system mapping…</p>
      ) : (
        <>
          <Panel
            title="Client file → PayFlow"
            description="Columns from the CRM clients / hierarchy upload (masters and optional sub-clients). Used when onboarding or refreshing the Client tree."
            action={
              <FilterSelect
                label="Group"
                value={clientGroup}
                options={clientGroups}
                onChange={setClientGroup}
              />
            }
          >
            <MappingFieldsTable
              fields={filteredClients}
              emptyTitle="No client-file mappings"
              emptyDescription="No client hierarchy fields in the catalog."
              resetKey={`client|${clientGroup}`}
            />
          </Panel>

          <div className="mt-5">
            <Panel
              title="Accounts file → PayFlow"
              description="Columns from the accounts file. After this mapping, account files are uploaded per client. “Optional” = not always present; add that column only when available."
              action={
                <FilterSelect
                  label="Group"
                  value={accountGroup}
                  options={accountGroups}
                  onChange={setAccountGroup}
                />
              }
            >
              <MappingFieldsTable
                fields={filteredAccounts}
                emptyTitle="No account-file mappings"
                emptyDescription="No account fields in the catalog."
                resetKey={`account|${accountGroup}`}
              />
            </Panel>
          </div>
        </>
      )}

      {outbound.length > 0 ? (
        <div className="mt-5">
          <SectionHeading
            title="Outbound reference"
            description="CRM remittance / status files PayFlow may produce later (documentation)."
          />
          <Panel title="Outbound fields" className="mt-3">
            <OutboundFieldsTable fields={outbound} />
          </Panel>
        </div>
      ) : null}
    </>
  );
}
