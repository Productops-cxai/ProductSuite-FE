import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { getPayflowAccount } from "../../../api/payflow";
import { getConversation } from "../../../api/replies";
import { usePayFlowAccess } from "../../../context/PayFlowAccessContext";
import { maskAllowedActions } from "../../../lib/role-preview";
import { Panel, StatusPill } from "../lovable/payflow-ui";
import { IntentBadge } from "./ReplyIntent";
import { WorkflowHoldCard } from "./WorkflowHoldCard";
import { ackMinutesLeft, ackText, ackTone, conversationStatusTone, fmtDateTime } from "./reply-format";
import type { AccountCustomerReplies, AccountWorkflowHold } from "../../../types/replies";

export function CaseRepliesPanel({
  accountId,
  replies: initialReplies,
  workflowHold: initialHold,
}: {
  accountId: number;
  replies?: AccountCustomerReplies | null;
  workflowHold?: AccountWorkflowHold | null;
}) {
  const { previewRole } = usePayFlowAccess();
  const [replies, setReplies] = useState(initialReplies);
  const [workflowHold, setWorkflowHold] = useState(initialHold);
  const [accountQuery, setAccountQuery] = useState("");

  useEffect(() => setReplies(initialReplies), [initialReplies]);
  useEffect(() => setWorkflowHold(initialHold), [initialHold]);

  // The inbox finds all conversations of an account by its reference, which the conversation carries.
  const conversationId = replies?.conversation_id;
  useEffect(() => {
    setAccountQuery("");
    if (!conversationId) return;
    let cancelled = false;
    getConversation(conversationId)
      .then((res) => {
        if (!cancelled) setAccountQuery(res.account.account_reference || res.account.case_reference || res.customer_email);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [conversationId]);

  /** What this user may do next (hold, resume) comes from the server. */
  async function reload() {
    try {
      const account = await getPayflowAccount(accountId);
      setReplies(account.customer_replies);
      setWorkflowHold(account.workflow_hold);
    } catch {
      /* the card keeps what it has */
    }
  }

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
      ai_draft: false,
      correct_intent: false,
    },
    previewRole,
  );

  const holdCard = (bare: boolean) =>
    workflowHold ? (
      <WorkflowHoldCard
        bare={bare}
        accountId={accountId}
        workflow={workflowHold.workflow}
        hold={workflowHold.hold}
        canHold={actions.hold}
        canResume={actions.resume}
        onChanged={(next) => {
          setWorkflowHold({ ...workflowHold, ...next });
          void reload();
        }}
        onReload={() => void reload()}
      />
    ) : null;

  // This user may not see customer replies: only the workflow remains.
  if (replies == null) return holdCard(false);

  const ack = replies.acknowledgment;
  const minutes = ack ? ackMinutesLeft(ack) : null;

  return (
    <Panel title="Customer Replies" description="Shared conversations with this customer.">
      {replies.total === 0 ? (
        <p className="text-[13px] text-muted-foreground">No customer replies yet.</p>
      ) : (
        <dl className="divide-y divide-border/60 text-[13px]">
          <Row label="Total Conversations" value={String(replies.total)} />
          <Row label="Latest Customer Reply" value={<span className="line-clamp-2">{replies.latest_reply || "—"}</span>} />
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
          {replies.intent ? <Row label="Customer Intent" value={<IntentBadge intent={replies.intent} />} /> : null}
        </dl>
      )}
      {replies.conversation_id ? (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] font-semibold">
          <Link to={`/payflow/comms/replies/${replies.conversation_id}`} className="text-primary hover:underline">
            View Conversation →
          </Link>
          {accountQuery ? (
            <Link
              to={`/payflow/comms?tab=replies&q=${encodeURIComponent(accountQuery)}`}
              className="text-primary hover:underline"
            >
              View all conversations ({replies.total}) →
            </Link>
          ) : null}
        </div>
      ) : null}
      {workflowHold ? <div className="mt-3 border-t border-border pt-3">{holdCard(true)}</div> : null}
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
