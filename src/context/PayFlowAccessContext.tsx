import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Link } from "react-router-dom";
import { getPayflowAccessContext, getPayflowMenus } from "../api/payflow";
import {
  previewPermissionSet,
  previewRoleLabel,
  readPreviewRole,
  writePreviewRole,
  type PreviewRole,
} from "../lib/role-preview";
import type { MenuSection, PayflowAccessContext } from "../types";

interface PayFlowContextValue {
  loading: boolean;
  error: string | null;
  access: PayflowAccessContext | null;
  menus: MenuSection[];
  /** False while an Operations Admin is previewing Supervisor or Collection Agent. */
  isOperationsAdmin: boolean;
  /** The signed-in account, ignoring the preview. */
  realIsOperationsAdmin: boolean;
  previewRole: PreviewRole | null;
  setPreviewRole: (role: PreviewRole | "operations_admin") => void;
  roleLabel: string;
  permissions: string[];
  hasPermission: (code: string | string[]) => boolean;
  /** Client-scoped check against access-context `permissions_by_client`. Operations Admin is allowed. */
  hasClientPermission: (code: string, clientId?: number | null) => boolean;
  refresh: () => void;
}

const PayFlowContext = createContext<PayFlowContextValue | null>(null);

export function PayFlowAccessProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [access, setAccess] = useState<PayflowAccessContext | null>(null);
  const [menus, setMenus] = useState<MenuSection[]>([]);
  const [tick, setTick] = useState(0);
  const [previewRole, setPreviewRoleState] = useState<PreviewRole | null>(() => readPreviewRole());

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    Promise.all([getPayflowAccessContext(), getPayflowMenus()])
      .then(([ctx, menuRes]) => {
        if (cancelled) return;
        setAccess(ctx);
        setMenus(menuRes.sections || []);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message =
          err && typeof err === "object" && "message" in err
            ? String((err as { message: string }).message)
            : "Failed to load PayFlow access context";
        setError(message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tick]);

  const realIsOperationsAdmin = Boolean(access?.is_operations_admin);
  const activePreview = realIsOperationsAdmin ? previewRole : null;
  const previewPerms = previewPermissionSet(activePreview);
  const permissions = previewPerms ? [...previewPerms] : access?.all_permissions || [];

  useEffect(() => {
    if (loading) return;
    if (!realIsOperationsAdmin && previewRole) {
      writePreviewRole(null);
      setPreviewRoleState(null);
    }
  }, [loading, realIsOperationsAdmin, previewRole]);

  const setPreviewRole = useCallback(
    (role: PreviewRole | "operations_admin") => {
      if (!realIsOperationsAdmin) return;
      const next = role === "operations_admin" ? null : role;
      writePreviewRole(next);
      setPreviewRoleState(next);
    },
    [realIsOperationsAdmin],
  );

  const hasPermission = useCallback(
    (code: string | string[]) => {
      if (previewPerms) {
        const needed = Array.isArray(code) ? code : [code];
        if (needed.length === 0) return true;
        return needed.some((item) => previewPerms.has(item));
      }
      if (access?.is_operations_admin) return true;
      const needed = Array.isArray(code) ? code : [code];
      if (needed.length === 0) return true;
      const held = new Set(access?.all_permissions || []);
      return needed.some((c) => held.has(c));
    },
    [previewPerms, access?.is_operations_admin, access?.all_permissions],
  );

  const hasClientPermission = useCallback(
    (code: string, clientId?: number | null) => {
      // A preview only hides actions. It does not call the API as that role.
      if (previewPerms) return previewPerms.has(code);
      // Platform-wide roles have an empty permissions_by_client map; BE still allows them.
      if (access?.is_operations_admin) return true;
      if (clientId == null) return false;
      const held = access?.permissions_by_client?.[String(clientId)] || [];
      return held.includes(code);
    },
    [previewPerms, access?.is_operations_admin, access?.permissions_by_client],
  );

  const value = useMemo<PayFlowContextValue>(
    () => ({
      loading,
      error,
      access,
      menus,
      isOperationsAdmin: realIsOperationsAdmin && !activePreview,
      realIsOperationsAdmin,
      previewRole: activePreview,
      setPreviewRole,
      roleLabel: activePreview ? previewRoleLabel(activePreview) : access?.role?.name || "PayFlow User",
      permissions,
      hasPermission,
      hasClientPermission,
      refresh: () => setTick((t) => t + 1),
    }),
    [
      loading,
      error,
      access,
      menus,
      realIsOperationsAdmin,
      activePreview,
      setPreviewRole,
      permissions,
      hasPermission,
      hasClientPermission,
    ],
  );

  return <PayFlowContext.Provider value={value}>{children}</PayFlowContext.Provider>;
}

export function usePayFlowAccess() {
  const ctx = useContext(PayFlowContext);
  if (!ctx) throw new Error("usePayFlowAccess must be used inside PayFlowAccessProvider");
  return ctx;
}

/** Safe outside PayFlow shell (platform / launcher / no-access profile). */
export function useOptionalPayFlowAccess() {
  return useContext(PayFlowContext);
}

/** Route / page permission gate. */
export function RequirePayflowPermission({
  anyOf,
  children,
  fallbackTo = "/payflow",
}: {
  anyOf: string[];
  children: ReactNode;
  fallbackTo?: string;
}) {
  const { loading, hasPermission } = usePayFlowAccess();
  if (loading) {
    return <p className="text-sm text-muted-foreground">Checking access…</p>;
  }
  if (!hasPermission(anyOf)) {
    return (
      <div className="rounded-lg border border-border bg-card p-6">
        <h2 className="font-display text-[18px] font-semibold text-foreground">No access</h2>
        <p className="mt-2 text-[13px] text-muted-foreground">
          Your role does not include the permission needed for this page.
        </p>
        <Link to={fallbackTo} className="mt-3 inline-block text-[13px] font-medium text-primary">
          Back to PayFlow
        </Link>
      </div>
    );
  }
  return <>{children}</>;
}

/** Path → required permissions (any-of). Profile is always open. */
export const PAYFLOW_ROUTE_PERMISSIONS: Array<{ prefix: string; anyOf: string[] }> = [
  { prefix: "/payflow/users", anyOf: ["manage_users"] },
  { prefix: "/payflow/integrations", anyOf: ["manage_integrations"] },
  { prefix: "/payflow/system-mapping", anyOf: ["manage_integrations"] },
  // More specific import routes before parent /clients and /cases prefixes.
  { prefix: "/payflow/clients/import", anyOf: ["import_clients"] },
  { prefix: "/payflow/cases/import", anyOf: ["import_accounts"] },
  { prefix: "/payflow/clients", anyOf: ["view_client"] },
  {
    prefix: "/payflow/cases",
    anyOf: ["view_customer_accounts", "view_collection_cases"],
  },
  // Align with BE PayflowViewImports (import capability, not account/case view).
  {
    prefix: "/payflow/imports",
    anyOf: ["import_clients", "import_accounts"],
  },
  // Create before parent view prefix so /workflows/new is not open to view-only.
  { prefix: "/payflow/workflows/new", anyOf: ["create_edit_workflows"] },
  { prefix: "/payflow/workflows", anyOf: ["view_workflows"] },
  { prefix: "/payflow/review", anyOf: ["view_human_reviews"] },
  { prefix: "/payflow/compliance-rules", anyOf: ["view_rules"] },
  { prefix: "/payflow/rules", anyOf: ["view_rules"] },
  { prefix: "/payflow/comms/replies", anyOf: ["view_customer_replies"] },
  { prefix: "/payflow/comms", anyOf: ["view_communications", "view_customer_replies"] },
  { prefix: "/payflow/email-unsubscribes", anyOf: ["view_communications"] },
  { prefix: "/payflow/exceptions", anyOf: ["view_operational_exceptions"] },
  {
    prefix: "/payflow/reports/payment-reconciliation",
    anyOf: ["view_analytics", "view_collection_cases"],
  },
  {
    prefix: "/payflow/reports/ai-eval",
    anyOf: ["view_workflows", "view_analytics"],
  },
];

export function permissionsForPath(pathname: string): string[] | null {
  if (pathname === "/payflow" || pathname === "/payflow/") {
    return null; // Dashboard is open to every PayFlow member
  }
  if (pathname.startsWith("/payflow/profile")) return null;
  // Longest prefix wins so /clients/import is not swallowed by /clients.
  const hit = PAYFLOW_ROUTE_PERMISSIONS.filter(
    (r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`),
  ).sort((a, b) => b.prefix.length - a.prefix.length)[0];
  return hit ? hit.anyOf : null;
}
