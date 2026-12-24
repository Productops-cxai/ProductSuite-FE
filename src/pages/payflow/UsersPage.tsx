import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  createPayflowRole,
  createPayflowUser,
  deletePayflowRole,
  listPayflowClients,
  listPayflowPermissions,
  listPayflowRoles,
  listPayflowUsers,
  updatePayflowRole,
} from "../../api/payflow";
import { PermissionPicker } from "../../components/payflow/PermissionPicker";
import { COLLECTION_AGENT_ALLOWED, COLLECTION_AGENT_CODE } from "../../lib/collection-agent";
import {
  Btn,
  DataTable,
  EmptyState,
  Field,
  FilterBar,
  FilterSelect,
  KpiCard,
  KpiGrid,
  PageHeader,
  Panel,
  PrimaryCell,
  SearchInput,
  SelectInput,
  StatusPill,
  Td,
  TextInput,
  Tr,
} from "../../components/payflow-ui";
import { MobileRecordCard, MobileRecordCards } from "../../components/ui/MobileRecordCards";
import { Pagination } from "../../components/ui/Pagination";
import { usePayFlowAccess } from "../../context/PayFlowAccessContext";
import { useClientPagedList } from "../../hooks/useOffsetPagination";
import { useIsMobile } from "../../hooks/useIsMobile";
import { SHOW_PAYFLOW_DELETE } from "../../lib/payflow-features";
import type {
  PayflowPermissionGroup,
  PayflowRoleListItem,
  PayflowUser,
} from "../../types";

const PAGE_SIZE = 10;

function roleTone(scope: string) {
  return scope === "platform_wide" ? "info" : "neutral";
}

function statusTone(status: string) {
  if (status === "active") return "success" as const;
  if (status === "invited") return "warning" as const;
  return "neutral" as const;
}

function scopeLabel(scope: string) {
  return scope === "platform_wide" ? "Platform-wide" : "Client-scoped";
}

/** Keep in sync with BE `_SUPERVISOR_PERMISSION_CODES` in seeder.py */
const SUPERVISOR_DEFAULT_CODES = [
  "view_client",
  "view_customer_accounts",
  "view_collection_cases",
  "view_workflows",
  "view_communications",
  "send_communications",
  "view_operational_exceptions",
  "manage_operational_exceptions",
  "view_human_reviews",
  "approve_human_reviews",
  "view_rules",
  "view_analytics",
];

export function PayFlowUsersPage() {
  const { hasPermission, isOperationsAdmin, loading: accessLoading } = usePayFlowAccess();
  const canManageUsers = hasPermission("manage_users");
  const canAddUsers = isOperationsAdmin;
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const [users, setUsers] = useState<PayflowUser[]>([]);
  const [roles, setRoles] = useState<PayflowRoleListItem[]>([]);
  const [summary, setSummary] = useState({
    total_users: 0,
    roles: 0,
    platform_wide_access: 0,
    client_scoped_users: 0,
    active_users: 0,
  });
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("All Roles");
  const [clientFilter, setClientFilter] = useState("All Clients");
  const [clientNames, setClientNames] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState("All Statuses");
  const [adding, setAdding] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const userFilterKey = `${query}|${roleFilter}|${clientFilter}|${statusFilter}`;
  // The users API has no client filter; the list is complete, so it is applied here.
  // Platform-wide users work in every client, so they always match.
  const shownUsers = useMemo(
    () =>
      clientFilter === "All Clients"
        ? users
        : users.filter(
            (u) => u.role_scope === "platform_wide" || u.assigned_clients.includes(clientFilter),
          ),
    [users, clientFilter],
  );
  const {
    pageItems: userRows,
    total: userTotal,
    offset: userOffset,
    pageSize: userPageSize,
    goPrev: userGoPrev,
    goNext: userGoNext,
  } = useClientPagedList(shownUsers, PAGE_SIZE, userFilterKey);

  const load = () => {
    setLoading(true);
    setError(null);
    const matchedRole = roles.find((r) => r.name === roleFilter);
    const role_code = roleFilter === "All Roles" ? undefined : matchedRole?.code;
    const status =
      statusFilter === "All Statuses"
        ? undefined
        : statusFilter === "Invitation Pending"
          ? "invited"
          : statusFilter === "Active"
            ? "active"
            : statusFilter === "Inactive"
              ? "disabled"
              : undefined;

    Promise.all([
      listPayflowUsers({ search: query || undefined, role_code, status }),
      listPayflowRoles(),
    ])
      .then(([usersRes, rolesRes]) => {
        setUsers(usersRes.users);
        setSummary(usersRes.summary);
        setRoles(rolesRes.roles);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Failed to load users");
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (!canManageUsers) return;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManageUsers, roleFilter, statusFilter]);

  useEffect(() => {
    if (!canManageUsers) return;
    const t = window.setTimeout(() => load(), 250);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  useEffect(() => {
    if (!canManageUsers) return;
    let cancelled = false;
    listPayflowClients({})
      .then((res) => {
        if (!cancelled) setClientNames((res.clients || []).map((c) => c.name));
      })
      .catch(() => {
        /* the other filters still work without the client list */
      });
    return () => {
      cancelled = true;
    };
  }, [canManageUsers]);

  if (accessLoading) {
    return <p className="text-sm text-muted-foreground">Checking access…</p>;
  }

  if (!canManageUsers) {
    return (
      <>
        <PageHeader
          title="Users & Permissions"
          description="Manage PayFlow users, Client assignments and operational access."
        />
        <Panel title="Access required">
          <p className="text-sm text-slate-500">
            Your role needs the Manage Users &amp; Roles permission to open this page.
          </p>
        </Panel>
      </>
    );
  }

  const roleFilterOptions = ["All Roles", ...roles.map((r) => r.name)];

  return (
    <>
      <PageHeader
        title="Users & Permissions"
        description="Manage PayFlow users, roles, Client assignments and operational access."
        actions={
          canAddUsers ? (
            <Btn variant="primary" onClick={() => setAdding((v) => !v)}>
              {adding ? "Close" : "+ Add User"}
            </Btn>
          ) : undefined
        }
      />

      <KpiGrid className="lg:grid-cols-5">
        <KpiCard label="Total Users" value={String(summary.total_users)} />
        <KpiCard label="Roles" value={String(summary.roles)} />
        <KpiCard label="Platform-wide Access" value={String(summary.platform_wide_access)} />
        <KpiCard label="Client-scoped Users" value={String(summary.client_scoped_users)} />
        <KpiCard label="Active Users" value={String(summary.active_users)} tone="primary" />
      </KpiGrid>

      {canAddUsers && adding ? (
        <div className="mb-5">
          <AddUserForm
            roles={roles}
            onCancel={() => setAdding(false)}
            onCreated={(user) => {
              setAdding(false);
              navigate(`/payflow/users/${user.id}`);
            }}
          />
        </div>
      ) : null}

      <FilterBar className="mb-3">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Search users"
          className="w-full md:col-span-2 xl:w-64"
        />
        <FilterSelect
          label="Role"
          value={roleFilter}
          options={roleFilterOptions}
          onChange={setRoleFilter}
        />
        <FilterSelect
          label="Client"
          value={clientFilter}
          options={["All Clients", ...clientNames]}
          onChange={setClientFilter}
        />
        <FilterSelect
          label="Status"
          value={statusFilter}
          options={["All Statuses", "Invitation Pending", "Active", "Inactive"]}
          onChange={setStatusFilter}
        />
      </FilterBar>

      {error ? <p className="mb-3 text-sm text-red-600">{error}</p> : null}
      {loading ? (
        <p className="text-sm text-slate-500">Loading users…</p>
      ) : shownUsers.length === 0 ? (
        <EmptyState title="No users match" description="Adjust the search or filters." />
      ) : isMobile ? (
        <MobileRecordCards>
          {userRows.map((u) => (
            <MobileRecordCard
              key={u.id}
              to={`/payflow/users/${u.id}`}
              title={u.full_name}
              subtitle={u.email}
              badges={
                <StatusPill tone={statusTone(u.status)}>{u.status_label}</StatusPill>
              }
              meta={
                <div className="space-y-0.5">
                  <p>
                    <StatusPill tone={roleTone(u.role_scope)}>{u.role_name}</StatusPill>
                  </p>
                  <p>{u.assigned_clients.join(", ") || "No clients assigned"}</p>
                  <p>{u.permission_profile}</p>
                  <p>Last active: {u.last_active || "—"}</p>
                </div>
              }
              footer={
                <span className="text-[12.5px] font-semibold text-primary">View →</span>
              }
            />
          ))}
        </MobileRecordCards>
      ) : (
        <DataTable
          head={[
            "User",
            "Role",
            "Assigned Clients",
            "Permission Profile / Access",
            "Status",
            "Last Active",
            "",
          ]}
          minWidth={900}
        >
          {userRows.map((u) => (
            <Tr key={u.id} onClick={() => navigate(`/payflow/users/${u.id}`)}>
              <Td>
                <PrimaryCell title={u.full_name} subtitle={u.email} />
              </Td>
              <Td>
                <StatusPill tone={roleTone(u.role_scope)}>{u.role_name}</StatusPill>
              </Td>
              <Td className="text-slate-500">{u.assigned_clients.join(", ")}</Td>
              <Td className="text-slate-500">{u.permission_profile}</Td>
              <Td>
                <StatusPill tone={statusTone(u.status)}>{u.status_label}</StatusPill>
              </Td>
              <Td className="text-slate-500">{u.last_active || "—"}</Td>
              <Td>
                <span className="text-[12px] font-medium text-primary">View</span>
              </Td>
            </Tr>
          ))}
        </DataTable>
      )}

      {!loading && shownUsers.length > 0 ? (
        <Pagination
          total={userTotal}
          offset={userOffset}
          pageSize={userPageSize}
          rowCount={userRows.length}
          onPrevious={userGoPrev}
          onNext={userGoNext}
        />
      ) : null}

      <div className="mt-5">
        <RolesPanel
          roles={roles}
          canManageRoles={canAddUsers}
          onRolesChanged={setRoles}
          onChanged={load}
        />
      </div>
    </>
  );
}

function AddUserForm({
  roles,
  onCancel,
  onCreated,
}: {
  roles: PayflowRoleListItem[];
  onCancel: () => void;
  onCreated: (user: PayflowUser) => void;
}) {
  const defaultRole = roles.find((r) => r.code === "supervisor") || roles[0] || null;
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [roleCode, setRoleCode] = useState(defaultRole?.code || "");
  const [status, setStatus] = useState("Active");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [groups, setGroups] = useState<PayflowPermissionGroup[]>([]);

  useEffect(() => {
    listPayflowPermissions()
      .then((res) => setGroups(res.groups || []))
      .catch(() => setGroups([]));
  }, []);

  const selectedRole = roles.find((r) => r.code === roleCode);
  const isPlatform = selectedRole?.scope === "platform_wide";
  const roleOptions = roles.map((r) => ({
    value: r.code,
    label: r.name,
  }));

  const nameByCode = new Map(
    groups.flatMap((g) => g.permissions.map((p) => [p.code, p.name] as const)),
  );
  const permissionLabels =
    selectedRole?.permission_codes.map((code) => nameByCode.get(code) || code) || [];

  const valid =
    fullName.trim().length > 1 && /.+@.+\..+/.test(email.trim()) && Boolean(roleCode);

  return (
    <Panel
      title="Add User"
      description="The role decides what this user may do. Client assignment is managed in Client Management."
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Full Name">
          <TextInput value={fullName} onChange={setFullName} placeholder="Amara Okafor" />
        </Field>
        <Field label="Email">
          <TextInput value={email} onChange={setEmail} placeholder="name@payflow.io" type="email" />
        </Field>
        <Field label="Role">
          <SelectInput value={roleCode} options={roleOptions} onChange={setRoleCode} />
        </Field>
        <Field label="Status">
          <SelectInput
            value={status}
            options={["Active", "Inactive"]}
            onChange={setStatus}
          />
        </Field>
      </div>

      {selectedRole ? (
        <div className="mt-4 rounded-lg border border-border bg-surface px-3.5 py-3">
          <p className="text-[12px] font-medium text-foreground">
            {selectedRole.name} permissions (read-only)
          </p>
          {isPlatform ? (
            <p className="mt-1 text-[12px] text-muted-foreground">
              Platform-wide — every permission across all clients.
            </p>
          ) : (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {permissionLabels.length === 0 ? (
                <p className="text-[12px] text-muted-foreground">No permissions on this role yet.</p>
              ) : (
                permissionLabels.map((label) => <StatusPill key={label}>{label}</StatusPill>)
              )}
            </div>
          )}
        </div>
      ) : null}

      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}

      <div className="mt-4 flex gap-2">
        <Btn
          variant="primary"
          disabled={!valid || saving}
          onClick={() => {
            setSaving(true);
            setError(null);
            createPayflowUser({
              full_name: fullName.trim(),
              email: email.trim(),
              role_code: roleCode,
              status: status === "Inactive" ? "disabled" : "invited",
            })
              .then(onCreated)
              .catch((err: unknown) => {
                setError(err instanceof Error ? err.message : "Failed to create user");
              })
              .finally(() => setSaving(false));
          }}
        >
          {saving ? "Creating…" : "Create User"}
        </Btn>
        <Btn variant="ghost" onClick={onCancel}>
          Cancel
        </Btn>
      </div>
    </Panel>
  );
}

function RolesPanel({
  roles,
  canManageRoles,
  onRolesChanged,
  onChanged,
}: {
  roles: PayflowRoleListItem[];
  canManageRoles: boolean;
  onRolesChanged: (roles: PayflowRoleListItem[]) => void;
  onChanged: () => void;
}) {
  const isMobile = useIsMobile();
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [groups, setGroups] = useState<PayflowPermissionGroup[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const {
    pageItems: roleRows,
    total: roleTotal,
    offset: roleOffset,
    pageSize: rolePageSize,
    goPrev: roleGoPrev,
    goNext: roleGoNext,
  } = useClientPagedList(roles, PAGE_SIZE, roles.length);

  useEffect(() => {
    listPayflowPermissions()
      .then((res) => setGroups(res.groups))
      .catch(() => setGroups([]));
  }, []);

  function deleteRole(r: PayflowRoleListItem) {
    if (r.is_built_in || r.user_count > 0) return;
    if (!window.confirm(`Delete role "${r.name}"?`)) return;
    setBusy(true);
    setError(null);
    deletePayflowRole(r.id)
      .then(() => listPayflowRoles())
      .then((res) => {
        onRolesChanged(res.roles);
        if (editingId === r.id) setEditingId(null);
        onChanged();
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Failed to delete role");
      })
      .finally(() => setBusy(false));
  }

  function roleActions(r: PayflowRoleListItem) {
    return (
      <div className="flex flex-wrap gap-1.5">
        <Btn
          variant="ghost"
          onClick={() => setEditingId(editingId === r.id ? null : r.id)}
        >
          {editingId === r.id
            ? "Hide"
            : canManageRoles && r.scope !== "platform_wide"
              ? "Edit access"
              : "View access"}
        </Btn>
        {SHOW_PAYFLOW_DELETE && canManageRoles ? (
          <Btn
            variant="danger"
            disabled={r.is_built_in || r.user_count > 0 || busy}
            title={
              r.is_built_in
                ? "Built-in roles cannot be deleted"
                : r.user_count > 0
                  ? "Reassign users before deleting this role"
                  : `Delete ${r.name}`
            }
            onClick={() => deleteRole(r)}
          >
            Delete
          </Btn>
        ) : null}
      </div>
    );
  }

  return (
    <Panel
      title="Roles"
      description={
        canManageRoles
          ? "Each role is a named permission set. Roles appear in the role dropdown when assigning users."
          : "Role list is view-only. Only Operations Admin can add or edit roles."
      }
      action={
        canManageRoles ? (
          <Btn variant={adding ? "ghost" : "secondary"} onClick={() => setAdding((v) => !v)}>
            {adding ? "Close" : "+ Add Role"}
          </Btn>
        ) : undefined
      }
    >
      {error ? <p className="mb-3 text-sm text-red-600">{error}</p> : null}

      {canManageRoles && adding ? (
        <div className="mb-4">
          <AddRoleForm
            groups={groups}
            existingNames={roles.map((r) => r.name)}
            busy={busy}
            onCancel={() => setAdding(false)}
            onCreate={(input) => {
              setBusy(true);
              setError(null);
              createPayflowRole(input)
                .then((res) => {
                  onRolesChanged(res.roles);
                  setAdding(false);
                  onChanged();
                })
                .catch((err: unknown) => {
                  setError(err instanceof Error ? err.message : "Failed to create role");
                })
                .finally(() => setBusy(false));
            }}
          />
        </div>
      ) : null}

      {roles.length === 0 ? (
        <p className="text-sm text-muted-foreground">No roles yet.</p>
      ) : isMobile ? (
        <MobileRecordCards>
          {roleRows.map((r) => (
            <MobileRecordCard
              key={r.id}
              title={r.name}
              subtitle={r.description || undefined}
              badges={
                <StatusPill tone={roleTone(r.scope)}>{scopeLabel(r.scope)}</StatusPill>
              }
              meta={
                <div className="space-y-0.5">
                  <p>
                    {r.scope === "platform_wide"
                      ? "All permissions"
                      : `${r.permission_count} selected`}
                  </p>
                  <p>{r.user_count} user{r.user_count === 1 ? "" : "s"}</p>
                </div>
              }
              footer={roleActions(r)}
            />
          ))}
        </MobileRecordCards>
      ) : (
        <DataTable head={["Role", "Scope", "Permissions", "Users", ""]} minWidth={720}>
          {roleRows.map((r) => (
            <Tr key={r.id}>
              <Td>
                <PrimaryCell title={r.name} subtitle={r.description || undefined} />
              </Td>
              <Td>
                <StatusPill tone={roleTone(r.scope)}>{scopeLabel(r.scope)}</StatusPill>
              </Td>
              <Td className="text-slate-500">
                {r.scope === "platform_wide"
                  ? "All permissions"
                  : `${r.permission_count} selected`}
              </Td>
              <Td className="text-slate-500">{r.user_count}</Td>
              <Td>
                <div className="flex justify-end gap-1.5">{roleActions(r)}</div>
              </Td>
            </Tr>
          ))}
        </DataTable>
      )}

      {roles.length > 0 ? (
        <Pagination
          total={roleTotal}
          offset={roleOffset}
          pageSize={rolePageSize}
          rowCount={roleRows.length}
          onPrevious={roleGoPrev}
          onNext={roleGoNext}
        />
      ) : null}

      {editingId != null && (
        <RolePermissionsInline
          roleId={editingId}
          roles={roles}
          groups={groups}
          canEdit={canManageRoles}
          onRolesChanged={(next) => {
            onRolesChanged(next);
            onChanged();
          }}
          onError={setError}
        />
      )}
    </Panel>
  );
}

function RolePermissionsInline({
  roleId,
  roles,
  groups,
  canEdit,
  onRolesChanged,
  onError,
}: {
  roleId: number;
  roles: PayflowRoleListItem[];
  groups: PayflowPermissionGroup[];
  canEdit: boolean;
  onRolesChanged: (roles: PayflowRoleListItem[]) => void;
  onError: (msg: string | null) => void;
}) {
  const role = roles.find((r) => r.id === roleId);
  // What the user has ticked so far. Each click builds on this (not on the last
  // server answer), and saves go out one after another: two quick clicks used to
  // start from the same stale list, so the second save undid the first.
  const [ticked, setTicked] = useState<string[] | null>(null);
  const saves = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    setTicked(null);
  }, [roleId]);
  if (!role) return null;

  // Only Ops Admin may edit; platform-wide is always view-only.
  const editable = canEdit && role.scope === "client_scoped";
  const collectionAgent = role.code === COLLECTION_AGENT_CODE;
  const allCodes = groups.flatMap((g) => g.permissions.map((p) => p.code));
  const selected =
    role.scope === "platform_wide" ? allCodes : (ticked ?? role.permission_codes ?? []);

  return (
    <div className="mt-4 rounded-lg border border-border bg-surface px-3.5 py-3">
      <p className="text-[13px] font-semibold text-foreground">{role.name} — permissions</p>
      <p className="mb-3 text-[11px] text-muted-foreground">
        {role.scope === "platform_wide"
          ? "A platform-wide role holds every permission across all clients."
          : canEdit
            ? "Users with this role inherit these permissions inside their assigned clients."
            : "View-only — only Operations Admin can change role permissions."}
        {collectionAgent
          ? " Collection Agent can only receive the operational permissions shown as available. Configuration, governance, user management and the AI audit trail stay off."
          : ""}
      </p>
      {editable && role.user_count > 0 && (
        <p className="mb-3 rounded-lg border border-warning/40 bg-warning/8 px-3 py-2 text-[12px] text-foreground">
          Changes apply immediately to {role.user_count} user
          {role.user_count === 1 ? "" : "s"} with this role.
        </p>
      )}
      <PermissionPicker
        groups={groups}
        selected={selected}
        disabled={!editable}
        allowedCodes={collectionAgent ? COLLECTION_AGENT_ALLOWED : undefined}
        onToggle={(code) => {
          if (!editable) return;
          if (collectionAgent && !COLLECTION_AGENT_ALLOWED.has(code)) return;
          const next = (selected.includes(code)
            ? selected.filter((c) => c !== code)
            : [...selected, code]
          ).filter((item) => !collectionAgent || COLLECTION_AGENT_ALLOWED.has(item));
          if (next.length === 0) {
            onError("Select at least one permission");
            return;
          }
          onError(null);
          setTicked(next);
          saves.current = saves.current
            .then(() => updatePayflowRole(role.id, { permission_codes: next }))
            .then((res) => onRolesChanged(res.roles))
            .catch((err: unknown) => {
              setTicked(null); // show what the server really has
              onError(err instanceof Error ? err.message : "Failed to update role");
            });
        }}
      />
    </div>
  );
}

function AddRoleForm({
  groups,
  existingNames,
  onCancel,
  onCreate,
  busy,
}: {
  groups: PayflowPermissionGroup[];
  existingNames: string[];
  onCancel: () => void;
  onCreate: (input: {
    name: string;
    scope: string;
    description?: string;
    permission_codes: string[];
  }) => void;
  busy?: boolean;
}) {
  const [name, setName] = useState("");
  const [scope, setScope] = useState("Client-scoped");
  const [description, setDescription] = useState("");
  const [permissions, setPermissions] = useState<string[]>([...SUPERVISOR_DEFAULT_CODES]);

  const duplicate = existingNames.some((n) => n.toLowerCase() === name.trim().toLowerCase());
  const scopeApi = scope === "Platform-wide" ? "platform_wide" : "client_scoped";
  const valid =
    name.trim().length > 2 &&
    !duplicate &&
    (scopeApi === "platform_wide" || permissions.length > 0);

  return (
    <div className="rounded-lg border border-border bg-surface px-3.5 py-3.5">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Role Name">
          <TextInput value={name} onChange={setName} placeholder="Collections Team Lead" />
        </Field>
        <Field label="Scope">
          <SelectInput
            value={scope}
            options={["Client-scoped", "Platform-wide"]}
            onChange={setScope}
          />
        </Field>
        <Field label="Description">
          <TextInput
            value={description}
            onChange={setDescription}
            placeholder="What this role is for"
          />
        </Field>
      </div>

      {duplicate ? (
        <p className="mt-2 text-[11px] text-destructive">A role with this name already exists.</p>
      ) : null}

      {scopeApi === "platform_wide" ? (
        <p className="mt-4 rounded-lg border border-border bg-card px-3.5 py-3 text-[12px] text-muted-foreground">
          A platform-wide role works across every client and holds every permission. No client
          assignment is required.
        </p>
      ) : (
        <div className="mt-4">
          <p className="mb-1.5 text-[12px] font-medium text-foreground">
            Permissions — what this role may do inside assigned clients
          </p>
          <PermissionPicker
            groups={groups}
            selected={permissions}
            onToggle={(code) =>
              setPermissions((prev) =>
                prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code],
              )
            }
          />
        </div>
      )}

      <div className="mt-4 flex gap-2">
        <Btn
          variant="primary"
          disabled={!valid || busy}
          onClick={() =>
            onCreate({
              name: name.trim(),
              scope: scopeApi,
              description: description.trim() || undefined,
              permission_codes: scopeApi === "platform_wide" ? [] : permissions,
            })
          }
        >
          {busy ? "Creating…" : "Create Role"}
        </Btn>
        <Btn variant="ghost" onClick={onCancel}>
          Cancel
        </Btn>
      </div>
    </div>
  );
}
