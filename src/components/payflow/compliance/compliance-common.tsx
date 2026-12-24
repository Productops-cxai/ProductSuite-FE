import { useEffect, useState } from "react";
import { ApiError } from "../../../api/client";
import { getComplianceJurisdictions, getComplianceRuleCatalog } from "../../../api/compliance";
import { listPayflowClients } from "../../../api/payflow";
import type { ComplianceJurisdictionsResponse, PayflowClient } from "../../../types";
import type { ComplianceLocation, ComplianceRuleCatalog } from "../../../types/compliance";
import { Field, SelectInput, TextInput, type Tone } from "../lovable/payflow-ui";

export const controlClass =
  "h-9 w-full rounded-md border border-border bg-card px-3 text-[13px] text-foreground shadow-subtle outline-none transition-all focus:border-primary focus:ring-2 focus:ring-ring/15 disabled:opacity-60";

export function apiMessage(err: unknown, fallback: string) {
  return err instanceof ApiError ? err.detail : fallback;
}

export function complianceStatusTone(status: string): Tone {
  if (status === "Active") return "success";
  if (status === "Pending Approval") return "warning";
  return "neutral";
}

export function ComplianceNotice() {
  return (
    <p className="mb-5 rounded-md border border-warning/30 bg-warning/10 px-4 py-3 text-xs leading-relaxed text-warning-foreground">
      Sample configurations only · All example regulations, limits and calendars require legal validation before
      operational use.
    </p>
  );
}

/** Previous and updated record of one audit entry. */
export function CompareVersions({ before, after }: { before: unknown; after: unknown }) {
  const block = (label: string, value: unknown) => (
    <>
      <p className="text-xs font-semibold">{label}</p>
      <pre className="max-h-48 overflow-auto text-[10px] break-all whitespace-pre-wrap">
        {value == null ? "—" : JSON.stringify(value, null, 2)}
      </pre>
    </>
  );
  return (
    <details>
      <summary className="cursor-pointer text-xs text-primary">Compare versions</summary>
      <div className="max-w-[300px] space-y-2 py-2 whitespace-normal">
        {block("Previous", before)}
        {block("Updated", after)}
      </div>
    </details>
  );
}

export function useComplianceCatalog() {
  const [catalog, setCatalog] = useState<ComplianceRuleCatalog | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    getComplianceRuleCatalog()
      .then((next) => {
        if (!cancelled) setCatalog(next);
      })
      .catch((err) => {
        if (!cancelled) setError(apiMessage(err, "Failed to load the rule catalog."));
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return { catalog, countries: (catalog?.countries || []).map((item) => item.name), error };
}

/** Clients the signed-in user can open. */
export function useComplianceClients() {
  const [clients, setClients] = useState<PayflowClient[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    listPayflowClients()
      .then((res) => {
        if (!cancelled) setClients(res.clients || []);
      })
      .catch((err) => {
        if (cancelled) return;
        setClients([]);
        setError(apiMessage(err, "Failed to load clients."));
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return { clients, error };
}

/** States of a country and the known regions of a state. Blank country = nothing. */
export function useJurisdiction(country: string, state = "") {
  const key = `${country}|${state}`;
  const [loaded, setLoaded] = useState<{ key: string; data: ComplianceJurisdictionsResponse } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    setError("");
    if (!country) return;
    let cancelled = false;
    getComplianceJurisdictions(country, state)
      // A state the catalog does not list: still offer the country's own lists.
      .catch(() => getComplianceJurisdictions(country))
      .then((data) => {
        if (!cancelled) setLoaded({ key, data });
      })
      .catch((err) => {
        if (!cancelled) setError(apiMessage(err, "Could not load states and provinces."));
      });
    return () => {
      cancelled = true;
    };
  }, [country, state, key]);
  // The states only depend on the country; keep them while a state's regions load.
  const sameCountry = Boolean(country) && loaded?.key.split("|")[0] === country;
  return {
    states: (sameCountry && loaded?.data.states) || [],
    regions: (loaded?.key === key && country && loaded.data.regions) || [],
    error,
  };
}

export function ClientSelect({
  clients,
  value,
  onChange,
}: {
  clients: PayflowClient[];
  value: number | null;
  onChange: (clientId: number) => void;
}) {
  return (
    <select
      value={value ?? ""}
      onChange={(event) => onChange(Number(event.target.value))}
      aria-label="Client"
      className={controlClass}
    >
      {value == null ? <option value="">Select a client</option> : null}
      {clients.map((client) => (
        <option key={client.id} value={client.id}>
          {client.name}
        </option>
      ))}
    </select>
  );
}

export function JurisdictionFields({
  value,
  countries,
  onChange,
  showTimezone,
}: {
  value: ComplianceLocation;
  countries: string[];
  onChange: (partial: Partial<ComplianceLocation>) => void;
  showTimezone?: boolean;
}) {
  const { states, regions, error } = useJurisdiction(value.country, value.state);
  // Client records may hold a state code; the catalog lists names.
  const state =
    states.find((item) => [item.code, item.name].some((text) => text.toLowerCase() === value.state.toLowerCase()))
      ?.name ?? value.state;
  const stateNames = states.map((item) => item.name);
  const zones = [...new Set([...states.map((item) => item.timezone || ""), value.timezone, "UTC"])].filter(Boolean);
  const cities = [...new Set(regions.flatMap((item) => item.cities || []))];

  return (
    <div>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <Field label="Country">
          <SelectInput
            value={value.country}
            options={["", ...new Set([...countries, value.country].filter(Boolean))]}
            onChange={(country) => onChange({ country, state: "", region: "", city: "", postal: "", timezone: "" })}
          />
        </Field>
        <Field label="State / Province">
          <SelectInput
            value={state}
            options={["", ...stateNames, ...(state && !stateNames.includes(state) ? [state] : [])]}
            onChange={(next) => onChange({ state: next, region: "", city: "", timezone: "" })}
          />
        </Field>
        <Field label="Region">
          <input
            list="compliance-regions"
            value={value.region}
            placeholder="Any region"
            onChange={(event) => onChange({ region: event.target.value })}
            className={controlClass}
          />
          <datalist id="compliance-regions">
            {regions.map((item) => (
              <option key={item.name} value={item.name} />
            ))}
          </datalist>
        </Field>
        <Field label="City">
          <input
            list="compliance-cities"
            value={value.city}
            placeholder="Any city"
            onChange={(event) => onChange({ city: event.target.value })}
            className={controlClass}
          />
          <datalist id="compliance-cities">
            {cities.map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
        </Field>
        <Field
          label={showTimezone ? "Postal Code" : "Postal Code / Range"}
          hint={showTimezone ? undefined : "Prefix or range, e.g. M5 or 10001..10010"}
        >
          <TextInput value={value.postal} onChange={(postal) => onChange({ postal })} />
        </Field>
        {showTimezone ? (
          <Field label="Recipient local time zone">
            <select
              value={value.timezone}
              onChange={(event) => onChange({ timezone: event.target.value })}
              className={controlClass}
            >
              <option value="">From the location</option>
              {zones.map((zone) => (
                <option key={zone} value={zone}>
                  {zone}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
      </div>
      {error ? <p className="mt-2 text-[12.5px] text-destructive">{error}</p> : null}
    </div>
  );
}
