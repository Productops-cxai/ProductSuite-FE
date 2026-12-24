import { useState } from "react";
import { exportReplyAiEvaluation } from "../../../api/replies";
import { usePayFlowAccess } from "../../../context/PayFlowAccessContext";
import { Btn, Panel } from "../lovable/payflow-ui";
import { replyErrorText } from "./reply-format";

/** Supervisors: what the AI suggested next to what the agent sent. `clientId` empty: every client. */
export function ReplyAiExportPanel({ clientId }: { clientId?: number }) {
  const { hasPermission, hasClientPermission } = usePayFlowAccess();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [exporting, setExporting] = useState<"csv" | "json" | null>(null);
  const [error, setError] = useState("");

  const allowed = clientId
    ? hasClientPermission("view_ai_audit_trail", clientId)
    : hasPermission("view_ai_audit_trail");
  if (!allowed) return null;

  async function download(format: "csv" | "json") {
    if (from && to && from > to) {
      setError("The start date must be before the end date.");
      return;
    }
    setExporting(format);
    setError("");
    try {
      const { blob, fileName } = await exportReplyAiEvaluation({
        format,
        client_id: clientId,
        date_from: from || undefined,
        date_to: to || undefined,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(replyErrorText(err, "Export failed. Please try again."));
    } finally {
      setExporting(null);
    }
  }

  return (
    <Panel
      className="mb-5"
      title="Customer reply AI evaluation"
      description="One row per agent reply: what the AI suggested next to what the agent sent. Personal details are hidden."
      action={
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex h-9 items-center gap-1.5 rounded-md border border-border bg-card px-2.5">
            <span className="text-[11px] font-medium text-muted-foreground">Sent</span>
            <input
              type="date"
              aria-label="Sent from"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="bg-transparent text-[13px] text-foreground outline-none"
            />
            <span className="text-[11px] font-medium text-muted-foreground">to</span>
            <input
              type="date"
              aria-label="Sent to"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="bg-transparent text-[13px] text-foreground outline-none"
            />
          </div>
          <Btn disabled={exporting !== null} onClick={() => void download("csv")}>
            {exporting === "csv" ? "Exporting…" : "Download CSV"}
          </Btn>
          <Btn disabled={exporting !== null} onClick={() => void download("json")}>
            {exporting === "json" ? "Exporting…" : "Download JSON"}
          </Btn>
        </div>
      }
    >
      <p className="text-[12px] text-muted-foreground">
        Uses the client selected above. Leave the dates empty to include every reply, up to the latest 5,000.
      </p>
      {error ? (
        <p role="alert" className="mt-2 text-[12px] text-destructive">
          {error}
        </p>
      ) : null}
    </Panel>
  );
}
