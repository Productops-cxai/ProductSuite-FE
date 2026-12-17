import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { usePayFlowAccess } from "../../../context/PayFlowAccessContext";
import { maskAllowedActions } from "../../../lib/role-preview";
import { Panel, StatusPill } from "../lovable/payflow-ui";
import { WorkflowHoldCard } from "./WorkflowHoldCard";
import { ackMinutesLeft, ackText, ackTone, conversationStatusTone, fmtDateTime } from "./reply-format";
import type { AccountCustomerReplies, AccountWorkflowHold, ConversationHold, ConversationWorkflow } from "../../../types/replies";

export function CaseRepliesPanel({
  accountId,
  replies,
  workflowHold,
}: {
  accountId: number;
  replies?: AccountCustomerReplies | null;
  workflowHold?: AccountWorkflowHold | null;
}) {
  const { previewRole } = usePayFlowAccess();
  const actions = maskAllowedActions(
    {
      reply: false,
      close: false,
      reopen: false,
      hold: Boolean(workflowHold?.can_hold),
      resume: Boolean(workflowHold?.can_resume),
      associate: false,
      view_history: false,
      view_audit: false,
    },
    previewRole,
  );
  const [workflow, setWorkflow] = useState<ConversationWorkflow | null>(workflowHold?.workflow ?? null);
  const [hold, setHold] = useState<ConversationHold | null>(workflowHold?.hold ?? null);

  if (replies == null && !workflowHold) return null;

  const ack = replies?.acknowledgment;
  const minutes = ack ? ackMinutesLeft(ack) : null;

  return (
    <Panel title="Customer Replies" description="Shared conversations with this customer.">
      {replies == null ? null : replies.total === 0 ? (
        <p className="text-[13px] text-muted-foreground">No customer replies yet.</p>
      ) : (
        <dl className="divide-y divide-border/60 text-[13px]">
          <Row label="Total Conversations" value={String(replies.total)} />
          <Row label="Latest Customer Reply" value={replies.latest_reply || "—"} />
          <Row label="Latest Received" value={fmtDateTime(replies.latest_received_at)} />
          <Row
            label="Conversation Status"
            value={
              replies.status ? (
                <StatusPill tone={conversationStatusTone(replies.status)} dot>
                  {replies.status}
                </StatusPill>
              ) : (
                "—"
              )
            }
          />
          <Row
            label="Acknowledgment"
            value={
              ack ? (
                <StatusPill tone={ackTone(ack, minutes)}>{ackText(ack, minutes)}</StatusPill>
              ) : (
                "—"
              )
            }
          />
          <Row label="Customer Intent" value={replies.intent || "Not available yet"} />
        </dl>
      )}
      {replies?.conversation_id ? (
        <Link
          to={`/payflow/comms/replies/${replies.conversation_id}`}
          className="mt-2 inline-block text-[13px] font-semibold text-primary hover:underline"
        >
          View Conversation →
        </Link>
      ) : replies && replies.total > 0 ? (
        <Link
          to={`/payflow/comms?tab=replies`}
          className="mt-2 inline-block text-[13px] font-semibold text-primary hover:underline"
        >
          Open Customer Replies →
        </Link>
      ) : null}
      {workflowHold ? (
        <div className="mt-3 border-t border-border pt-3">
          <WorkflowHoldCard
            bare
            accountId={accountId}
            workflow={workflow}
            hold={hold}
            canHold={actions.hold}
            canResume={actions.resume}
            onChanged={(next) => {
              setWorkflow(next.workflow);
              setHold(next.hold);
            }}
          />
        </div>
      ) : null}
    </Panel>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-2">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium">{value}</dd>
    </div>
  );
}
