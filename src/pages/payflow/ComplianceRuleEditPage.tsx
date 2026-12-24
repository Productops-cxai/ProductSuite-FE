import { useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { getClientComplianceRules, getComplianceRule } from "../../api/compliance";
import { apiMessage, ComplianceNotice } from "../../components/payflow/compliance/compliance-common";
import { ComplianceRuleForm } from "../../components/payflow/ComplianceRuleForm";
import { EmptyState, PageHeader } from "../../components/payflow/lovable/payflow-ui";
import { usePayFlowAccess } from "../../context/PayFlowAccessContext";
import { draftFromApiRule, emptyComplianceDraft } from "../../lib/compliance-rule";
import type { ComplianceApiRule } from "../../types";
import type { ComplianceRuleDraft } from "../../types/compliance";

export function PayFlowComplianceRuleEditPage() {
  const { ruleId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { hasPermission, isOperationsAdmin } = usePayFlowAccess();
  const canChange = hasPermission("modify_governance");
  const clientId = ruleId ? null : Number(searchParams.get("client_id")) || null;
  const [rule, setRule] = useState<ComplianceApiRule | null>(null);
  const [initial, setInitial] = useState<ComplianceRuleDraft | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setRule(null);
    setInitial(null);
    setError("");
    if (ruleId) {
      getComplianceRule(Number(ruleId))
        .then((next) => {
          if (cancelled) return;
          setRule(next);
          setInitial(draftFromApiRule(next));
        })
        .catch((err) => {
          if (!cancelled) setError(apiMessage(err, "Failed to load the compliance rule."));
        });
    } else if (clientId) {
      // Added from a client: scope it to that client and start from its location.
      const draft = { ...emptyComplianceDraft(), client_id: clientId };
      getClientComplianceRules(clientId)
        .then(({ jurisdiction }) => {
          if (cancelled) return;
          setInitial({ ...draft, country: jurisdiction?.country || "", state: jurisdiction?.state || "" });
        })
        .catch((err) => {
          if (!cancelled) setError(apiMessage(err, "Failed to load the client."));
        });
    } else {
      setInitial(emptyComplianceDraft());
    }
    return () => {
      cancelled = true;
    };
  }, [ruleId, clientId]);

  const denied = !canChange
    ? "Your role cannot add or edit compliance rules."
    : rule?.status === "Archived"
      ? "An archived rule cannot be changed."
      : rule?.status === "Active" && !isOperationsAdmin
        ? "Only an Operations Admin can change an active rule."
        : "";

  return (
    <>
      <PageHeader
        breadcrumb={[
          { label: "Compliance Rules", to: "/payflow/compliance-rules" },
          ...(ruleId
            ? [{ label: rule?.code || "Rule", to: `/payflow/compliance-rules/${ruleId}` }, { label: "Edit" }]
            : [{ label: "New Rule" }]),
        ]}
        title={ruleId ? rule?.name || "Edit Compliance Rule" : "Add Compliance Rule"}
        description={rule ? `${rule.code} · Version ${rule.version}` : undefined}
      />
      <ComplianceNotice />
      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : denied ? (
        <EmptyState title={denied} />
      ) : !initial ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <ComplianceRuleForm
          key={ruleId || `new-${clientId ?? ""}`}
          rule={rule ?? undefined}
          initial={initial}
          onSaved={(saved) =>
            navigate(`/payflow/compliance-rules/${saved.id}`, { state: { savedStatus: saved.status } })
          }
        />
      )}
    </>
  );
}
