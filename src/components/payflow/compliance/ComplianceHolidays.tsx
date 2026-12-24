import { useEffect, useState } from "react";
import {
  deleteComplianceHoliday,
  listComplianceHolidays,
  saveComplianceHoliday,
} from "../../../api/compliance";
import { usePayFlowAccess } from "../../../context/PayFlowAccessContext";
import { WEEKDAYS } from "../../../lib/compliance-rule";
import type { ComplianceHoliday } from "../../../types/compliance";
import { ConfirmDelete } from "../../ui/ConfirmDelete";
import {
  Btn,
  DataTable,
  EmptyState,
  Field,
  SelectInput,
  TabBar,
  Td,
  TextInput,
  ToggleRow,
  Tr,
} from "../lovable/payflow-ui";
import { apiMessage, controlClass, useComplianceCatalog, useJurisdiction } from "./compliance-common";

const VIEWS = ["List", "Calendar"] as const;

interface HolidayDraft {
  id: number | null;
  name: string;
  date: string;
  country: string;
  state: string;
  recurring: boolean;
  source: string;
}

const EMPTY: HolidayDraft = { id: null, name: "", date: "", country: "", state: "", recurring: false, source: "" };

function thisMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function MonthView({ holidays }: { holidays: ComplianceHoliday[] }) {
  const [month, setMonth] = useState(thisMonth);
  const [year, number] = month.split("-").map(Number);
  const days = new Date(Date.UTC(year, number, 0)).getUTCDate();
  const offset = new Date(Date.UTC(year, number - 1, 1)).getUTCDay();
  const shift = (delta: number) =>
    setMonth(new Date(Date.UTC(year, number - 1 + delta, 1)).toISOString().slice(0, 7));

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <Btn onClick={() => shift(-1)}>
          <span aria-hidden>‹</span>
          <span className="sr-only">Previous month</span>
        </Btn>
        <span className="text-sm font-semibold text-foreground">
          {new Date(Date.UTC(year, number - 1, 1)).toLocaleDateString(undefined, {
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          })}
        </span>
        <Btn onClick={() => shift(1)}>
          <span aria-hidden>›</span>
          <span className="sr-only">Next month</span>
        </Btn>
      </div>
      <div className="grid grid-cols-7">
        {WEEKDAYS.map((day) => (
          <span key={day} className="p-2 text-center text-xs text-muted-foreground">
            {day}
          </span>
        ))}
        {Array.from({ length: offset + days }, (_, index) => {
          const day = index - offset + 1;
          const date = `${month}-${String(day).padStart(2, "0")}`;
          const hits =
            day > 0
              ? holidays.filter((item) =>
                  item.recurring ? item.date.slice(5) === date.slice(5) : item.date === date,
                )
              : [];
          return (
            <div key={index} className="min-h-20 min-w-0 border border-border p-1.5 text-xs">
              {day > 0 ? day : null}
              {hits.map((item) => (
                <p
                  key={item.id}
                  title={[item.name, item.country, item.state].filter(Boolean).join(" · ")}
                  className="mt-1 bg-warning/10 p-1 text-[10px] break-words text-warning-foreground"
                >
                  {item.name}
                </p>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ComplianceHolidays() {
  const { isOperationsAdmin } = usePayFlowAccess();
  const { countries } = useComplianceCatalog();
  const [holidays, setHolidays] = useState<ComplianceHoliday[] | null>(null);
  const [view, setView] = useState<(typeof VIEWS)[number]>("List");
  const [draft, setDraft] = useState<HolidayDraft>(EMPTY);
  const [removing, setRemoving] = useState<ComplianceHoliday | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const { states } = useJurisdiction(draft.country);
  const patch = (partial: Partial<HolidayDraft>) => setDraft((current) => ({ ...current, ...partial }));

  useEffect(() => {
    let cancelled = false;
    listComplianceHolidays()
      .then((res) => {
        if (!cancelled) setHolidays(res.holidays || []);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(apiMessage(err, "Failed to load the holiday calendar."));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function keep(saved: ComplianceHoliday) {
    setHolidays((current) =>
      [...(current || []).filter((item) => item.id !== saved.id), saved].sort((a, b) =>
        a.date.localeCompare(b.date),
      ),
    );
  }

  async function save() {
    setBusy(true);
    setError("");
    const { id, ...body } = draft;
    try {
      keep(await saveComplianceHoliday({ ...body, name: body.name.trim(), source: body.source.trim() }, id));
      setDraft({ ...draft, id: null, name: "", source: "" });
    } catch (err) {
      setError(apiMessage(err, "The restricted date could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!removing) return;
    setBusy(true);
    setError("");
    try {
      await deleteComplianceHoliday(removing.id);
      setHolidays((current) => (current || []).filter((item) => item.id !== removing.id));
      if (draft.id === removing.id) setDraft(EMPTY);
    } catch (err) {
      setError(apiMessage(err, "The restricted date could not be removed."));
    } finally {
      setRemoving(null);
      setBusy(false);
    }
  }

  if (loadError) return <p className="text-sm text-destructive">{loadError}</p>;
  if (!holidays) return <p className="text-sm text-muted-foreground">Loading the holiday calendar…</p>;

  return (
    <div className="space-y-5">
      <TabBar tabs={VIEWS} active={view} onChange={setView} />
      {view === "Calendar" ? (
        <MonthView holidays={holidays} />
      ) : holidays.length === 0 ? (
        <EmptyState title="No restricted dates yet" />
      ) : (
        <DataTable minWidth={650} head={["Restricted date", "Name", "Jurisdiction", "Source", "Actions"]}>
          {holidays.map((item) => (
            <Tr key={item.id}>
              <Td>
                {item.date}
                {item.recurring ? <p className="text-xs text-muted-foreground">Recurring annually</p> : null}
              </Td>
              <Td className="max-w-[220px] whitespace-normal">{item.name}</Td>
              <Td>
                {item.country}
                <p className="text-xs text-muted-foreground">{item.state || "All states / provinces"}</p>
              </Td>
              <Td className="max-w-[220px] text-xs whitespace-normal">{item.source || "—"}</Td>
              <Td>
                {isOperationsAdmin ? (
                  <div className="flex gap-1">
                    <Btn
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        setError("");
                        setDraft({ ...item, source: item.source || "" });
                      }}
                    >
                      Edit
                    </Btn>
                    <Btn variant="ghost" disabled={busy} onClick={() => setRemoving(item)}>
                      Remove
                      <span className="sr-only"> {item.name}</span>
                    </Btn>
                  </div>
                ) : (
                  "—"
                )}
              </Td>
            </Tr>
          ))}
        </DataTable>
      )}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {isOperationsAdmin ? (
        <fieldset disabled={busy} className="min-w-0 space-y-3 border-t border-border pt-5">
          <h3 className="text-sm font-semibold text-foreground">
            {draft.id == null ? "Add restricted date" : "Edit restricted date"}
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Holiday / Blackout Name">
              <TextInput value={draft.name} onChange={(name) => patch({ name })} />
            </Field>
            <Field label="Date">
              <input
                type="date"
                value={draft.date}
                onChange={(event) => patch({ date: event.target.value })}
                className={controlClass}
              />
            </Field>
            <Field label="Country">
              <SelectInput
                value={draft.country}
                options={["", ...new Set([...countries, draft.country].filter(Boolean))]}
                onChange={(country) => patch({ country, state: "" })}
              />
            </Field>
            <Field label="State / Province" hint="Leave empty for every state / province">
              <SelectInput
                value={draft.state}
                options={["", ...new Set([...states.map((item) => item.name), draft.state].filter(Boolean))]}
                onChange={(state) => patch({ state })}
              />
            </Field>
            <Field label="Source / Reason">
              <TextInput value={draft.source} onChange={(source) => patch({ source })} />
            </Field>
          </div>
          <ToggleRow
            label="Recurring annually"
            checked={draft.recurring}
            onChange={(recurring) => patch({ recurring })}
          />
          <div className="flex gap-2">
            <Btn
              variant="primary"
              disabled={busy || !draft.name.trim() || !draft.date || !draft.country || !draft.source.trim()}
              onClick={() => void save()}
            >
              Save Restricted Date
            </Btn>
            {draft.id != null ? <Btn onClick={() => setDraft(EMPTY)}>Cancel edit</Btn> : null}
          </div>
        </fieldset>
      ) : null}
      <ConfirmDelete
        open={removing != null}
        title="Remove restricted date?"
        description={removing ? `${removing.name} (${removing.date}) will no longer restrict contact.` : ""}
        confirmLabel="Remove"
        busy={busy}
        onClose={() => setRemoving(null)}
        onConfirm={() => void remove()}
      />
    </div>
  );
}
