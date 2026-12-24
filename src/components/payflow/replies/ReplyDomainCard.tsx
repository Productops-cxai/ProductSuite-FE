import { useEffect, useState } from "react";
import {
  asReplyError,
  getClientReplyDomain,
  getClientReplyDomainHistory,
  setupClientReplyDomain,
  testClientReplyDomain,
} from "../../../api/replies";
import { usePayFlowAccess } from "../../../context/PayFlowAccessContext";
import { Btn, Field, StatusPill, TextInput } from "../lovable/payflow-ui";
import { fmtDateTime, replyErrorText } from "./reply-format";
import type { ReplyDomain, ReplyDomainHistoryItem } from "../../../types/replies";
import type { Tone } from "../lovable/payflow-ui";

const TEST_WINDOW_MS = 15 * 60 * 1000;
const MX_WARNING =
  "Add this MX record to the designated reply subdomain only. Do not modify the MX records of your main company domain, as this may disrupt existing email services.";

const NOT_SET_UP: ReplyDomain = { status: "not_set_up", warning: "" };

const STATUS_LABEL: Record<string, string> = {
  not_set_up: "Not Set Up",
  dns_pending: "DNS Pending",
  testing: "Testing",
  verified: "Verified",
  failed: "Failed",
};

function statusLabel(status: string) {
  return STATUS_LABEL[status] || status.replace(/_/g, " ");
}

function statusTone(status: string): Tone {
  if (status === "verified") return "success";
  if (status === "failed") return "danger";
  if (status === "testing") return "info";
  if (status === "not_set_up") return "neutral";
  return "warning";
}

/** Without a saved client (Add Client) the card shows its starting state. */
export function ReplyDomainCard({ clientId }: { clientId?: number | null }) {
  const { hasClientPermission } = usePayFlowAccess();
  const canManage = clientId != null && hasClientPermission("edit_client", clientId);
  const [loaded, setDomain] = useState<ReplyDomain | null>(null);
  const domain = loaded ?? (clientId == null ? NOT_SET_UP : null);
  const [history, setHistory] = useState<ReplyDomainHistoryItem[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [publicKey, setPublicKey] = useState("");
  const [keyOpen, setKeyOpen] = useState(false);
  const [keyError, setKeyError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [progress, setProgress] = useState(0);

  /** `keepError`: reload after a failed action without wiping its message. */
  async function load(keepError = false) {
    if (clientId == null) return;
    try {
      const next = await getClientReplyDomain(clientId);
      if (next.status === "not_applicable") {
        setHidden(true);
        return;
      }
      setDomain(next);
      setHidden(false);
      if (!keepError) setError("");
    } catch (err) {
      const parsed = asReplyError(err);
      if (parsed?.code === "third_party_client" || parsed?.code === "not_applicable") {
        setHidden(true);
        return;
      }
      if (!keepError) setError(replyErrorText(err, "Could not load the reply domain."));
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  useEffect(() => {
    if (!canManage || clientId == null) {
      setHistory([]);
      return;
    }
    let cancelled = false;
    getClientReplyDomainHistory(clientId)
      .then((res) => {
        if (!cancelled) setHistory(res.items || []);
      })
      .catch(() => {
        if (!cancelled) setHistory([]);
      });
    return () => {
      cancelled = true;
    };
  }, [canManage, clientId, domain?.status, domain?.verified_at, domain?.last_error]);

  useEffect(() => {
    if (domain?.status !== "testing") return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      if (Date.now() - started > TEST_WINDOW_MS) {
        window.clearInterval(timer);
        return;
      }
      void load();
    }, 10_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [domain?.status, clientId]);

  useEffect(() => {
    if (domain?.status !== "testing") {
      setProgress(0);
      return;
    }
    const tick = () => {
      const started = domain.test_started_at ? Date.parse(domain.test_started_at) : Date.now();
      const elapsed = Number.isNaN(started) ? 0 : Date.now() - started;
      setProgress(Math.min(100, Math.round((elapsed / TEST_WINDOW_MS) * 100)));
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [domain?.status, domain?.test_started_at]);

  async function setup() {
    if (clientId == null) return;
    setBusy(true);
    setError("");
    setKeyError("");
    try {
      setDomain(await setupClientReplyDomain(clientId, showKey ? publicKey.trim() : undefined));
      setKeyOpen(false);
      setPublicKey("");
    } catch (err) {
      const parsed = asReplyError(err);
      if (parsed?.code === "third_party_client") {
        setHidden(true);
        return;
      }
      if (parsed?.code === "sendgrid_permission_missing" || parsed?.code === "invalid_public_key") {
        setKeyOpen(true);
        setKeyError(parsed.message);
      } else {
        setError(replyErrorText(err, "Could not set up the reply domain."));
      }
      await load(true);
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    if (clientId == null) return;
    setBusy(true);
    setError("");
    try {
      setDomain(await testClientReplyDomain(clientId));
    } catch (err) {
      setError(replyErrorText(err, "Could not send the test email."));
      await load(true);
    } finally {
      setBusy(false);
    }
  }

  async function copy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
    } catch {
      setCopied("");
    }
  }

  if (hidden) return null;
  if (!domain) {
    return error ? <p className="text-[12px] text-destructive lg:col-span-2">{error}</p> : null;
  }

  const dedicatedActive = Boolean(domain.hostname && domain.active_hostname && domain.hostname === domain.active_hostname);
  const testing = domain.status === "testing";
  const retrySetup = domain.failed_stage === "setup";
  const showKey =
    keyOpen || (domain.status === "failed" && domain.error_code === "sendgrid_permission_missing");

  return (
    <div className="rounded-lg border border-border bg-card p-4 lg:col-span-2" id="reply-domain">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[13px] font-semibold text-foreground">Reply Domain</p>
          <p className="text-[11px] text-muted-foreground">
            Where customer replies to this Client&apos;s emails are received. Uses the existing SendGrid connection.
          </p>
        </div>
        <StatusPill tone={statusTone(domain.status)} dot>
          {statusLabel(domain.status)}
        </StatusPill>
      </div>

      <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-2 text-[12px] sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">Reply Domain (generated, read-only)</dt>
          <dd className="font-mono">{domain.hostname || "Available once the primary sender's domain is verified"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Currently Active Reply Domain</dt>
          <dd className="font-mono">
            {domain.active_hostname ? `${domain.active_hostname} ` : ""}
            <span className="font-sans text-muted-foreground">
              {domain.active_hostname ? "· " : ""}
              {dedicatedActive ? "Client domain" : "PayFlow default"}
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Verified Date and Time</dt>
          <dd className="font-medium">{domain.verified_at ? fmtDateTime(domain.verified_at) : "—"}</dd>
        </div>
        {domain.last_error ? (
          <div>
            <dt className="text-muted-foreground">Failure Reason</dt>
            <dd className="font-medium text-destructive" title={domain.error_code || undefined}>
              {domain.last_error}
            </dd>
          </div>
        ) : null}
      </dl>

      <div className="mt-3 space-y-3">
        <p
          className={`rounded-md border px-2.5 py-1.5 text-[12px] ${
            dedicatedActive
              ? "border-success/30 bg-success/10 text-foreground"
              : "border-info/30 bg-info/10 text-foreground"
          }`}
        >
          {dedicatedActive
            ? "New PayFlow communications will use the Client's verified reply domain."
            : "Replies to new PayFlow communications are currently routed through the PayFlow default reply domain."}
        </p>
        {domain.status === "failed" && dedicatedActive ? (
          <p className="rounded-md border border-warning/30 bg-warning/10 px-2.5 py-1.5 text-[12px]">
            The latest attempt failed. {domain.active_hostname} stays active and keeps receiving replies.
          </p>
        ) : null}

        {domain.mx && domain.status !== "not_set_up" ? (
          <>
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full min-w-[520px] text-[12px]">
                <thead>
                  <tr className="bg-surface text-left text-muted-foreground">
                    <th className="px-3 py-2 font-medium">Record Type</th>
                    <th className="px-3 py-2 font-medium">Host</th>
                    <th className="px-3 py-2 font-medium">Value</th>
                    <th className="px-3 py-2 font-medium">Priority</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-t border-border">
                    <td className="px-3 py-2 font-medium">MX</td>
                    <td className="px-3 py-2 font-mono text-[11px]">
                      <span className="inline-flex items-center gap-1">
                        {domain.mx.host}
                        <CopyBtn label="Copy Host" copied={copied === "Host"} onCopy={() => void copy("Host", domain.mx!.host)} />
                      </span>
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px]">
                      <span className="inline-flex items-center gap-1">
                        {domain.mx.value}
                        <CopyBtn label="Copy Value" copied={copied === "Value"} onCopy={() => void copy("Value", domain.mx!.value)} />
                      </span>
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px]">
                      <span className="inline-flex items-center gap-1">
                        {domain.mx.priority}
                        <CopyBtn
                          label="Copy Priority"
                          copied={copied === "Priority"}
                          onCopy={() => void copy("Priority", String(domain.mx!.priority))}
                        />
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="rounded-md border border-warning/30 bg-warning/10 px-2.5 py-1.5 text-[12px]">
              <p>{MX_WARNING}</p>
              {domain.warning && domain.warning !== MX_WARNING ? (
                <p className="mt-1 text-[11px] text-muted-foreground">{domain.warning}</p>
              ) : null}
            </div>
            <ol className="list-decimal space-y-0.5 pl-4 text-[11px] leading-relaxed text-muted-foreground">
              <li>Sign in to the Client&apos;s DNS management provider.</li>
              <li>Add a new MX record for the reply subdomain using the Host, Value and Priority above.</li>
              <li>Save the record, then return to PayFlow and select Test.</li>
            </ol>
          </>
        ) : null}

        {testing ? (
          <div role="status" className="space-y-1.5">
            <div
              className="h-1.5 overflow-hidden rounded-full bg-secondary"
              role="progressbar"
              aria-label="Reply domain verification"
              aria-valuenow={progress}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${progress}%` }} />
            </div>
            <p className="text-[12px] text-muted-foreground">
              Reply domain verification is in progress. This test may take up to 15 minutes. DNS propagation may require additional time.
            </p>
            <p className="text-[11px] text-muted-foreground">You can leave this page; verification continues in the background.</p>
          </div>
        ) : null}
      </div>

      {error ? <p className="mt-2 text-[12px] text-destructive">{error}</p> : null}
      {showKey && canManage ? (
        <div className="mt-3 max-w-md">
          <Field label="Public key" hint="Paste the SendGrid webhook public key, then set up again.">
            <TextInput value={publicKey} onChange={setPublicKey} />
          </Field>
          {keyError ? (
            <p role="alert" className="mt-1 text-[12px] text-destructive">
              {keyError}
            </p>
          ) : null}
        </div>
      ) : null}

      {canManage ? (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3">
          {domain.status === "not_set_up" || showKey ? (
            <Btn variant="primary" disabled={busy} onClick={() => void setup()}>
              {busy ? "Working…" : "Set Up"}
            </Btn>
          ) : null}
          {domain.status === "dns_pending" || domain.status === "testing" || domain.status === "verified" ? (
            <Btn variant={domain.status === "verified" ? "secondary" : "primary"} disabled={busy || testing} onClick={() => void test()}>
              {testing ? "Testing…" : domain.status === "verified" ? "Test Again" : "Test"}
            </Btn>
          ) : null}
          {domain.status === "failed" && !showKey ? (
            <Btn variant="primary" disabled={busy} onClick={() => void (retrySetup ? setup() : test())}>
              {busy ? "Working…" : "Retry"}
            </Btn>
          ) : null}
        </div>
      ) : (
        <p className="mt-3 border-t border-border pt-3 text-[12px] text-muted-foreground">
          {clientId == null
            ? "Connect SendGrid, then add and verify a sender email. Set Up is available after that."
            : "Reply domain setup, test and retry are available only to users who can manage this client's sender settings."}
        </p>
      )}

      {canManage && history.length > 0 ? (
        <div className="mt-3">
          <button
            type="button"
            className="text-[12px] font-semibold text-primary"
            onClick={() => setShowHistory((open) => !open)}
          >
            {showHistory ? "Hide" : "Show"} reply domain history ({history.length})
          </button>
          {showHistory ? (
            <ul className="mt-2 space-y-1.5 text-[12px]">
              {history.map((item, index) => (
                <li key={`${item.at}-${item.action}-${index}`} className="rounded-md border border-border px-2.5 py-1.5">
                  <span className="font-medium text-foreground">{item.label}</span>
                  <span className="text-muted-foreground">
                    {" "}
                    · {item.actor} · {fmtDateTime(item.at)}
                    {item.hostname ? ` · ${item.hostname}` : ""}
                    {item.reason ? ` · ${item.reason}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <p className="mt-2 text-[11px] text-muted-foreground">
        {domain.active_hostname ? (
          <>
            Currently active reply domain: <span className="font-mono">{domain.active_hostname}</span>.{" "}
          </>
        ) : null}
        Sender emails and existing conversations are not changed by a failed setup or test.
      </p>
    </div>
  );
}

function CopyBtn({ label, copied, onCopy }: { label: string; copied: boolean; onCopy: () => void }) {
  return (
    <button type="button" className="font-sans text-[11px] font-semibold text-primary" aria-label={label} onClick={onCopy}>
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
