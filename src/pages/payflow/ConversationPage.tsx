import { Link, useParams } from "react-router-dom";
import { ReplyWorkspace } from "../../components/payflow/replies/ReplyWorkspace";
import { Btn, EmptyState } from "../../components/payflow/lovable/payflow-ui";

export function PayFlowConversationPage() {
  const { conversationId } = useParams<{ conversationId: string }>();
  const id = Number(conversationId);
  if (!Number.isFinite(id) || id <= 0) {
    return (
      <EmptyState
        title="Conversation not available"
        description="This link does not point at a customer conversation."
        action={
          <Link to="/payflow/comms?tab=replies">
            <Btn>Back to Customer Replies</Btn>
          </Link>
        }
      />
    );
  }
  return <ReplyWorkspace conversationId={id} />;
}
