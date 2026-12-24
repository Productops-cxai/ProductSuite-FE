import { useState, type ReactNode } from "react";
import { asReplyError, holdWorkflow, resumeWorkflow } from "../../../api/replies";
import { Modal } from "../../ui/Modal";
import { Btn, Field, SelectInput, StatusPill, TextArea } from "../lovable/payflow-ui";
import { fmtDateTime, replyErrorText } from "./reply-format";
import type { ConversationHold, ConversationWorkflow } from "../../../types/replies";
import { HOLD_REASONS } from "../../../types/replies";

export function WorkflowHoldCard({
  accountId,
  workflow,
  hold,
  canHold,
  canResume,
  onChanged,
  onReload,
  bare = false,
}: {
  accountId: number;
  workflow?: ConversationWorkflow | null;
  hold?: ConversationHold | null;
  canHold: boolean;
  canResume: boolean;
  onChanged?: (next: { workflow: ConversationWorkflow; hold: ConversationHold | null }) => void;
  /** Someone else was faster: load the current state. */
  onReload?: () => void;
  bare?: boolean;
}) {
  const [dialog, setDialog] = useState<"hold" | "resume" | null>(null);
  const [reason, setReason] = useState("");
  const [remarks, setRemarks] = useState("");
  const [touched, setTouched] = useState(false);
  const [reasonError, setReasonError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  async function confirmHold() {
    setTouched(true);
    setReasonError("");
    if (!reason) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await holdWorkflow(accountId, reason, remarks.trim());
      onChanged?.({ workflow: res.workflow, hold: res.hold ?? null });
      setDialog(null);
      setReason("");
      setRemarks("");
      setTouched(false);
      setNotice({ ok: true, text: "Workflow placed on hold. Scheduled communications are suspended." });
    } catch (err) {
      const parsed = asReplyError(err);
      if (parsed?.code === "invalid_reason") {
        setReasonError(parsed.message);
        return;
      }
      setNotice({ ok: false, text: replyErrorText(err, "Could not place the workflow on hold.") });
      setDialog(null);
      if (parsed?.status === 409) onReload?.();
    } finally {
      setBusy(false);
    }
  }

  async function confirmResume() {
    setBusy(true);
    setNotice(null);
    try {
      const res = await resumeWorkflow(accountId);
      onChanged?.({ workflow: res.workflow, hold: res.hold ?? null });
      setDialog(null);
      setNotice({ ok: true, text: "Workflow resumed. Scheduled communications will continue." });
    } catch (err) {
      setNotice({ ok: false, text: replyErrorText(err, "Could not resume the workflow.") });
      setDialog(null);
      if (asReplyError(err)?.status === 409) onReload?.();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={bare ? "" : "rounded-lg border border-border bg-card p-3.5"}>
      {!bare ? <p className="text-eyebrow mb-1.5">Active Workflow</p> : null}
      {hold ? (
        <p className="mb-2 rounded-md border border-warning/30 bg-warning/10 px-2.5 py-1.5 text-[12px] font-semibold text-foreground">
          Workflow On Hold — {hold.reason}
        </p>
      ) : null}
      <dl className="divide-y divide-border/60">
        <Line label="Workflow">{workflow?.name || "—"}</Line>
        <Line label="Status">
          <StatusPill tone={hold ? "warning" : workflow?.status === "Active" ? "success" : "neutral"} dot>
            {hold ? "Workflow On Hold" : workflow?.status || "—"}
          </StatusPill>
        </Line>
        {hold ? (
          <>
            <Line label="Hold Reason">
              {hold.reason}
              {hold.remarks ? (
                <span className="block font-normal text-muted-foreground">{hold.remarks}</span>
              ) : null}
            </Line>
            <Line label="Held By">{hold.held_by || "—"}</Line>
            <Line label="Held Since">{fmtDateTime(hold.held_since)}</Line>
          </>
        ) : null}
        <Line label="Next Scheduled Communication">
          {hold ? "Suspended" : workflow?.next_scheduled || "—"}
        </Line>
        {!hold && workflow?.next_scheduled_at ? (
          <Line label="Scheduled">{fmtDateTime(workflow.next_scheduled_at)}</Line>
        ) : null}
      </dl>
      {notice ? (
        <p
          role="status"
          className={`mt-2 rounded-md border px-2.5 py-1.5 text-[12px] ${
            notice.ok
              ? "border-success/20 bg-success/10 text-success"
              : "border-destructive/20 bg-destructive/10 text-destructive"
          }`}
        >
          {notice.text}
        </p>
      ) : null}
      <div className="mt-3">
        {hold ? (
          canResume ? (
            <Btn
              onClick={() => {
                setNotice(null);
                setDialog("resume");
              }}
            >
              Resume Workflow
            </Btn>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              You do not have permission to resume workflows for this client.
            </p>
          )
        ) : canHold ? (
          <Btn
            onClick={() => {
              setNotice(null);
              setDialog("hold");
            }}
          >
            Flag &amp; Hold Workflow
          </Btn>
        ) : !workflow?.name ? (
          <p className="text-[11px] text-muted-foreground">There is no active workflow to hold.</p>
        ) : (
          <p className="text-[11px] text-muted-foreground">
            You do not have permission to hold workflows for this client.
          </p>
        )}
      </div>

      <Modal
        open={dialog === "hold"}
        onClose={() => !busy && setDialog(null)}
        title="Flag & Hold Workflow"
        description="Scheduled collection communications for this workflow enrollment will be temporarily suspended. Permitted manual customer responses will remain available."
        footer={
          <div className="flex justify-end gap-2">
            <Btn onClick={() => setDialog(null)} disabled={busy}>
              Cancel
            </Btn>
            <Btn variant="primary" onClick={() => void confirmHold()} disabled={busy}>
              {busy ? "Holding…" : "Confirm Hold"}
            </Btn>
          </div>
        }
      >
        <div className="space-y-3">
          <Field label="Reason for Hold">
            <SelectInput
              value={reason || "Select a reason"}
              options={["Select a reason", ...HOLD_REASONS]}
              onChange={(v) => {
                setReasonError("");
                setReason(v === "Select a reason" ? "" : v);
              }}
            />
            {reasonError ? <p className="mt-1 text-[11px] text-destructive">{reasonError}</p> : null}
            {touched && !reason ? (
              <p className="mt-1 text-[11px] text-destructive">Select a reason to place the workflow on hold.</p>
            ) : null}
          </Field>
          <Field label="Additional Remarks (optional)">
            <TextArea value={remarks} onChange={(v) => setRemarks(v.slice(0, 2000))} rows={3} />
          </Field>
        </div>
      </Modal>

      <Modal
        open={dialog === "resume"}
        onClose={() => !busy && setDialog(null)}
        title="Resume Workflow"
        description="Confirm that the customer inquiry has been resolved. The workflow will resume only if current payment, compliance and communication eligibility checks permit it."
        footer={
          <div className="flex justify-end gap-2">
            <Btn onClick={() => setDialog(null)} disabled={busy}>
              Cancel
            </Btn>
            <Btn variant="primary" onClick={() => void confirmResume()} disabled={busy}>
              {busy ? "Resuming…" : "Confirm Resume"}
            </Btn>
          </div>
        }
      >
        <p className="text-[13px] text-muted-foreground">
          After a resume at most one waiting message goes out, not everything that was missed.
        </p>
      </Modal>
    </div>
  );
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 py-1.5 text-[12px]">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium break-words text-foreground">{children}</dd>
    </div>
  );
}
