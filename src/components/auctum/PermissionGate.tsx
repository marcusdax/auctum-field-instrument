import type { ReactNode } from "react";
import { Lock, ShieldAlert, Sparkles } from "lucide-react";
import {
  canRoleAccessTool,
  isTierSufficient,
  type PlanTier,
  type ToolDefinition,
  type ToolEnablement,
  type UserRole,
} from "@/auctum/fieldTools";

export interface PermissionGateProps {
  tool: ToolDefinition;
  enablement?: ToolEnablement;
  userRole: UserRole;
  planTier: PlanTier;
  enforceComplianceLock: boolean;
  onUpgradeTap?: (tool: ToolDefinition) => void;
  children: ReactNode;
}

export function PermissionGate({
  tool,
  enablement,
  userRole,
  planTier,
  enforceComplianceLock,
  onUpgradeTap,
  children,
}: PermissionGateProps) {
  const roleOk = canRoleAccessTool(tool, userRole);
  const tierOk = isTierSufficient(planTier, tool.requiredTier);
  const isLockedEnabled = Boolean(enablement?.enabled && enablement?.adminLocked && enforceComplianceLock);

  if (!roleOk) {
    return (
      <div className="border border-line bg-paper px-3 py-2.5 text-xs text-sage">
        <div className="flex items-center gap-2 font-medium text-ink">
          <ShieldAlert className="size-4 shrink-0 text-review" aria-hidden />
          <span>Role restricted</span>
        </div>
        <p className="mt-1">
          Requires <span className="stat uppercase text-ink">{tool.allowedRoles.join(" / ")}</span> role (current:{" "}
          <span className="stat uppercase">{userRole}</span>).
        </p>
      </div>
    );
  }

  if (!tierOk) {
    return (
      <div className="border border-line-strong bg-paper-warm px-3 py-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-medium text-ink">
            <Sparkles className="size-4 shrink-0 text-gold" aria-hidden />
            Available on <span className="uppercase">{tool.requiredTier}</span> plan
          </span>
          {onUpgradeTap && (
            <button
              type="button"
              onClick={() => onUpgradeTap(tool)}
              className="min-h-10 shrink-0 whitespace-nowrap border border-ink bg-ink px-3 text-xs font-medium text-paper"
            >
              Request Plan Upgrade
            </button>
          )}
        </div>
      </div>
    );
  }

  if (isLockedEnabled) {
    return (
      <div className="space-y-2">
        {children}
        <p className="flex items-center gap-1.5 text-xs text-sage">
          <Lock className="size-3.5 shrink-0 text-verified" aria-hidden />
          <span>Required by cooperative EUDR compliance policy (cannot be hidden).</span>
        </p>
      </div>
    );
  }

  return <>{children}</>;
}
