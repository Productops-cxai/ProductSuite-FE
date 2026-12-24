import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  deactivatePayflowUser,
  getPayflowUser,
  listPayflowClients,
  listPayflowRoles,
  reactivatePayflowUser,
  resendPayflowInvitation,
  updatePayflowUser,
  deletePayflowUser,
} from "../../api/payflow";
import {
  Btn,
  Field,
  PageHeader,
  Panel,
  SelectInput,
  StatusPill,
  TextInput,
} from "../../components/payflow-ui";
import { usePayFlowAccess } from "../../context/PayFlowAccessContext";
import { ConfirmDelete } from "../../components/ui/ConfirmDelete";
import { useAuth } from "../../context/AuthContext";
import { SHOW_PAYFLOW_DELETE } from "../../lib/payflow-features";
import { PortfolioAccessPanel } from "../../components/payflow/replies/PortfolioAccessPanel";
import type { PayflowUser } from "../../types";

function statusTone(status: string) {
  if (status === "active") return "success" as const;
  if (status === "invited") return "warning" as const;
  return "neutral" as const;
}

function formatStamp(value: string) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function roleRank(scope?: string | null, code?: string | null): number {
  if (scope === "platform_wide" || code === "operations_admin") return 2;
  return 1;
}

export function PayFlowUserDetailPage() {
  const { userId } = useParams<{ userId: string }>();
  const { hasPermission, isOperationsAdmin, loading: accessLoading } = usePayFlowAccess();
  const canManageUsers = hasPermission("manage_users");
  const { user: me } = useAuth();
  const navigate = useNavigate();
  const [user, setUser] = useState<PayflowUser | null>(null);
  const [roleOptions, setRoleOptions] = useState<{ value: string; label: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  /** Client name to id. A name shared by two clients is left out, so a link is never wrong. */
  const [clientIds, setClientIds] = useState<Map<string, number>>(new Map());

  useEffect(() => {
    if (!canManageUsers) return;
    let cancelled = false;
    listPayflowClients({})
      .then((res) => {
        if (cancelled) return;
        const ids = new Map<string, number>();
        const shared = new Set<string>();
        for (const c of res.clients || []) {
          if (ids.has(c.name)) shared.add(c.name);
          ids.set(c.name, c.id);
        }
        shared.forEach((name) => ids.delete(name));
        setClientIds(ids);
      })
      .catch(() => {
        /* names still show, without links */
      });
    return () => {
      cancelled = true;
    };
  }, [canManageUsers]);

  const actorRank = isOperationsAdmin ? 2 : 1;

  const load = () => {
    if (!userId) return;
    setLoading(true);
    Promise.all([getPayflowUser(userId), listPayflowRoles()])
      .then(([u, rolesRes]) => {
        setUser(u);
        // Only roles at or below the actor's rank (Admin can assign Admin; others cannot).
        setRoleOptions(
          rolesRes.roles
            .filter((r) => roleRank(r.scope, r.code) <= actorRank)
            .map((r) => ({ value: r.code, label: r.name })),
        );
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "User not found");
        setUser(null);
      })
      .finally(() => setLoading(false));
  };

  /** The answer of a change has no history: show it at once, then read the history again. */
  const showUpdated = (updated: PayflowUser) => {
    setUser((current) => ({ ...updated, access_history: current?.access_history }));
    getPayflowUser(updated.id)
      .then((fresh) => setUser((current) => (current?.id === fresh.id ? fresh : current)))
      .catch(() => undefined);
  };

  useEffect(() => {
    if (!canManageUsers) return;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, canManageUsers, actorRank]);

  if (accessLoading) {
    return <p className="text-sm text-slate-500">Checking access…</p>;
  }

  if (!canManageUsers) {
    return (
      <Panel title="Access required">
        <p className="text-sm text-slate-500">
          Your role needs the Manage Users &amp; Roles permission to view user details.
        </p>
      </Panel>
    );
  }

  if (loading) return <p className="text-sm text-slate-500">Loading…</p>;

  if (!user) {
    return (
      <Panel title="User not found">
        <p className="text-sm text-slate-500">{error || "This user no longer exists."}</p>
        <Link to="/payflow/users" className="mt-3 inline-block text-[13px] font-medium text-primary">
          Back to Users &amp; Permissions
        </Link>
      </Panel>
    );
  }

  const isSupervisor = user.role_scope !== "platform_wide";
  const targetRank = roleRank(user.role_scope, user.role_code);
  const canManageTarget = targetRank <= actorRank;
  const assignedNames = user.assigned_clients.filter((name) => name !== "None assigned");

  return (
    <>
      <PageHeader
        breadcrumb={[
          { label: "Users & Permissions", to: "/payflow/users" },
          { label: user.full_name },
        ]}
        backTo="/payflow/users"
        title={user.full_name}
        description={user.email}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone={isSupervisor ? "neutral" : "info"}>{user.role_name}</StatusPill>
            <StatusPill tone={statusTone(user.status)}>{user.status_label}</StatusPill>
            {canManageTarget ? (
              <Btn onClick={() => setEditing((v) => !v)}>{editing ? "Close" : "Edit User"}</Btn>
            ) : null}
            {canManageTarget && user.status === "active" ? (
              <Btn
                variant="danger"
                disabled={statusBusy}
                onClick={() => {
                  setStatusBusy(true);
                  setMessage(null);
                  deactivatePayflowUser(user.id)
                    .then((updated) => {
                      showUpdated(updated);
                      setMessage("User deactivated. PayFlow access is blocked; configuration is preserved.");
                    })
                    .catch((err: unknown) =>
                      setMessage(err instanceof Error ? err.message : "Failed to deactivate"),
                    )
                    .finally(() => setStatusBusy(false));
                }}
              >
                {statusBusy ? "Working…" : "Deactivate"}
              </Btn>
            ) : null}
            {canManageTarget && user.status === "disabled" ? (
              <Btn
                variant="secondary"
                disabled={statusBusy}
                onClick={() => {
                  setStatusBusy(true);
                  setMessage(null);
                  reactivatePayflowUser(user.id)
                    .then((updated) => {
                      showUpdated(updated);
                      setMessage(
                        updated.status === "invited"
                          ? "User reactivated as Invitation Pending so they can set a password."
                          : "User reactivated. Existing role, clients and permissions are unchanged.",
                      );
                    })
                    .catch((err: unknown) =>
                      setMessage(err instanceof Error ? err.message : "Failed to reactivate"),
                    )
                    .finally(() => setStatusBusy(false));
                }}
              >
                {statusBusy ? "Working…" : "Reactivate"}
              </Btn>
            ) : null}
            {canManageTarget && user.status === "invited" ? (
              <Btn
                variant="secondary"
                onClick={() => {
                  setMessage(null);
                  resendPayflowInvitation(user.id)
                    .then((res) => setMessage(res.message || "Invitation resent"))
                    .catch((err: unknown) =>
                      setMessage(err instanceof Error ? err.message : "Failed to resend"),
                    );
                }}
              >
                Resend Invitation
              </Btn>
            ) : null}
            {SHOW_PAYFLOW_DELETE && canManageTarget && me?.id !== user.id ? (
              <Btn variant="danger" disabled={statusBusy} onClick={() => setConfirmDelete(true)}>
                Delete
              </Btn>
            ) : null}
          </div>
        }
      />

      {!canManageTarget ? (
        <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[12px] text-amber-900">
          Only Operations Admin can edit users with a higher role (Admin).
        </p>
      ) : null}

      {user.status === "disabled" ? (
        <p className="mb-4 rounded-lg border border-warning/40 bg-warning/8 px-4 py-3 text-[12px] text-foreground">
          This user is inactive and cannot access PayFlow. Assignments and permissions are retained.
        </p>
      ) : null}

      {message ? (
        <p className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-[12px] text-emerald-800">
          {message}
        </p>
      ) : null}

      {editing && canManageTarget ? (
        <div className="mb-5">
          <Panel title="Edit User">
            <EditUserForm
              user={user}
              roleOptions={roleOptions}
              onCancel={() => setEditing(false)}
              onSaved={(updated) => {
                showUpdated(updated);
                setEditing(false);
                setMessage("User updated");
              }}
            />
          </Panel>
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <div className="space-y-5">
          {isSupervisor ? (
            <Panel
              title="Assigned Clients"
              description="Visibility only. Assign or remove clients from each Client's Assigned Users section."
            >
              {assignedNames.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-300 px-3 py-6 text-center text-[12px] text-slate-500">
                  No clients assigned. This user cannot see any operational data.
                </p>
              ) : (
                <div className="divide-y divide-border rounded-lg border border-border bg-card">
                  {assignedNames.map((name) => {
                    const id = clientIds.get(name);
                    return id != null ? (
                      <Link
                        key={name}
                        to={`/payflow/clients/${id}?tab=Configuration&section=${encodeURIComponent("Assigned Users")}`}
                        className="block px-3.5 py-2.5 text-[13px] font-medium text-primary hover:underline"
                      >
                        {name}
                      </Link>
                    ) : (
                      <p key={name} className="px-3.5 py-2.5 text-[13px] font-medium text-foreground">
                        {name}
                      </p>
                    );
                  })}
                </div>
              )}
              {user.role_permission_names?.length ? (
                <div className="mt-4 rounded-lg border border-border bg-surface px-3.5 py-3">
                  <p className="text-[12px] font-medium text-foreground">
                    {user.role_name} permissions (read-only)
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {user.role_permission_names.map((name) => (
                      <StatusPill key={name}>{name}</StatusPill>
                    ))}
                  </div>
                </div>
              ) : null}
            </Panel>
          ) : null}
          {isSupervisor && isOperationsAdmin ? <PortfolioAccessPanel userId={user.id} /> : null}
          {!isSupervisor ? (
            <Panel title="Platform Access">
              <p className="text-[13px] text-slate-700">
                {user.role_name} works across every client — clients, accounts, cases, workflows,
                communications, human review, rules and analytics. No client assignment is required.
              </p>
            </Panel>
          ) : null}
          <Panel title="Access History" description="Recent assignment and permission changes">
            {user.access_history?.length ? (
              <ol className="space-y-2.5">
                {user.access_history.map((h, i) => (
                  <li key={`${h.at}-${i}`} className="flex flex-wrap items-baseline gap-2">
                    <span className="tabular text-[12px] text-slate-500">{formatStamp(h.at)}</span>
                    <span className="text-[13px] text-slate-900 dark:text-slate-100">{h.event}</span>
                    <span className="text-[11px] text-slate-500">by {h.by}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-[13px] text-slate-500">No access changes recorded yet.</p>
            )}
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel title="Profile">
            <dl className="space-y-2.5 text-[13px]">
              <Row label="Name" value={user.full_name} />
              <Row label="Email" value={user.email} />
              <Row label="Role" value={user.role_name} />
              <Row label="Access Scope" value={isSupervisor ? "Client-scoped" : "Platform-wide"} />
              <Row label="Status" value={user.status_label} />
              <Row label="Last Active" value={user.last_active || "—"} />
              <Row label="Permission Profile" value={user.permission_profile} />
              <Row label="Assigned Clients" value={user.assigned_clients.join(", ") || "—"} />
            </dl>
            <Btn variant="ghost" className="mt-4" onClick={() => navigate("/payflow/users")}>
              Back to list
            </Btn>
          </Panel>
          {isSupervisor && assignedNames.some((name) => clientIds.has(name)) ? (
            <Panel title="Client Shortcuts">
              <div className="space-y-1.5">
                {assignedNames
                  .filter((name) => clientIds.has(name))
                  .map((name) => (
                    <Link
                      key={name}
                      to={`/payflow/clients/${clientIds.get(name)}`}
                      className="block text-[13px] font-medium text-primary hover:underline"
                    >
                      {name}
                    </Link>
                  ))}
              </div>
            </Panel>
          ) : null}
        </div>
      </div>

      <ConfirmDelete
        open={confirmDelete}
        title={`Delete ${user.full_name}?`}
        description="This permanently deletes the person, PayFlow membership, client assignments, and sessions. The record is saved in Deletion Logs."
        busy={statusBusy}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => {
          setStatusBusy(true);
          setMessage(null);
          deletePayflowUser(user.id)
            .then(() => navigate("/payflow/users"))
            .catch((err: unknown) => {
              setMessage(err instanceof Error ? err.message : "Failed to delete user");
              setStatusBusy(false);
              setConfirmDelete(false);
            });
        }}
      />
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <dt className="text-[12px] text-slate-500">{label}</dt>
      <dd className="text-[13px] font-medium text-slate-900 dark:text-slate-100">{value}</dd>
    </div>
  );
}

function EditUserForm({
  user,
  roleOptions,
  onCancel,
  onSaved,
}: {
  user: PayflowUser;
  roleOptions: { value: string; label: string }[];
  onCancel: () => void;
  onSaved: (user: PayflowUser) => void;
}) {
  const [fullName, setFullName] = useState(user.full_name);
  const [roleCode, setRoleCode] = useState(user.role_code);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const roleChanged = roleCode !== user.role_code;

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Full Name">
          <TextInput value={fullName} onChange={setFullName} />
        </Field>
        <Field label="Email" hint="Email cannot be changed after the user is created.">
          <TextInput value={user.email} onChange={() => undefined} type="email" disabled />
        </Field>
        <Field label="Role">
          <SelectInput value={roleCode} options={roleOptions} onChange={setRoleCode} />
        </Field>
      </div>

      {roleChanged ? (
        <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-[12px] text-amber-900">
          Changing this role will change the user&apos;s access model. Platform-wide roles work
          across all clients; client-scoped roles are assigned to clients from Client create/edit.
        </p>
      ) : null}

      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}

      <div className="mt-4 flex gap-2">
        <Btn
          variant="primary"
          disabled={fullName.trim().length < 2 || saving}
          onClick={() => {
            setSaving(true);
            setError(null);
            updatePayflowUser(user.id, {
              full_name: fullName.trim(),
              role_code: roleCode,
              confirm_role_change: roleChanged,
            })
              .then(onSaved)
              .catch((err: unknown) => {
                setError(err instanceof Error ? err.message : "Failed to update user");
              })
              .finally(() => setSaving(false));
          }}
        >
          {saving ? "Saving…" : "Save Changes"}
        </Btn>
        <Btn variant="ghost" onClick={onCancel}>
          Cancel
        </Btn>
      </div>
    </>
  );
}
