import { useEffect, useState } from "react";
import { getPayflowClient, updatePayflowClient } from "../../../api/payflow";
import { usePayFlowAccess } from "../../../context/PayFlowAccessContext";
import { Btn, Field, TextArea, ToggleRow } from "../lovable/payflow-ui";
import { fmtDateTime } from "./reply-format";
import { DEFAULT_ACK_TEMPLATE, type InboundReplySettings } from "../../../types/replies";

const DEFAULTS: InboundReplySettings = {
  enabled: false,
  wait_minutes: 30,
  template: DEFAULT_ACK_TEMPLATE,
};

/** What the API accepts. Throws when the text is missing. */
export function acknowledgmentPayload(settings: InboundReplySettings) {
  if (settings.enabled && !settings.template.trim()) {
    throw new Error("Add the acknowledgment text before turning it on.");
  }
  return {
    enabled: settings.enabled,
    wait_minutes: Math.min(1440, Math.max(1, Math.round(Number(settings.wait_minutes) || 1))),
    template: settings.template.trim(),
  };
}

export function InboundReplySettingsCard({
  clientId,
  draftValue,
  onDraftChange,
}: {
  clientId?: number | null;
  /** Add Client: the values live in the wizard and are saved together with the client. */
  draftValue?: InboundReplySettings | null;
  onDraftChange?: (settings: InboundReplySettings) => void;
}) {
  const { hasClientPermission } = usePayFlowAccess();
  const inWizard = Boolean(onDraftChange);
  const canSave =
    inWizard ||
    (clientId != null &&
      (hasClientPermission("edit_client", clientId) ||
        hasClientPermission("modify_client_configuration", clientId)));
  const [saved, setSaved] = useState<InboundReplySettings>(DEFAULTS);
  const settings = inWizard ? draftValue ?? DEFAULTS : saved;
  const setSettings = (next: InboundReplySettings) =>
    onDraftChange ? onDraftChange(next) : setSaved(next);
  const [loading, setLoading] = useState(!inWizard);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (inWizard || clientId == null) return;
    let cancelled = false;
    getPayflowClient(clientId)
      .then((client) => {
        if (cancelled) return;
        const saved = client.inbound_reply_settings;
        setSaved({
          enabled: Boolean(saved?.enabled),
          wait_minutes: saved?.wait_minutes || 30,
          template: saved?.template || DEFAULT_ACK_TEMPLATE,
          approved_by: saved?.approved_by,
          approved_at: saved?.approved_at,
        });
      })
      .catch(() => {
        if (!cancelled) setError("Could not load acknowledgment settings.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [clientId, inWizard]);

  async function save() {
    if (clientId == null) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const payload = acknowledgmentPayload(settings);
      const client = await updatePayflowClient(clientId, {
        inbound_reply_settings: payload,
      });
      const saved = client.inbound_reply_settings;
      setSettings({
        enabled: Boolean(saved?.enabled),
        wait_minutes: saved?.wait_minutes || payload.wait_minutes,
        template: saved?.template || settings.template,
        approved_by: saved?.approved_by,
        approved_at: saved?.approved_at,
      });
      setMessage("Acknowledgment settings saved. PayFlow sends this text; this screen does not.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save acknowledgment settings.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p className="text-[12px] text-muted-foreground lg:col-span-2">Loading acknowledgment settings…</p>;

  return (
    <div className="lg:col-span-2">
      <p className="text-eyebrow mb-2">Inbound Reply Settings</p>
      <div className="grid gap-4 rounded-lg border border-border bg-card p-4 lg:grid-cols-2">
        <div className="space-y-3">
          <ToggleRow
            label="Automated Acknowledgment"
            description="Send a predefined acknowledgment when no agent has replied within the waiting period."
            checked={settings.enabled}
            disabled={!canSave}
            onChange={(enabled) => setSettings({ ...settings, enabled })}
          />
          {settings.enabled ? (
            <>
              <Field label="Acknowledgment Waiting Period (minutes)" hint="A whole number from 1 to 1440. Default: 30 minutes.">
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={settings.wait_minutes}
                  onChange={(e) =>
                    setSettings({ ...settings, wait_minutes: Number(e.target.value) })
                  }
                  disabled={!canSave}
                  className="h-9 w-full rounded-md border border-border bg-card px-3 text-[13px] outline-none focus:border-primary"
                />
              </Field>
              <Field label="Standard Acknowledgment Template">
                <TextArea
                  value={settings.template}
                  rows={4}
                  disabled={!canSave}
                  onChange={(template) => setSettings({ ...settings, template })}
                />
              </Field>
            </>
          ) : null}
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Only the predefined acknowledgment is sent automatically. All personalized customer responses require an authorized agent to send them.
          </p>
          {settings.approved_by ? (
            <p className="text-[11px] text-muted-foreground">
              Last saved by {settings.approved_by}
              {settings.approved_at ? ` · ${fmtDateTime(settings.approved_at)}` : ""}
            </p>
          ) : null}
          {error ? <p className="text-[12px] text-destructive">{error}</p> : null}
          {message ? <p className="text-[12px] text-success">{message}</p> : null}
          {inWizard ? null : (
            <Btn variant="primary" disabled={busy || !canSave} onClick={() => void save()}>
              {busy ? "Saving…" : "Save acknowledgment"}
            </Btn>
          )}
        </div>
        <div>
          <p className="text-eyebrow mb-2">Acknowledgment preview</p>
          {settings.enabled ? (
            <div className="rounded-lg border border-dashed border-border-strong bg-surface p-3 text-[12px]">
              <p className="font-medium text-foreground">Re: your message</p>
              <p className="mt-1.5 leading-relaxed whitespace-pre-wrap text-muted-foreground">
                {settings.template || "Add a template to preview it."}
              </p>
              <p className="mt-2 text-[11px] text-muted-foreground">
                Sent {settings.wait_minutes || 30} minutes after a customer reply if no agent has responded.
              </p>
            </div>
          ) : (
            <p className="rounded-lg border border-border bg-surface p-3 text-[12px] text-muted-foreground">
              Automated acknowledgment is off. Customer replies show acknowledgment status as Not Applicable.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
