import { useEffect, useState } from "react";
import { listPayflowClientPortfolios } from "../../../api/payflow";
import { asReplyError, getPortfolioAccess, savePortfolioAccess } from "../../../api/replies";
import { Btn, Panel } from "../lovable/payflow-ui";
import type { PayflowPortfolio } from "../../../types";
import type { PortfolioAccessClient } from "../../../types/replies";

export function PortfolioAccessPanel({ userId }: { userId: string }) {
  const [clients, setClients] = useState<PortfolioAccessClient[]>([]);
  const [portfolios, setPortfolios] = useState<Record<number, PayflowPortfolio[]>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getPortfolioAccess(userId)
      .then(async (res) => {
        if (cancelled) return;
        setClients(res.clients || []);
        const lists = await Promise.all(
          (res.clients || []).map(async (client) => {
            try {
              const portfolioRes = await listPayflowClientPortfolios(client.client_id);
              return [client.client_id, portfolioRes.portfolios || []] as const;
            } catch {
              return [client.client_id, []] as const;
            }
          }),
        );
        if (!cancelled) {
          setPortfolios(Object.fromEntries(lists));
        }
      })
      .catch((err: unknown) => {
        const parsed = asReplyError(err);
        if (parsed?.code === "not_client_scoped") {
          setHidden(true);
          return;
        }
        setError(parsed?.message || "Could not load portfolio access.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  function patch(clientId: number, next: Partial<PortfolioAccessClient>) {
    setClients((prev) => prev.map((client) => (client.client_id === clientId ? { ...client, ...next } : client)));
  }

  async function save() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await savePortfolioAccess(
        userId,
        clients.map((client) => ({
          client_id: client.client_id,
          restricted: client.restricted,
          portfolio_ids: client.restricted ? client.portfolio_ids : [],
        })),
      );
      setClients(res.clients || []);
      setMessage("Portfolio access saved. This user now sees only the portfolios you selected.");
    } catch (err) {
      setError(asReplyError(err)?.message || "Could not save portfolio access.");
    } finally {
      setBusy(false);
    }
  }

  if (hidden) return null;
  if (loading) return <p className="text-[13px] text-muted-foreground">Loading portfolio access…</p>;

  return (
    <Panel
      title="Portfolio access"
      description="Limit this user to specific portfolios. Unrestricted means every portfolio of the assigned client. An empty restricted list means none."
      action={
        <Btn variant="primary" disabled={busy || clients.length === 0} onClick={() => void save()}>
          {busy ? "Saving…" : "Save portfolio access"}
        </Btn>
      }
    >
      {error ? <p className="mb-3 text-[12px] text-destructive">{error}</p> : null}
      {message ? <p className="mb-3 text-[12px] text-success">{message}</p> : null}
      {clients.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">
          Assign this user to a client first. Portfolio limits apply only to assigned clients.
        </p>
      ) : (
        <div className="space-y-3">
          {clients.map((client) => {
            const options = portfolios[client.client_id] || [];
            return (
              <div key={client.client_id} className="rounded-lg border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[13px] font-semibold">{client.client_name}</p>
                  <label className="flex items-center gap-2 text-[12px]">
                    <input
                      type="checkbox"
                      checked={client.restricted}
                      onChange={(e) => patch(client.client_id, { restricted: e.target.checked })}
                    />
                    Limit to specific portfolios
                  </label>
                </div>
                {client.restricted ? (
                  options.length === 0 ? (
                    <p className="mt-2 text-[12px] text-muted-foreground">This client has no portfolios yet.</p>
                  ) : (
                    <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                      {options.map((portfolio) => {
                        const checked = client.portfolio_ids.includes(portfolio.id);
                        return (
                          <li key={portfolio.id}>
                            <label className="flex items-center gap-2 text-[12px]">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  patch(client.client_id, {
                                    portfolio_ids: checked
                                      ? client.portfolio_ids.filter((id) => id !== portfolio.id)
                                      : [...client.portfolio_ids, portfolio.id],
                                  })
                                }
                              />
                              {portfolio.name}
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  )
                ) : (
                  <p className="mt-2 text-[12px] text-muted-foreground">All portfolios of this client.</p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Panel>
  );
}
