import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "../../api/client";
import {
  createClientSenderIdentity,
  deleteClientEmailProvider,
  deleteClientSenderIdentity,
  getClientEmailProvider,
  getClientSenderHistory,
  getPayflowClient,
  listClientSenderIdentities,
  setPrimaryClientSenderIdentity,
  testClientEmailProvider,
  toggleClientSenderIdentity,
  updateClientSenderIdentity,
  upsertClientEmailProvider,
  verifyClientSenderIdentity,
} from "../../api/payflow";
import { usePayFlowAccess } from "../../context/PayFlowAccessContext";
import {
  dnsRecordType,
  dnsRecordValue,
  domainOfEmail,
  hasVerifiedPrimary,
  isSenderEmail,
  sendgridWebhookUrl,
  sortIdentities,
  verificationLabel,
  verificationTone,
  type SenderGate,
} from "../../lib/sender-attribution";
import type {
  PayflowAccountSenderOverride,
  PayflowDnsRecord,
  PayflowSenderHistoryItem,
  PayflowSenderIdentity,
} from "../../types";
import { Modal } from "../ui/Modal";
import { Btn, Field, Panel, StatusPill, TextInput } from "./lovable/payflow-ui";

type Notice = { tone: "success" | "danger" | "warning" | "info"; text: string };

type ConfirmState =
  | null
  | { kind: "disconnect" }
  | { kind: "delete"; identity: PayflowSenderIdentity };

function noticeClass(tone: Notice["tone"]): string {
  if (tone === "danger") return "border-destructive/25 bg-destructive/5 text-destructive";
  if (tone === "warning") return "border-warning/30 bg-warning/10 text-foreground";
  if (tone === "success") return "border-success/25 bg-success/5 text-foreground";
  return "border-info/20 bg-info/5 text-foreground";
}

function errorText(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 401 || err.status === 403) {
      return err.detail || "You do not have permission to change this client's email setup.";
    }
    return err.detail || fallback;
  }
  return fallback;
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      aria-label={done ? "Copied" : "Copy"}
      title={done ? "Copied" : "Copy"}
      className="rounded p-1 text-muted-foreground hover:bg-surface hover:text-primary"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          window.setTimeout(() => setDone(false), 1200);
        });
      }}
    >
      {done ? (
        <svg viewBox="0 0 24 24" className="size-3.5 text-success" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M5 12.5 9.5 17 19 7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="9" y="9" width="11" height="11" rx="2" />
          <path d="M5 15V5a2 2 0 0 1 2-2h10" strokeLinecap="round" />
        </svg>
      )}
    </button>
  );
}

export function EmailSenderConfig({
  clientId,
  emailEnabled,
  onPrimaryChange,
  onGateChange,
  onRefreshClient,
  requireVerifiedPrimary = true,
  ensureClient,
}: {
  clientId?: number | null;
  emailEnabled: boolean;
  onPrimaryChange?: (email: string, displayName: string | null) => void;
  onGateChange?: (gate: SenderGate | null) => void;
  onRefreshClient?: () => void;
  /** First Party activation requires a verified Primary. Third Party can still send from the operator account. */
  requireVerifiedPrimary?: boolean;
  /** Add Client: saves the client as a Draft when SendGrid is connected before the first save. */
  ensureClient?: () => Promise<number>;
}) {
  const { hasPermission } = usePayFlowAccess();
  const canEdit = hasPermission("edit_client");
  const webhookUrl = sendgridWebhookUrl();

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [provider, setProvider] = useState<Awaited<ReturnType<typeof getClientEmailProvider>> | null>(
    null,
  );
  const [identities, setIdentities] = useState<PayflowSenderIdentity[]>([]);
  const [apiKey, setApiKey] = useState("");
  const [hookKey, setHookKey] = useState("");
  const [rotating, setRotating] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState>(null);
  const [editing, setEditing] = useState<PayflowSenderIdentity | "new" | null>(null);
  const [dnsFor, setDnsFor] = useState<PayflowSenderIdentity | null>(null);

  // A load that started before the credentials were saved must not overwrite the new status.
  const loadSeq = useRef(0);
  const reload = useCallback(async () => {
    if (clientId == null) return;
    const seq = ++loadSeq.current;
    setLoading(true);
    setLoadError("");
    try {
      const [status, list] = await Promise.all([
        getClientEmailProvider(clientId),
        listClientSenderIdentities(clientId),
      ]);
      if (seq !== loadSeq.current) return;
      setProvider(status);
      setIdentities(sortIdentities(list.items || []));
    } catch (err) {
      if (seq !== loadSeq.current) return;
      setLoadError(errorText(err, "Could not load SendGrid setup for this client."));
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const sorted = useMemo(() => sortIdentities(identities), [identities]);
  const configured = Boolean(provider?.configured && provider.is_active && provider.has_api_key);
  const verifiedPrimary = hasVerifiedPrimary(sorted);
  const primary = sorted.find((row) => row.is_primary) || null;
  const onGateChangeRef = useRef(onGateChange);
  const onPrimaryChangeRef = useRef(onPrimaryChange);
  onGateChangeRef.current = onGateChange;
  onPrimaryChangeRef.current = onPrimaryChange;

  useEffect(() => {
    if (clientId == null) {
      onGateChangeRef.current?.(null);
      return;
    }
    if (loading && !provider) return;
    onGateChangeRef.current?.({ configured, verifiedPrimary });
  }, [clientId, loading, provider, configured, verifiedPrimary]);

  useEffect(() => {
    if (!primary) return;
    onPrimaryChangeRef.current?.(primary.email, primary.display_name || null);
  }, [primary]);

  const connectionLabel = !provider?.configured
    ? "Not Configured"
    : provider.last_error
      ? "Connection Failed"
      : provider.is_active
        ? "Connected"
        : "Not Configured";
  const connectionTone =
    connectionLabel === "Connected"
      ? "success"
      : connectionLabel === "Connection Failed"
        ? "danger"
        : "neutral";

  async function connect() {
    if ((clientId == null && !ensureClient) || !canEdit) return;
    const key = apiKey.trim();
    const hook = hookKey.trim();
    if (!rotating && key.length < 10) {
      setNotice({ tone: "danger", text: "Enter the client's SendGrid API key." });
      return;
    }
    if (!rotating && !hook) {
      setNotice({ tone: "danger", text: "Enter the Event Webhook verification key." });
      return;
    }
    if (rotating && !key && !hook) {
      setNotice({ tone: "danger", text: "Enter a new API key, a new webhook key, or both." });
      return;
    }
    setBusy("connect");
    setNotice(null);
    try {
      const body: { api_key?: string; webhook_verification_key?: string } = {};
      if (key) body.api_key = key;
      if (hook) body.webhook_verification_key = hook;
      const id = clientId ?? (await ensureClient!());
      const status = await upsertClientEmailProvider(id, body);
      loadSeq.current += 1;
      setLoadError("");
      setProvider(status);
      setApiKey("");
      setHookKey("");
      setRotating(false);
      setNotice({
        tone: "success",
        text: "SendGrid credentials saved. They are stored by the server and are not shown again.",
      });
      onRefreshClient?.();
    } catch (err) {
      setNotice({ tone: "danger", text: errorText(err, "Could not save SendGrid credentials.") });
    } finally {
      setBusy(null);
    }
  }

  async function testConnection() {
    if (clientId == null || !canEdit) return;
    setBusy("test");
    setNotice(null);
    try {
      const status = await testClientEmailProvider(clientId);
      setProvider(status);
      setNotice(
        status.ok
          ? { tone: "success", text: "Connection test passed. SendGrid accepted the stored API key." }
          : {
              tone: "danger",
              text: status.error || status.last_error || "Connection test failed.",
            },
      );
    } catch (err) {
      setNotice({ tone: "danger", text: errorText(err, "Connection test failed.") });
    } finally {
      setBusy(null);
    }
  }

  async function disconnect() {
    if (clientId == null || !canEdit) return;
    setBusy("disconnect");
    setNotice(null);
    try {
      const status = await deleteClientEmailProvider(clientId);
      setProvider(status);
      setNotice({
        tone: "warning",
        text: "SendGrid disconnected. Collection email that needs this client's account will stay blocked until it is connected again.",
      });
      onRefreshClient?.();
    } catch (err) {
      setNotice({ tone: "danger", text: errorText(err, "Could not disconnect SendGrid.") });
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  }

  async function toggleRow(row: PayflowSenderIdentity) {
    if (clientId == null || !canEdit) return;
    if (row.is_enabled && row.is_primary) {
      setNotice({
        tone: "warning",
        text: "Set another verified sender as Primary before disabling the Primary sender.",
      });
      return;
    }
    const eligible = sorted.filter(
      (item) => item.is_enabled && item.verification_status === "verified",
    );
    if (
      emailEnabled &&
      row.is_enabled &&
      row.verification_status === "verified" &&
      eligible.length <= 1
    ) {
      setNotice({
        tone: "warning",
        text: "This is the last verified and enabled sender. Add or enable another before disabling it.",
      });
      return;
    }
    setBusy(`toggle:${row.id}`);
    setNotice(null);
    try {
      const updated = await toggleClientSenderIdentity(clientId, row.id, !row.is_enabled);
      setIdentities((prev) => sortIdentities(prev.map((item) => (item.id === updated.id ? updated : item))));
      onRefreshClient?.();
    } catch (err) {
      setNotice({ tone: "danger", text: errorText(err, "Could not update this sender.") });
    } finally {
      setBusy(null);
    }
  }

  async function makePrimary(row: PayflowSenderIdentity) {
    if (clientId == null || !canEdit) return;
    if (row.verification_status !== "verified") {
      setNotice({ tone: "warning", text: "Only a verified From email can be Primary." });
      return;
    }
    setBusy(`primary:${row.id}`);
    setNotice(null);
    try {
      await setPrimaryClientSenderIdentity(clientId, row.id);
      await reload();
      setNotice({ tone: "success", text: `${row.email} is now the Primary sender.` });
      onRefreshClient?.();
    } catch (err) {
      setNotice({ tone: "danger", text: errorText(err, "Could not set the Primary sender.") });
    } finally {
      setBusy(null);
    }
  }

  async function move(row: PayflowSenderIdentity, dir: -1 | 1) {
    if (clientId == null || !canEdit) return;
    const index = sorted.findIndex((item) => item.id === row.id);
    const swapWith = sorted[index + dir];
    if (!swapWith) return;
    const next = [...sorted];
    next[index] = swapWith;
    next[index + dir] = row;
    setBusy(`move:${row.id}`);
    try {
      const updated: PayflowSenderIdentity[] = [];
      for (let i = 0; i < next.length; i += 1) {
        const order = (i + 1) * 10;
        if (next[i].failover_order === order) {
          updated.push(next[i]);
          continue;
        }
        updated.push(
          await updateClientSenderIdentity(clientId, next[i].id, { failover_order: order }),
        );
      }
      setIdentities(sortIdentities(updated));
    } catch (err) {
      setNotice({ tone: "danger", text: errorText(err, "Could not change failover order.") });
    } finally {
      setBusy(null);
    }
  }

  async function remove(row: PayflowSenderIdentity) {
    if (clientId == null || !canEdit) return;
    if (row.is_primary && sorted.length > 1) {
      setNotice({
        tone: "warning",
        text: "Set another sender as Primary before deleting the Primary sender.",
      });
      setConfirm(null);
      return;
    }
    setBusy(`delete:${row.id}`);
    try {
      await deleteClientSenderIdentity(clientId, row.id);
      setNotice({ tone: "success", text: `${row.email} was removed.` });
      await reload();
      onRefreshClient?.();
    } catch (err) {
      setNotice({ tone: "danger", text: errorText(err, "Could not delete this sender.") });
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  }

  async function checkStatus(row: PayflowSenderIdentity) {
    if (clientId == null || !canEdit) return;
    setBusy(`verify:${row.id}`);
    setNotice(null);
    try {
      await verifyClientSenderIdentity(clientId, row.id);
      await reload();
      setNotice({ tone: "success", text: `Verification refreshed for ${row.domain}.` });
      onRefreshClient?.();
    } catch (err) {
      setNotice({ tone: "danger", text: errorText(err, "DNS verification failed.") });
      await reload();
    } finally {
      setBusy(null);
    }
  }

  if (clientId == null && !ensureClient) {
    return (
      <div id="email-senders" className="rounded-lg border border-border bg-card p-4 text-[12px] text-muted-foreground">
        Save the client first. SendGrid and From addresses are stored on the client record.
      </div>
    );
  }

  return (
    <div id="email-senders" className="space-y-4">
      <div className="rounded-lg border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[13px] font-semibold text-foreground">SendGrid Integration</p>
            <p className="text-[11px] text-muted-foreground">
              One SendGrid account per client — shared by all sender emails.
            </p>
          </div>
          <StatusPill tone={connectionTone} dot>
            {connectionLabel}
          </StatusPill>
        </div>
        <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-2 text-[12px] sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Provider</dt>
            <dd className="font-medium">{provider?.provider || "SendGrid"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Last Connection Check</dt>
            <dd className="font-medium">
              {provider?.last_checked_at
                ? new Date(provider.last_checked_at).toLocaleString()
                : "—"}
            </dd>
          </div>
          {configured && !rotating ? (
            <>
              <div>
                <dt className="text-muted-foreground">API Key</dt>
                <dd className="font-medium">Configured</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Webhook Verification Key</dt>
                <dd className="font-medium">
                  {provider?.has_webhook_verification_key ? "Configured" : "Not configured"}
                </dd>
              </div>
            </>
          ) : null}
          <div className="sm:col-span-2">
            <dt className="text-muted-foreground">Event Webhook URL</dt>
            <dd className="flex min-w-0 items-center gap-1 font-mono text-[11px]">
              <span className="truncate">{webhookUrl}</span>
              <CopyButton text={webhookUrl} />
            </dd>
          </div>
        </dl>
        {provider?.last_error ? (
          <p className={`mt-3 rounded-md border px-3 py-2 text-[12px] ${noticeClass("danger")}`}>
            {provider.last_error}
          </p>
        ) : null}
        {(!configured || rotating) && canEdit ? (
          <div className="mt-3 space-y-3 border-t border-border pt-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="API Key">
                <input
                  type="password"
                  autoComplete="off"
                  value={apiKey}
                  onChange={(event) => setApiKey(event.target.value)}
                  placeholder={rotating ? "New API key (leave blank to keep)" : "SG.xxxxxxxx"}
                  className="h-9 w-full rounded-md border border-border bg-card px-3 text-[13px] outline-none focus:border-primary"
                />
              </Field>
              <Field label="Webhook Verification Key">
                <input
                  type="password"
                  autoComplete="off"
                  value={hookKey}
                  onChange={(event) => setHookKey(event.target.value)}
                  placeholder={
                    rotating ? "New verification key (leave blank to keep)" : "Signed Event Webhook public key"
                  }
                  className="h-9 w-full rounded-md border border-border bg-card px-3 text-[13px] outline-none focus:border-primary"
                />
              </Field>
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              In SendGrid, create an API key under <b>Settings → API Keys</b> with Mail Send access.
              Under <b>Settings → Mail Settings → Event Webhook</b>, paste the Event Webhook URL
              above, enable Signed Event Webhook, and copy its verification key here. Keys are sent
              once to the server and encrypted. This screen never shows them again.
              {clientId == null ? " Connecting saves this client as a Draft." : ""}
            </p>
            <div className="flex flex-wrap gap-2">
              <Btn variant="primary" onClick={() => void connect()} disabled={busy === "connect"}>
                {busy === "connect"
                  ? "Saving…"
                  : rotating
                    ? "Save new credentials"
                    : "Connect SendGrid"}
              </Btn>
              {rotating ? (
                <Btn
                  variant="ghost"
                  onClick={() => {
                    setRotating(false);
                    setApiKey("");
                    setHookKey("");
                  }}
                >
                  Cancel
                </Btn>
              ) : null}
            </div>
          </div>
        ) : null}
        {configured && !rotating && canEdit ? (
          <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3">
            <Btn onClick={() => void testConnection()} disabled={busy === "test"}>
              {busy === "test" ? "Testing…" : "Test connection"}
            </Btn>
            <Btn
              onClick={() => {
                setApiKey("");
                setHookKey("");
                setRotating(true);
              }}
            >
              Rotate credentials
            </Btn>
            <Btn variant="danger" onClick={() => setConfirm({ kind: "disconnect" })}>
              Disconnect
            </Btn>
          </div>
        ) : null}
      </div>

      <div className="rounded-lg border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[13px] font-semibold text-foreground">Sender Email Addresses</p>
            <p className="text-[11px] text-muted-foreground">
              {sorted.length} total · {sorted.filter((row) => row.verification_status === "verified").length}{" "}
              verified · {sorted.filter((row) => row.is_enabled).length} enabled
            </p>
          </div>
          {canEdit ? (
            <Btn variant="primary" disabled={!configured} onClick={() => setEditing("new")}>
              Add Sender Email
            </Btn>
          ) : null}
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
          PayFlow uses the Primary sender by default. Alternative verified and enabled senders are
          selected when the Primary sender is unavailable and communication remains permitted.
        </p>
        {!configured ? (
          <p className={`mt-3 rounded-md border px-3 py-2 text-[12px] ${noticeClass("info")}`}>
            Connect SendGrid before adding sender emails.
          </p>
        ) : null}
        {emailEnabled && requireVerifiedPrimary && configured && !verifiedPrimary ? (
          <p className={`mt-3 rounded-md border px-3 py-2 text-[12px] ${noticeClass("warning")}`}>
            Email is on, but there is no verified Primary sender. Activation stays blocked until
            SendGrid is connected and a verified Primary exists.
          </p>
        ) : null}
        {loading ? <p className="mt-3 text-[12px] text-muted-foreground">Loading senders…</p> : null}
        {loadError ? (
          <p className={`mt-3 rounded-md border px-3 py-2 text-[12px] ${noticeClass("danger")}`}>
            {loadError}
          </p>
        ) : null}
        {notice ? (
          <p className={`mt-3 rounded-md border px-3 py-2 text-[12px] ${noticeClass(notice.tone)}`}>
            {notice.text}
          </p>
        ) : null}
        {!loading && configured && sorted.length === 0 ? (
          <p className="mt-3 text-[12px] text-muted-foreground">No sender emails yet.</p>
        ) : null}
        {sorted.length > 0 ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-[12px]">
              <thead className="text-muted-foreground">
                <tr>
                  {["From email", "Display name", "Domain", "Verification", "Role", "Order", "Enabled", ""].map(
                    (head) => (
                      <th key={head} className="px-2 py-2 font-medium">
                        {head}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {sorted.map((row, index) => (
                  <tr key={row.id} className="border-t border-border">
                    <td className="px-2 py-2 font-medium">{row.email}</td>
                    <td className="px-2 py-2">{row.display_name || "—"}</td>
                    <td className="px-2 py-2 text-muted-foreground">{row.domain}</td>
                    <td className="px-2 py-2">
                      <StatusPill tone={verificationTone(busy === `verify:${row.id}` ? "verifying" : row.verification_status)}>
                        {verificationLabel(busy === `verify:${row.id}` ? "verifying" : row.verification_status)}
                      </StatusPill>
                    </td>
                    <td className="px-2 py-2">
                      {row.is_primary ? <StatusPill tone="info">Primary</StatusPill> : "Secondary"}
                    </td>
                    <td className="px-2 py-2 tabular">
                      <span className="inline-flex items-center gap-1">
                        {row.failover_order}
                        {canEdit ? (
                          <>
                            <button
                              type="button"
                              aria-label={`Move ${row.email} up`}
                              disabled={index === 0 || busy != null}
                              className="px-1 text-muted-foreground hover:text-primary disabled:opacity-30"
                              onClick={() => void move(row, -1)}
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              aria-label={`Move ${row.email} down`}
                              disabled={index === sorted.length - 1 || busy != null}
                              className="px-1 text-muted-foreground hover:text-primary disabled:opacity-30"
                              onClick={() => void move(row, 1)}
                            >
                              ↓
                            </button>
                          </>
                        ) : null}
                      </span>
                    </td>
                    <td className="px-2 py-2">
                      <button
                        type="button"
                        disabled={!canEdit || busy === `toggle:${row.id}`}
                        aria-pressed={row.is_enabled}
                        aria-label={`Toggle ${row.email}`}
                        onClick={() => void toggleRow(row)}
                        className={`relative h-5 w-9 rounded-full transition-colors disabled:opacity-50 ${
                          row.is_enabled ? "bg-primary" : "border border-border bg-secondary"
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 size-4 rounded-full bg-card shadow-sm ${
                            row.is_enabled ? "left-[18px]" : "left-0.5"
                          }`}
                        />
                      </button>
                    </td>
                    <td className="px-2 py-2">
                      <div className="flex flex-wrap gap-x-2 gap-y-1">
                        <button type="button" className="text-primary hover:underline" onClick={() => setDnsFor(row)}>
                          DNS
                        </button>
                        {canEdit ? (
                          <>
                            <button
                              type="button"
                              className="text-primary hover:underline"
                              onClick={() => void checkStatus(row)}
                            >
                              Check status
                            </button>
                            <button type="button" className="text-primary hover:underline" onClick={() => setEditing(row)}>
                              Edit
                            </button>
                            {!row.is_primary ? (
                              <button
                                type="button"
                                className="text-primary hover:underline"
                                onClick={() => void makePrimary(row)}
                              >
                                Set primary
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="text-destructive hover:underline"
                              onClick={() => setConfirm({ kind: "delete", identity: row })}
                            >
                              Delete
                            </button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      {canEdit && clientId != null ? (
        <SenderHistory clientId={clientId} changed={[provider, identities]} />
      ) : null}

      {editing && clientId != null ? (
        <SenderDialog
          clientId={clientId}
          identities={sorted}
          sender={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async (saved) => {
            setEditing(null);
            await reload();
            onRefreshClient?.();
            if (saved.verification_status !== "verified") setDnsFor(saved);
          }}
          onError={(text) => setNotice({ tone: "danger", text })}
        />
      ) : null}

      {dnsFor ? (
        <DnsDialog
          identity={sorted.find((row) => row.id === dnsFor.id) || dnsFor}
          siblings={sorted.filter((row) => row.domain === dnsFor.domain)}
          checking={busy === `verify:${dnsFor.id}`}
          canEdit={canEdit}
          onCheck={() => void checkStatus(dnsFor)}
          onClose={() => setDnsFor(null)}
        />
      ) : null}

      <Modal
        open={confirm != null}
        title={
          confirm?.kind === "disconnect"
            ? "Disconnect SendGrid?"
            : confirm?.kind === "delete"
              ? "Delete this sender?"
              : ""
        }
        description={
          confirm?.kind === "disconnect"
            ? "Email that depends on this client's SendGrid account stops until it is connected again. Sender rows stay on the client."
            : confirm?.kind === "delete"
              ? "Past communications keep the From address they were sent with. The server remains the authority if this sender is still required."
              : undefined
        }
        onClose={() => {
          if (!busy) setConfirm(null);
        }}
        footer={
          <div className="mt-2 flex justify-end gap-2">
            <Btn variant="ghost" onClick={() => setConfirm(null)} disabled={busy != null}>
              Cancel
            </Btn>
            <Btn
              variant="danger"
              disabled={busy != null}
              onClick={() => {
                if (confirm?.kind === "disconnect") void disconnect();
                if (confirm?.kind === "delete") void remove(confirm.identity);
              }}
            >
              {confirm?.kind === "disconnect" ? "Disconnect" : "Delete"}
            </Btn>
          </div>
        }
      >
        <span className="sr-only">Confirm</span>
      </Modal>
    </div>
  );
}

function formatStamp(value: string) {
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

/** Reloads when `changed` (the provider status and the senders) is replaced. */
function SenderHistory({ clientId, changed }: { clientId: number; changed: [unknown, unknown] }) {
  const [items, setItems] = useState<PayflowSenderHistoryItem[]>([]);
  const [open, setOpen] = useState(false);
  const [provider, identities] = changed;

  useEffect(() => {
    let cancelled = false;
    getClientSenderHistory(clientId)
      .then((res) => {
        if (!cancelled) setItems(res.items || []);
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [clientId, provider, identities]);

  if (items.length === 0) return null;
  return (
    <div className="mt-3">
      <button
        type="button"
        aria-expanded={open}
        className="text-[12px] font-medium text-primary hover:underline"
        onClick={() => setOpen((v) => !v)}
      >
        {open ? "Hide" : "Show"} sender change history ({items.length})
      </button>
      {open ? (
        <ul className="mt-2 divide-y divide-border rounded-md border border-border text-[12px]">
          {items.map((item, i) => (
            <li key={`${item.at}-${i}`} className="flex flex-wrap justify-between gap-2 px-3 py-2">
              <span className="min-w-0 break-words">
                <b>{item.action}</b>
                {item.previous ? (
                  <>
                    {" · "}
                    <span className="text-muted-foreground line-through">{item.previous}</span>
                  </>
                ) : null}
                {item.next ? ` → ${item.next}` : null}
              </span>
              <span className="text-muted-foreground">
                {item.user} · {formatStamp(item.at)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function SenderDialog({
  clientId,
  identities,
  sender,
  onClose,
  onSaved,
  onError,
}: {
  clientId: number;
  identities: PayflowSenderIdentity[];
  sender: PayflowSenderIdentity | null;
  onClose: () => void;
  onSaved: (row: PayflowSenderIdentity) => void;
  onError: (message: string) => void;
}) {
  const [email, setEmail] = useState(sender?.email || "");
  const [name, setName] = useState(sender?.display_name || "");
  const [order, setOrder] = useState(String(sender?.failover_order ?? (identities.length + 1) * 10));
  const [asPrimary, setAsPrimary] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const domain = domainOfEmail(email);
  const sibling = identities.find(
    (row) => row.domain === domain && row.verification_status === "verified" && row.id !== sender?.id,
  );

  async function submit() {
    const address = email.trim().toLowerCase();
    if (!sender && !isSenderEmail(address)) {
      setErr("Enter a valid email address, for example collections@client.com.");
      return;
    }
    if (
      identities.some((row) => row.email.toLowerCase() === address && row.id !== sender?.id)
    ) {
      setErr("This From email is already configured for the client.");
      return;
    }
    if (!name.trim()) {
      setErr("Display name is required.");
      return;
    }
    const failover = Number(order);
    if (!Number.isInteger(failover) || failover < 1) {
      setErr("Failover order must be a whole number of 1 or more.");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const saved = sender
        ? await updateClientSenderIdentity(clientId, sender.id, {
            display_name: name.trim(),
            failover_order: failover,
          })
        : await createClientSenderIdentity(clientId, {
            email: address,
            display_name: name.trim(),
            failover_order: failover,
            is_primary: Boolean(asPrimary && sibling),
          });
      onSaved(saved);
    } catch (error) {
      const text = errorText(error, "Could not save this sender.");
      setErr(text);
      onError(text);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      title={sender ? "Edit sender email" : "Add sender email"}
      description="Sender emails use this client's SendGrid account. They do not have separate API keys."
      onClose={onClose}
      footer={
        <div className="mt-2 flex justify-end gap-2">
          <Btn variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Btn>
          <Btn variant="primary" onClick={() => void submit()} disabled={busy}>
            {busy ? "Saving…" : sender ? "Save changes" : "Add sender"}
          </Btn>
        </div>
      }
    >
      <div className="space-y-3">
        <Field label="From email address">
          <TextInput
            value={email}
            onChange={(value) => {
              setEmail(value);
              setErr("");
            }}
            placeholder="payments@yourdomain.com"
            disabled={!!sender}
          />
        </Field>
        <Field label="Display name">
          <TextInput value={name} onChange={setName} placeholder="Collections Team" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Domain">
            <TextInput value={domain} onChange={() => undefined} disabled />
          </Field>
          <Field label="Failover order">
            <TextInput value={order} onChange={setOrder} />
          </Field>
        </div>
        {domain && isSenderEmail(email) ? (
          <p className={`rounded-md border px-3 py-2 text-[12px] ${sibling ? noticeClass("success") : noticeClass("info")}`}>
            {sibling
              ? `${domain} is already verified. This address reuses that DNS setup.`
              : `${domain} needs the DNS records returned by SendGrid. This address cannot send until that domain is verified.`}
          </p>
        ) : null}
        {!sender ? (
          <label className={`flex items-center gap-2 text-[12px] ${sibling ? "" : "opacity-60"}`}>
            <input
              type="checkbox"
              checked={asPrimary && Boolean(sibling)}
              disabled={!sibling}
              onChange={(event) => setAsPrimary(event.target.checked)}
            />
            Set as Primary {sibling ? "" : "(available once this domain is verified)"}
          </label>
        ) : null}
        {err ? <p className="text-[12px] text-destructive">{err}</p> : null}
      </div>
    </Modal>
  );
}

function DnsDialog({
  identity,
  siblings,
  checking,
  canEdit,
  onCheck,
  onClose,
}: {
  identity: PayflowSenderIdentity;
  siblings: PayflowSenderIdentity[];
  checking: boolean;
  canEdit: boolean;
  onCheck: () => void;
  onClose: () => void;
}) {
  const records = Array.isArray(identity.dns_records) ? identity.dns_records : [];
  const status = checking ? "verifying" : identity.verification_status;
  const all = records
    .map((row) => `${dnsRecordType(row)}\t${row.host || ""}\t${dnsRecordValue(row)}`)
    .join("\n");
  return (
    <Modal
      open
      size="xl"
      title={`DNS authentication · ${identity.domain}`}
      description="One authentication covers every sender email on this domain."
      onClose={onClose}
      footer={
        <div className="mt-2 flex justify-end gap-2">
          <Btn onClick={() => void navigator.clipboard?.writeText(all)} disabled={!records.length}>
            Copy all records
          </Btn>
          {canEdit ? (
            <Btn variant="primary" disabled={checking} onClick={onCheck}>
              {checking ? "Checking…" : "Check status"}
            </Btn>
          ) : null}
        </div>
      }
    >
      <div className="space-y-3 text-[12px]">
        <div className="grid gap-2 sm:grid-cols-3">
          <div>
            <p className="text-muted-foreground">Verification status</p>
            <StatusPill tone={verificationTone(status)}>{verificationLabel(status)}</StatusPill>
          </div>
          <div>
            <p className="text-muted-foreground">Last verification check</p>
            <p className="font-medium">
              {identity.last_verified_at ? new Date(identity.last_verified_at).toLocaleString() : "Never"}
            </p>
          </div>
          <div>
            <p className="text-muted-foreground">Addresses on this domain</p>
            <p className="font-medium">{siblings.map((row) => row.email).join(", ") || identity.email}</p>
          </div>
        </div>
        {identity.last_error ? (
          <p className={`rounded-md border px-3 py-2 ${noticeClass("danger")}`}>{identity.last_error}</p>
        ) : null}
        <p className="leading-relaxed text-muted-foreground">
          Add these records at the client's DNS host. PayFlow does not change DNS. Propagation can
          take up to 48 hours. These rows are the records returned for this sender.
        </p>
        {records.length === 0 ? (
          <p className="text-muted-foreground">No DNS records have been returned yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full min-w-[560px] text-[12px]">
              <thead>
                <tr className="bg-surface text-left text-muted-foreground">
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Host / name</th>
                  <th className="px-3 py-2">Value</th>
                  <th className="px-3 py-2">Valid</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {records.map((row, index) => (
                  <DnsRow key={`${row.host || "host"}-${index}`} row={row} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
}

function DnsRow({ row }: { row: PayflowDnsRecord }) {
  const value = dnsRecordValue(row);
  const host = row.host || "";
  return (
    <tr className="border-t border-border">
      <td className="px-3 py-2 font-medium">{dnsRecordType(row)}</td>
      <td className="px-3 py-2 font-mono text-[11px]">{host || "—"}</td>
      <td className="px-3 py-2 font-mono text-[11px] break-all">{value || "—"}</td>
      <td className="px-3 py-2">{row.valid == null || row.valid === "" ? "—" : String(row.valid)}</td>
      <td className="px-2">
        <CopyButton text={`${host} ${value}`.trim()} />
      </td>
    </tr>
  );
}

/**
 * Case detail: who the next email to this customer comes from. The current sender is what
 * GET /accounts/{id}/sender-override says; it is never worked out from past messages.
 */
export function CaseEmailSenderPanel({
  clientId,
  override,
  overrideFailed,
  emailConsent,
  emailEligibility,
}: {
  clientId: number;
  /** null while loading, or when the override could not be read (see overrideFailed). */
  override: PayflowAccountSenderOverride | null;
  overrideFailed: boolean;
  emailConsent?: boolean | null;
  emailEligibility?: string | null;
}) {
  const [identities, setIdentities] = useState<PayflowSenderIdentity[] | null>(null);
  const [thirdParty, setThirdParty] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setIdentities(null);
    setError("");
    getPayflowClient(clientId)
      .then((client) => {
        if (cancelled) return;
        const key = `${client.client_type || ""} ${client.client_type_label || ""}`.toLowerCase();
        setThirdParty(key.includes("third"));
      })
      .catch(() => {
        if (!cancelled) setThirdParty(false);
      });
    listClientSenderIdentities(clientId)
      .then((res) => {
        if (!cancelled) setIdentities(sortIdentities(res.items || []));
      })
      .catch((err) => {
        if (!cancelled) setError(errorText(err, "Could not load sender identities."));
      });
    return () => {
      cancelled = true;
    };
  }, [clientId]);

  const sendable = (identities || []).filter(
    (row) => row.is_enabled && row.verification_status === "verified",
  );
  const primary = (identities || []).find((row) => row.is_primary) || null;
  const primaryReady = sendable.some((row) => row.is_primary);

  let current = "—";
  let type = "—";
  let reason = "—";
  if (override?.active) {
    current = override.current_email || "—";
    type = "Account-Level Override";
    reason = override.reason_label || override.reason || "—";
  } else if (overrideFailed) {
    current = "Could not be loaded";
  } else if (override && identities) {
    if (primary && primaryReady) {
      current = primary.email;
      type = "Primary";
      reason = "Verified Primary sender of this client";
    } else if (thirdParty) {
      current = "PayFlow operator address";
      reason = "Used until this client has a verified Primary sender";
    } else if (sendable.length > 0) {
      current = "Chosen when the email is sent";
      reason = "The Primary sender is not available, so the next eligible sender is used";
    } else {
      current = "No eligible sender";
      reason = "No verified, enabled sender on this client";
    }
  }

  const consent =
    emailConsent === false
      ? "Suppressed: no email consent"
      : emailEligibility || (emailConsent ? "Eligible: no opt-out on record" : "—");

  const rows: [string, string][] = [
    [
      "Client Primary Sender",
      identities ? primary?.email || "Not set" : error ? "Could not be loaded" : "Loading…",
    ],
    ["Current / Resolved Sender", current],
    ["Selection Type", type],
    ["Selection Reason", reason],
    ["Email Consent / Eligibility", consent],
  ];
  if (override?.effective_at) rows.push(["Last Updated", formatStamp(override.effective_at)]);

  return (
    <Panel
      title="Email Sender Information"
      description="Read-only. Sender changes here never alter the client's Primary sender or other customers."
    >
      {error ? <p className="mb-2 text-[12px] text-destructive">{error}</p> : null}
      <dl className="space-y-2 text-[12px]">
        {rows.map(([label, value]) => (
          <div key={label} className="grid grid-cols-[150px_minmax(0,1fr)] gap-3">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-medium break-words text-foreground">{value}</dd>
          </div>
        ))}
      </dl>
      {override?.active ? (
        <div className="mt-3 rounded-md border border-border bg-surface p-3 text-[12px]">
          <p className="mb-1.5 font-semibold">Account-level sender override</p>
          <p className="break-words">
            <span className="text-muted-foreground">Previous:</span> {override.previous_email || "—"}
          </p>
          <p className="break-words">
            <span className="text-muted-foreground">Current:</span> {override.current_email || "—"}
          </p>
          <p>
            <span className="text-muted-foreground">Effective:</span>{" "}
            {override.effective_at ? formatStamp(override.effective_at) : "—"} ·{" "}
            <StatusPill tone="info">Active</StatusPill>
          </p>
        </div>
      ) : null}
    </Panel>
  );
}

export function ExpectedFromNote({
  clientId,
  thirdParty,
}: {
  clientId?: number | null;
  thirdParty?: boolean;
}) {
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    if (clientId == null) return;
    let cancelled = false;
    listClientSenderIdentities(clientId)
      .then((res) => {
        if (cancelled) return;
        const primary = (res.items || []).find(
          (row) => row.is_primary && row.is_enabled && row.verification_status === "verified",
        );
        setEmail(primary?.email || null);
      })
      .catch(() => {
        if (!cancelled) setEmail(null);
      });
    return () => {
      cancelled = true;
    };
  }, [clientId]);

  const expected = email || (thirdParty ? "PayFlow operator address" : "No verified Primary sender");

  return (
    <p className="mt-2 text-[11.5px] text-muted-foreground">
      Expected From: {expected}. Final sender selection happens on the server at send time.
    </p>
  );
}
