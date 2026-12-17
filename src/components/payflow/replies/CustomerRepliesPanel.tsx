import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { listPayflowClientPortfolios, listPayflowClients } from "../../../api/payflow";
import {
  associateUnmatchedEmail,
  conversationSummary,
  getUnmatchedEmail,
  listConversations,
  listUnmatchedEmails,
  searchUnmatchedCandidates,
} from "../../../api/replies";
import { Pagination } from "../../ui/Pagination";
import { Modal } from "../../ui/Modal";
import {
  Btn,
  DataTable,
  EmptyState,
  FilterSelect,
  KpiCard,
  Panel,
  PrimaryCell,
  SearchInput,
  Skeleton,
  StatusPill,
  Td,
  Tr,
} from "../lovable/payflow-ui";
import { ackMinutesLeft, ackText, ackTone, conversationStatusTone, fmtDateTime } from "./reply-format";
import type {
  CandidateAccount,
  ConversationRow,
  ConversationSummary,
  UnmatchedDetail,
  UnmatchedRow,
} from "../../../types/replies";
import { ACK_STATUS_OPTIONS, CONVERSATION_STATUSES } from "../../../types/replies";
import type { PayflowClient, PayflowPortfolio } from "../../../types";

const PAGE_SIZE = 20;

const EMPTY_SUMMARY: ConversationSummary = {
  total: 0,
  awaiting_agent_reply: 0,
  agent_replied: 0,
  closed: 0,
  unread: 0,
  unmatched: 0,
  server_time: new Date().toISOString(),
};

export function CustomerRepliesPanel() {
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [clientId, setClientId] = useState<number | "all">("all");
  const [portfolioId, setPortfolioId] = useState<number | "all">("all");
  const [status, setStatus] = useState("All Statuses");
  const [ack, setAck] = useState("All Acknowledgments");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [view, setView] = useState<"matched" | "unmatched">("matched");
  const [clients, setClients] = useState<PayflowClient[]>([]);
  const [portfolios, setPortfolios] = useState<PayflowPortfolio[]>([]);
  const [rows, setRows] = useState<ConversationRow[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<ConversationSummary>(EMPTY_SUMMARY);
  const [unmatched, setUnmatched] = useState<UnmatchedRow[]>([]);
  const [unmatchedTotal, setUnmatchedTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [linking, setLinking] = useState<UnmatchedRow | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(q.trim()), 300);
    return () => window.clearTimeout(t);
  }, [q]);

  useEffect(() => {
    listPayflowClients({})
      .then((res) => setClients(res.clients || []))
      .catch(() => setClients([]));
  }, []);

  useEffect(() => {
    if (clientId === "all") {
      setPortfolios([]);
      return;
    }
    let cancelled = false;
    listPayflowClientPortfolios(clientId)
      .then((res) => {
        if (!cancelled) setPortfolios(res.portfolios || []);
      })
      .catch(() => {
        if (!cancelled) setPortfolios([]);
      });
    return () => {
      cancelled = true;
    };
  }, [clientId]);

  const filters = useMemo(
    () => ({
      q: debouncedQ || undefined,
      client_id: clientId === "all" ? undefined : clientId,
      portfolio_id: portfolioId === "all" ? undefined : portfolioId,
      status: status === "All Statuses" ? undefined : status,
      ack_status: ack === "All Acknowledgments" ? undefined : ack,
      received_from: from || undefined,
      received_to: to || undefined,
    }),
    [debouncedQ, clientId, portfolioId, status, ack, from, to],
  );

  useEffect(() => {
    setPage(1);
  }, [filters, view]);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      if (view === "unmatched") {
        listUnmatchedEmails({
          q: debouncedQ || undefined,
          client_id: clientId === "all" ? undefined : clientId,
          page,
          page_size: PAGE_SIZE,
        })
          .then((res) => {
            if (cancelled) return;
            setUnmatched(res.items || []);
            setUnmatchedTotal(res.total || 0);
            setError("");
          })
          .catch((err: unknown) => {
            if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load unmatched replies");
          })
          .finally(() => {
            if (!cancelled) setLoading(false);
          });
        return;
      }
      Promise.all([
        listConversations({ ...filters, page, page_size: PAGE_SIZE }),
        conversationSummary(filters),
      ])
        .then(([list, sum]) => {
          if (cancelled) return;
          setRows(list.items || []);
          setTotal(list.total || 0);
          setSummary(sum);
          setNow(Date.now());
          setError("");
        })
        .catch((err: unknown) => {
          if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load customer replies");
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    };
    setLoading(true);
    load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 20_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [filters, page, view, debouncedQ, clientId]);

  const filtered =
    Boolean(debouncedQ) ||
    clientId !== "all" ||
    portfolioId !== "all" ||
    status !== "All Statuses" ||
    ack !== "All Acknowledgments" ||
    Boolean(from) ||
    Boolean(to);

  const reset = () => {
    setQ("");
    setDebouncedQ("");
    setClientId("all");
    setPortfolioId("all");
    setStatus("All Statuses");
    setAck("All Acknowledgments");
    setFrom("");
    setTo("");
  };

  const clientOptions = ["All Clients", ...clients.map((c) => c.name)];
  const clientValue = clientId === "all" ? "All Clients" : clients.find((c) => c.id === clientId)?.name || "All Clients";
  const portfolioOptions = ["All Sub-Clients", ...portfolios.map((p) => p.name)];
  const portfolioValue =
    portfolioId === "all" ? "All Sub-Clients" : portfolios.find((p) => p.id === portfolioId)?.name || "All Sub-Clients";

  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Total Conversations" value={String(summary.total)} />
        <KpiCard label="Awaiting Agent Reply" value={String(summary.awaiting_agent_reply)} tone="primary" />
        <KpiCard label="Agent Replied" value={String(summary.agent_replied)} />
        <KpiCard label="Closed" value={String(summary.closed)} />
      </div>

      <Panel
        title={view === "matched" ? "Customer Replies" : "Unmatched Replies"}
        description={
          view === "matched"
            ? "A shared inbox: everyone assigned to the Client or Portfolio sees the same conversations and full history."
            : "Incoming emails that could not be reliably linked to a customer account. Link each one to the correct account."
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone="info">Email</StatusPill>
            <StatusPill>SMS · Coming Soon</StatusPill>
            <Btn onClick={() => setView(view === "matched" ? "unmatched" : "matched")}>
              {view === "matched"
                ? `Unmatched Replies (${summary.unmatched || unmatchedTotal})`
                : "← All Customer Replies"}
            </Btn>
          </div>
        }
      >
        {error ? (
          <p role="alert" className="mb-3 rounded-md border border-destructive/20 bg-destructive/5 px-3 py-2 text-[13px] text-destructive">
            {error}
          </p>
        ) : null}

        {view === "matched" ? (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <SearchInput
                value={q}
                onChange={setQ}
                placeholder="Customer, account, email or subject"
                className="w-full sm:w-72"
              />
              <FilterSelect
                label="Client"
                value={clientValue}
                options={clientOptions}
                onChange={(name) => {
                  const next = clients.find((c) => c.name === name);
                  setClientId(next ? next.id : "all");
                  setPortfolioId("all");
                }}
              />
              {clientId !== "all" ? (
                <FilterSelect
                  label="Sub-Client"
                  value={portfolioValue}
                  options={portfolioOptions}
                  onChange={(name) => {
                    const next = portfolios.find((p) => p.name === name);
                    setPortfolioId(next ? next.id : "all");
                  }}
                />
              ) : null}
              <FilterSelect
                label="Status"
                value={status}
                options={["All Statuses", ...CONVERSATION_STATUSES]}
                onChange={setStatus}
              />
              <FilterSelect
                label="Acknowledgment"
                value={ACK_STATUS_OPTIONS.find((o) => o.value === ack)?.label || "All Acknowledgments"}
                options={["All Acknowledgments", ...ACK_STATUS_OPTIONS.map((o) => o.label)]}
                onChange={(label) => {
                  const next = ACK_STATUS_OPTIONS.find((o) => o.label === label);
                  setAck(next ? next.value : "All Acknowledgments");
                }}
              />
              <div className="flex h-9 items-center gap-1.5 rounded-md border border-border bg-card px-2.5">
                <span className="text-[11px] font-medium text-muted-foreground">Received</span>
                <input
                  type="date"
                  aria-label="Received from"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  className="bg-transparent text-[13px] text-foreground outline-none"
                />
                <span className="text-[11px] font-medium text-muted-foreground">to</span>
                <input
                  type="date"
                  aria-label="Received to"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  className="bg-transparent text-[13px] text-foreground outline-none"
                />
              </div>
              {filtered ? (
                <Btn variant="ghost" onClick={reset}>
                  Reset
                </Btn>
              ) : null}
            </div>
            {loading && rows.length === 0 ? (
              <div className="space-y-2" aria-busy="true">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-10" />
                ))}
              </div>
            ) : rows.length === 0 ? (
              <EmptyState
                title={filtered || summary.total === 0 ? (summary.total === 0 && !filtered ? "No customer replies yet" : "No conversations match these filters") : "No conversations match these filters"}
                description={
                  summary.total === 0 && !filtered
                    ? "Replies to collection emails for your assigned Clients will appear here."
                    : "Change or reset the filters to see more conversations."
                }
              />
            ) : (
              <DataTable
                minWidth={1080}
                head={[
                  "Customer",
                  "Client / Portfolio",
                  "Subject & Preview",
                  "Latest Received",
                  "Unread",
                  "Conversation Status",
                  "Acknowledgment",
                  "Channel",
                  "",
                ]}
              >
                {rows.map((row) => {
                  const minutes = ackMinutesLeft(row.acknowledgment, summary.server_time, now);
                  const unread = row.unread_count > 0;
                  return (
                    <Tr key={row.id}>
                      <Td>
                        <PrimaryCell
                          title={<span className={unread ? "font-semibold" : ""}>{row.customer_name || row.customer_email}</span>}
                          subtitle={row.account_reference || row.code}
                        />
                      </Td>
                      <Td>
                        <PrimaryCell title={row.client?.name || "—"} subtitle={row.portfolio?.name || "—"} />
                      </Td>
                      <Td className="max-w-[260px] min-w-[200px] whitespace-normal">
                        <p className={unread ? "font-semibold text-foreground" : "text-foreground"}>
                          {row.subject || "(No subject)"}
                        </p>
                        <p className="line-clamp-1 text-[12px] text-muted-foreground">{row.preview || "(No text)"}</p>
                      </Td>
                      <Td>{fmtDateTime(row.latest_received_at)}</Td>
                      <Td>
                        {unread ? (
                          <span className="inline-flex min-w-5 justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground">
                            {row.unread_count}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </Td>
                      <Td>
                        <StatusPill tone={conversationStatusTone(row.status)} dot>
                          {row.status}
                        </StatusPill>
                      </Td>
                      <Td>
                        <span title={row.acknowledgment.reason || undefined}>
                          <StatusPill tone={ackTone(row.acknowledgment, minutes)}>
                            {ackText(row.acknowledgment, minutes)}
                          </StatusPill>
                        </span>
                      </Td>
                      <Td>{row.channel || "Email"}</Td>
                      <Td>
                        <Link
                          to={`/payflow/comms/replies/${row.id}`}
                          className="text-[13px] font-semibold text-primary hover:underline"
                        >
                          View Conversation
                        </Link>
                      </Td>
                    </Tr>
                  );
                })}
              </DataTable>
            )}
            <Pagination
              mode="page"
              total={total}
              page={page}
              pageSize={PAGE_SIZE}
              rowCount={rows.length}
              disabled={loading}
              onPrevious={() => setPage((p) => Math.max(1, p - 1))}
              onNext={() => setPage((p) => p + 1)}
            />
          </>
        ) : loading && unmatched.length === 0 ? (
          <div className="space-y-2" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        ) : unmatched.length === 0 ? (
          <EmptyState
            title="No unmatched replies"
            description="Every incoming email is linked to a customer account."
          />
        ) : (
          <>
            <DataTable minWidth={900} head={["From", "Client", "Subject & Preview", "Received", ""]}>
              {unmatched.map((row) => (
                <Tr key={row.id}>
                  <Td>
                    <PrimaryCell title={row.from_name || row.from_email || "Unknown"} subtitle={row.from_email || "—"} />
                  </Td>
                  <Td>
                    <PrimaryCell title={row.client?.name || "—"} subtitle={row.to_email || undefined} />
                  </Td>
                  <Td className="max-w-[340px] whitespace-normal">
                    <p className="font-medium">{row.subject || "(No subject)"}</p>
                    <p className="line-clamp-1 text-[12px] text-muted-foreground">{row.preview || "(No text)"}</p>
                    {row.possible_accounts > 0 ? (
                      <p className="text-[11px] text-muted-foreground">{row.possible_accounts} possible account{row.possible_accounts === 1 ? "" : "s"}</p>
                    ) : null}
                  </Td>
                  <Td>{fmtDateTime(row.received_at)}</Td>
                  <Td>
                    {row.can_link ? (
                      <Btn onClick={() => setLinking(row)}>Review &amp; Link</Btn>
                    ) : (
                      <span className="text-[12px] text-muted-foreground">View only</span>
                    )}
                  </Td>
                </Tr>
              ))}
            </DataTable>
            <Pagination
              mode="page"
              total={unmatchedTotal}
              page={page}
              pageSize={PAGE_SIZE}
              rowCount={unmatched.length}
              disabled={loading}
              onPrevious={() => setPage((p) => Math.max(1, p - 1))}
              onNext={() => setPage((p) => p + 1)}
            />
          </>
        )}
      </Panel>
      {linking ? (
        <LinkDialog
          emailId={linking.id}
          onClose={() => setLinking(null)}
          onLinked={() => {
            setLinking(null);
            setView("matched");
          }}
        />
      ) : null}
    </>
  );
}

function LinkDialog({
  emailId,
  onClose,
  onLinked,
}: {
  emailId: number;
  onClose: () => void;
  onLinked: () => void;
}) {
  const navigate = useNavigate();
  const [detail, setDetail] = useState<UnmatchedDetail | null>(null);
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [candidates, setCandidates] = useState<CandidateAccount[]>([]);
  const [picked, setPicked] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(q.trim()), 300);
    return () => window.clearTimeout(t);
  }, [q]);

  useEffect(() => {
    let cancelled = false;
    getUnmatchedEmail(emailId)
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load this email");
      });
    return () => {
      cancelled = true;
    };
  }, [emailId]);

  useEffect(() => {
    let cancelled = false;
    searchUnmatchedCandidates(emailId, debounced || undefined)
      .then((res) => {
        if (!cancelled) setCandidates(res.items || []);
      })
      .catch(() => {
        if (!cancelled) setCandidates([]);
      });
    return () => {
      cancelled = true;
    };
  }, [emailId, debounced]);

  async function confirm() {
    if (picked == null) return;
    setBusy(true);
    setError("");
    try {
      const res = await associateUnmatchedEmail(emailId, picked);
      onLinked();
      navigate(`/payflow/comms/replies/${res.conversation_id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not link this email");
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      size="wide"
      title="Link unmatched reply"
      description="Review the email, then choose the customer account it belongs to. It will join that customer's conversation."
      footer={
        <div className="flex justify-end gap-2">
          <Btn onClick={onClose} disabled={busy}>
            Cancel
          </Btn>
          <Btn variant="primary" disabled={picked == null || busy} onClick={() => void confirm()}>
            {busy ? "Linking…" : "Confirm Association"}
          </Btn>
        </div>
      }
    >
      <div className="space-y-3">
        {error ? <p className="text-[12px] text-destructive">{error}</p> : null}
        <div className="rounded-lg border border-border bg-surface p-3 text-[13px]">
          <p className="font-semibold">{detail?.subject || "Loading email…"}</p>
          {detail ? (
            <>
              <p className="text-[11px] text-muted-foreground">
                From {detail.from_email || "—"} · To {detail.to_email || "—"} · {fmtDateTime(detail.received_at)}
              </p>
              <p className="mt-2 leading-relaxed whitespace-pre-wrap">{detail.text || "(No text)"}</p>
            </>
          ) : null}
        </div>
        <SearchInput
          value={q}
          onChange={setQ}
          placeholder="Search accounts by name or reference"
        />
        <ul className="max-h-52 space-y-1 overflow-y-auto">
          {candidates.length === 0 ? (
            <li className="py-4 text-center text-[12px] text-muted-foreground">
              No accounts in your scope match this search.
            </li>
          ) : (
            candidates.map((account) => (
              <li key={account.account_id}>
                <button
                  type="button"
                  onClick={() => setPicked(account.account_id)}
                  aria-pressed={picked === account.account_id}
                  className={`flex w-full items-center justify-between rounded-md border px-3 py-2 text-left text-[13px] ${
                    picked === account.account_id ? "border-primary bg-primary/5" : "border-border hover:bg-surface"
                  }`}
                >
                  <span>
                    <span className="font-medium">{account.customer_name || "Customer"}</span>
                    <span className="ml-2 text-muted-foreground">{account.account_reference}</span>
                    {account.suggested ? (
                      <span className="ml-2 text-[11px] font-semibold text-primary">Suggested</span>
                    ) : null}
                  </span>
                  <span className="text-[11px] text-muted-foreground">{account.portfolio?.name || account.client.name}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </Modal>
  );
}
