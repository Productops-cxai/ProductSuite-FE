import { useEffect, useState } from "react";
import { ApiError } from "../../../api/client";
import { getEmailSubjectDetails } from "../../../api/emailSubjects";
import { formatCount, formatRate, formatWhen } from "../../../lib/emailSubjectFormat";
import { Modal } from "../../ui/Modal";
import { FilterSelect, StatusPill } from "../lovable/payflow-ui";
import type { EmailSubjectDetails, EmailSubjectFilters } from "../../../types/emailSubjects";
import { EmailInsightPanel } from "./EmailInsightPanel";
import { MeasuredMetrics } from "./MeasuredMetrics";
import { SubjectTrendChart } from "./SubjectTrendChart";

export function EmailSubjectDetailsModal({
  filters,
  subjectKey,
  onSubjectKey,
  onClose,
}: {
  filters: EmailSubjectFilters;
  subjectKey: string | null;
  onSubjectKey: (subjectKey: string) => void;
  onClose: () => void;
}) {
  const [period, setPeriod] = useState<"daily" | "weekly">("daily");
  const [variationIndex, setVariationIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState<EmailSubjectDetails | null>(null);

  useEffect(() => {
    setPeriod("daily");
    setVariationIndex(0);
  }, [subjectKey]);

  const filterKey = JSON.stringify(filters);
  useEffect(() => {
    if (!subjectKey) {
      setData(null);
      setError("");
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    getEmailSubjectDetails(filters, subjectKey, period)
      .then((response) => {
        if (!cancelled) setData(response);
      })
      .catch((err) => {
        if (!cancelled) {
          setData(null);
          setError(err instanceof ApiError ? err.detail : "Could not load this subject.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // filterKey is the stable identity of `filters`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subjectKey, period, filterKey]);

  const variation = data?.variations[variationIndex] || data?.variations[0];
  const stages = data?.reminder_stages?.length ? data.reminder_stages.join(" / ") : "Reminder stage not recorded";

  return (
    <Modal
      open={!!subjectKey}
      onClose={onClose}
      size="2xl"
      showClose
      title={data?.subject || "Subject details"}
      description={subjectKey ? `Subject analysis · ${stages}` : undefined}
      footer={
        <div className="mt-2 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-200 px-3 py-1.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50"
          >
            Close
          </button>
        </div>
      }
    >
      {loading && !data ? (
        <div className="h-40 animate-pulse rounded-lg bg-slate-100" />
      ) : null}
      {error ? (
        <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>
      ) : null}
      {data ? (
        <div className="space-y-5 text-slate-800">
          {data.contexts.length > 0 ? (
            <p className="text-[12px] text-slate-500">{data.contexts.join(" · ")}</p>
          ) : null}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {(
              [
                ["Sent", data.summary.sent],
                ["Delivered", data.summary.delivered],
                ["Unique Opens", data.summary.opens],
                ["Unique Clicks", data.summary.clicks],
                ["Payment Initiated", data.summary.initiated],
                ["Completed Payments", data.summary.completed],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="border-b border-slate-200 pb-3">
                <p className="text-xs text-slate-500">{label}</p>
                <p className="tabular mt-1 text-xl font-semibold">{formatCount(value)}</p>
              </div>
            ))}
          </div>
          <p className="text-xs leading-relaxed text-slate-500">
            Open tracking is an estimate due to privacy protections and automated email-client activity.
            Payments count successful transactions, not amounts. Attribution: last payment-link click
            within {data.measurement.attribution_window_days} days; one subject per transaction.
          </p>

          <section className="border-t border-slate-200 pt-4">
            <h4 className="text-sm font-semibold">Communication-to-Payment Funnel</h4>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {data.funnel.map((step) => (
                <div key={step.label}>
                  <p className="truncate text-xs text-slate-500">{step.label}</p>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${Math.min(100, step.pct_of_sent * 100)}%` }}
                    />
                  </div>
                  <p className="tabular mt-1 text-xs">{formatRate(step.pct_of_sent)} of sent</p>
                </div>
              ))}
            </div>
          </section>

          <section className="border-t border-slate-200 pt-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold">Performance Trend</h4>
              <FilterSelect
                label="Group by"
                className="w-auto"
                value={period}
                onChange={(value) => setPeriod(value === "weekly" ? "weekly" : "daily")}
                options={[
                  { value: "daily", label: "Daily" },
                  { value: "weekly", label: "Weekly" },
                ]}
              />
            </div>
            {loading ? <p className="text-[12px] text-slate-500">Updating chart…</p> : null}
            <SubjectTrendChart
              series={[
                { label: "Unique opens", points: data.trend.map((point) => ({ date: point.date, value: point.opens })) },
                { label: "Unique clicks", points: data.trend.map((point) => ({ date: point.date, value: point.clicks })) },
                { label: "Completed payments", points: data.trend.map((point) => ({ date: point.date, value: point.payments })) },
              ]}
              emptyLabel="No daily or weekly points for this subject in the selected dates."
            />
            <p className="mt-1 text-xs text-slate-500">
              Estimated opens · Unique clicks · Completed payments
            </p>
          </section>

          <section className="grid gap-5 border-t border-slate-200 pt-4 sm:grid-cols-3">
            <Breakdown title="By Client" rows={data.breakdown.by_client} />
            <Breakdown title="By Workflow" rows={data.breakdown.by_workflow} />
            <Breakdown title="By Reminder Stage" rows={data.breakdown.by_stage} />
          </section>

          <section className="border-t border-slate-200 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold">Sample Email Preview</h4>
              <StatusPill>
                {data.variations.length} body {data.variations.length === 1 ? "variation" : "variations"}
              </StatusPill>
            </div>
            {data.variations.length === 0 ? (
              <p className="mt-2 text-[12.5px] text-slate-500">No body variations were stored for this subject.</p>
            ) : (
              <>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {data.variations.map((item, index) => (
                    <button
                      key={`${item.id ?? item.label}-${index}`}
                      type="button"
                      onClick={() => setVariationIndex(index)}
                      className={
                        index === variationIndex
                          ? "rounded-full bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white"
                          : "rounded-full border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600"
                      }
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                {variation ? (
                  <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <p className="text-[12px] text-slate-500">
                      {[variation.origin, variation.language, variation.reminder_stage].filter(Boolean).join(" · ")}
                    </p>
                    <p className="mt-1 text-[13px] font-medium">
                      Subject: {variation.subject || data.subject}
                    </p>
                    {variation.body ? (
                      <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap font-sans text-[12.5px] leading-relaxed text-slate-700">
                        {variation.body}
                      </pre>
                    ) : (
                      <p className="mt-2 text-[12.5px] text-slate-500">
                        No template body. This version was sent by hand.
                      </p>
                    )}
                    <p className="mt-2 text-[11px] text-slate-400">
                      First used {formatWhen(variation.first_used_at)} · Last used {formatWhen(variation.last_used_at)}
                    </p>
                    <div className="mt-2">
                      <MeasuredMetrics metrics={variation} compact />
                    </div>
                  </div>
                ) : null}
                <p className="mt-3 text-xs text-slate-500">
                  Results combine distinct bodies sharing this subject; their content is not identical.
                </p>
              </>
            )}
          </section>

          <section className="border-t border-slate-200 pt-4">
            <h4 className="text-sm font-semibold">Similar Reminder Subjects</h4>
            {data.similar.length === 0 ? (
              <p className="mt-2 text-[12.5px] text-slate-500">No comparable subjects in the selected context.</p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
                {data.similar.map((row) => (
                  <li key={row.subject_key}>
                    <button
                      type="button"
                      className="flex w-full items-start justify-between gap-3 px-3 py-2 text-left hover:bg-slate-50"
                      onClick={() => onSubjectKey(row.subject_key)}
                    >
                      <span>
                        <span className="block text-[13px] font-medium">{row.subject}</span>
                        <span className="block text-[11px] text-slate-500">
                          {[
                            (row.reminder_stages || []).join(", "),
                            `${formatCount(row.delivered)} delivered`,
                            `${formatRate(row.open_rate)} estimated opens`,
                            `${formatRate(row.click_rate)} clicks`,
                            `${formatCount(row.completed)} completed payments`,
                            `${formatRate(row.conversion)} conversion`,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs font-medium text-primary">View Details</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="border-t border-slate-200 pt-4">
            <h4 className="text-sm font-semibold text-ai">AI Insight</h4>
            <EmailInsightPanel
              label="Generate AI insights"
              request={{ ...filters, scope: "subject", subject_key: data.subject_key, search: undefined }}
            />
            <p className="mt-2 text-xs text-slate-500">
              Observed associations are not causal: client mix, reminder timing and body variations also
              affect results.
            </p>
          </section>
        </div>
      ) : null}
    </Modal>
  );
}

function Breakdown({
  title,
  rows,
}: {
  title: string;
  rows: { label: string; delivered: number; completed: number; conversion: number }[];
}) {
  return (
    <div className="rounded-lg border border-slate-200 p-3">
      <h4 className="text-[12.5px] font-semibold">{title}</h4>
      {rows.length === 0 ? (
        <p className="mt-2 text-[12px] text-slate-500">None in this selection.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {rows.map((row) => (
            <li key={`${title}-${row.label}`} className="text-[12px]">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-medium">{row.label}</span>
                <span className="tabular text-slate-500">{formatRate(row.conversion)}</span>
              </div>
              <p className="text-[11px] text-slate-400">
                {formatCount(row.delivered)} delivered · {formatCount(row.completed)} payments
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
