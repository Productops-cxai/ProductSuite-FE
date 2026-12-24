import { useState } from "react";
import { explainComplianceRule } from "../../../api/compliance";
import type { ComplianceApiRule } from "../../../types";
import { Btn } from "../lovable/payflow-ui";
import { apiMessage } from "./compliance-common";

/** Kept for the session so reopening a rule does not ask the AI again. */
const cache = new Map<string, string>();

/** Render with a `key` of rule id and version: an edited rule needs a new explanation. */
export function RuleAiExplanation({ rule }: { rule: ComplianceApiRule }) {
  const cacheKey = `${rule.id}-${rule.version}`;
  const [text, setText] = useState(cache.get(cacheKey) ?? "");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function generate() {
    setLoading(true);
    setError("");
    try {
      const res = await explainComplianceRule(rule.id);
      if (res.text) {
        cache.set(cacheKey, res.text);
        setText(res.text);
      } else {
        setError("No explanation returned.");
      }
    } catch (err) {
      setError(apiMessage(err, "Could not generate an explanation right now."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <aside className="rounded-xl border border-primary/30 bg-primary/5 p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">✦ AI explanation</h3>
        <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary uppercase">
          AI generated
        </span>
      </div>
      <p className="mb-3 text-xs text-muted-foreground">
        A plain-language summary of this rule. It may be imperfect and is not legal advice — the rule settings are
        the source of truth.
      </p>
      {text ? (
        <div className="space-y-2 text-sm">
          {text
            .split("\n")
            .filter((line) => line.trim())
            .map((line, index) =>
              /^(What it is|When it applies|What happens)\W*$/i.test(line.trim()) ? (
                <h4 key={index} className="pt-1 text-xs font-semibold text-primary">
                  {line.replace(/[:#*]/g, "").trim()}
                </h4>
              ) : (
                <p key={index} className="text-foreground/90">
                  {line}
                </p>
              ),
            )}
        </div>
      ) : !error ? (
        <p className="text-sm text-muted-foreground">{loading ? "Writing explanation…" : "No explanation yet."}</p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Btn className="mt-3" onClick={() => void generate()} disabled={loading}>
        {loading ? "Generating…" : text ? "Regenerate" : "Explain this rule"}
      </Btn>
    </aside>
  );
}
