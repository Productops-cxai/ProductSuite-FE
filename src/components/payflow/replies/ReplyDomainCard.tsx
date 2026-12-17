import { useEffect, useState } from "react";
import { asReplyError, getClientReplyDomain, setupClientReplyDomain, testClientReplyDomain } from "../../../api/replies";
import { usePayFlowAccess } from "../../../context/PayFlowAccessContext";
import { Btn, Field, StatusPill, TextInput } from "../lovable/payflow-ui";
import { fmtDateTime } from "./reply-format";
import type { ReplyDomain } from "../../../types/replies";

export function ReplyDomainCard({ clientId }: { clientId: number }) {
  const { hasClientPermission } = usePayFlowAccess();
  const canManage =
    hasClientPermission("edit_client", clientId) ||
    hasClientPermission("modify_client_configuration", clientId);
  const [domain, setDomain] = useState<ReplyDomain | null>(null);
  const [hidden, setHidden] = useState(false);
  const [publicKey, setPublicKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");

  async function load() {
    try {
      const next = await getClientReplyDomain(clientId);
      if (next.status === "not_applicable") {
        setHidden(true);
        return;
      }
      setDomain(next);
      setHidden(false);
    } catch (err) {
      const parsed = asReplyError(err);
      if (parsed?.code === "third_party_client" || parsed?.code === "not_applicable") {
        setHidden(true);
        return;
      }
      setError(parsed?.message || "Could not load the reply domain.");
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  useEffect(() => {
    if (domain?.status !== "testing") return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      if (Date.now() - started > 15 * 60 * 1000) {
        window.clearInterval(timer);
        return;
      }
      void load();
    }, 10_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [domain?.status, clientId]);

  async function setup() {
    setBusy(true);
    setError("");
    try {
      setDomain(await setupClientReplyDomain(clientId, showKey ? publicKey.trim() : undefined));
      setShowKey(false);
    } catch (err) {
      const parsed = asReplyError(err);
      setError(parsed?.message || "Could not set up the reply domain.");
      if (parsed?.code === "sendgrid_permission_missing") setShowKey(true);
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    setError("");
    try {
      setDomain(await testClientReplyDomain(clientId));
    } catch (err) {
      setError(asReplyError(err)?.message || "Could not send the test email.");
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

  if (hidden || !domain) {
    return error ? <p className="text-[12px] text-destructive lg:col-span-2">{error}</p> : null;
  }

  const tone =
    domain.status === "verified" ? "success" : domain.status === "failed" ? "danger" : domain.status === "testing" ? "info" : "warning";

  return (
    <div className="lg:col-span-2 rounded-lg border border-border bg-card p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <p className="text-eyebrow">Reply Domain</p>
        <StatusPill tone={tone}>{domain.status.replace(/_/g, " ")}</StatusPill>
      </div>
      <p className="text-[12px] text-muted-foreground">
        First Party replies use this hostname once it is verified.
        {domain.active_hostname ? ` Answers go to ${domain.active_hostname} right now.` : ""}
      </p>
      {domain.hostname ? <p className="mt-2 text-[13px] font-medium">{domain.hostname}</p> : null}
      {domain.mx ? (
        <div className="mt-3 space-y-2 text-[12px]">
          <p className="font-medium">Add this MX record on the reply subdomain only.</p>
          <CopyRow label="Host" value={domain.mx.host} copied={copied} onCopy={copy} />
          <CopyRow label="Value" value={domain.mx.value} copied={copied} onCopy={copy} />
          <p>Priority {domain.mx.priority}</p>
          {domain.warning ? (
            <p className="rounded-md border border-warning/30 bg-warning/10 px-2.5 py-1.5">{domain.warning}</p>
          ) : null}
        </div>
      ) : null}
      {domain.verified_at ? (
        <p className="mt-2 text-[12px] text-success">Verified {fmtDateTime(domain.verified_at)}</p>
      ) : null}
      {domain.last_error ? <p className="mt-2 text-[12px] text-destructive">{domain.last_error}</p> : null}
      {domain.status === "testing" ? (
        <p className="mt-2 text-[12px] text-muted-foreground">Waiting for the test email. This checks again every 10 seconds.</p>
      ) : null}
      {error ? <p className="mt-2 text-[12px] text-destructive">{error}</p> : null}
      {showKey ? (
        <div className="mt-3 max-w-md">
          <Field label="Public key" hint="Paste the SendGrid webhook public key, then set up again.">
            <TextInput value={publicKey} onChange={setPublicKey} />
          </Field>
        </div>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        {domain.status === "not_set_up" || showKey ? (
          <Btn variant="primary" disabled={busy || !canManage} onClick={() => void setup()}>
            {busy ? "Working…" : "Set up"}
          </Btn>
        ) : null}
        {domain.status === "dns_pending" || domain.status === "failed" || domain.status === "verified" ? (
          <Btn disabled={busy || !canManage} onClick={() => void test()}>
            {busy ? "Sending…" : "Test"}
          </Btn>
        ) : null}
      </div>
    </div>
  );
}

function CopyRow({
  label,
  value,
  copied,
  onCopy,
}: {
  label: string;
  value: string;
  copied: string;
  onCopy: (label: string, value: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-14 text-muted-foreground">{label}</span>
      <code className="rounded bg-surface px-2 py-0.5">{value}</code>
      <button type="button" className="font-semibold text-primary" onClick={() => onCopy(label, value)}>
        {copied === label ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
