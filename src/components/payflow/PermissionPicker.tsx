import { isHiddenDeletePermission, SHOW_PAYFLOW_DELETE } from "../../lib/payflow-features";
import { cn } from "../../lib/utils";
import type { PayflowPermissionGroup } from "../../types";

/** Grouped permission checkboxes — pages and actions a role may use. */
export function PermissionPicker({
  groups,
  selected,
  onToggle,
  disabled,
  allowedCodes,
}: {
  groups: PayflowPermissionGroup[];
  selected: string[];
  onToggle: (permissionCode: string) => void;
  disabled?: boolean;
  /** When set, codes outside the set stay visible but cannot be granted. */
  allowedCodes?: ReadonlySet<string>;
}) {
  const visibleGroups = groups
    .map((group) => ({
      ...group,
      permissions: SHOW_PAYFLOW_DELETE
        ? group.permissions
        : group.permissions.filter((perm) => !isHiddenDeletePermission(perm.code)),
    }))
    .filter((group) => group.permissions.length > 0);

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {visibleGroups.map((group) => (
        <div
          key={group.group_key}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-900"
        >
          <p className="text-[10px] font-semibold tracking-[0.08em] text-slate-500 uppercase">
            {group.group_label}
          </p>
          <div className="mt-1.5 space-y-0.5">
            {group.permissions.map((perm) => {
              const blocked = Boolean(allowedCodes && !allowedCodes.has(perm.code));
              return (
              <label
                key={perm.code}
                className={cn(
                  "flex items-center gap-2.5 py-1",
                  disabled || blocked ? "cursor-default opacity-70" : "cursor-pointer",
                )}
              >
                <input
                  type="checkbox"
                  checked={selected.includes(perm.code) && !blocked}
                  disabled={disabled || blocked}
                  onChange={() => {
                    if (!blocked) onToggle(perm.code);
                  }}
                  className="size-3.5 accent-primary"
                />
                <span className="text-[12px] text-slate-800 dark:text-slate-200">
                  {perm.name}
                  {blocked ? (
                    <span className="ml-1 text-[11px] text-slate-400">Not available for Collection Agent</span>
                  ) : null}
                </span>
              </label>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
