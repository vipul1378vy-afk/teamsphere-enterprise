import type { ReactNode } from 'react';
/** UI visibility helper only. Every protected operation must be checked by the API too. */
export function PermissionGuard({
  permission,
  permissions,
  children,
  fallback = null,
}: {
  permission: string;
  permissions: string[];
  children: ReactNode;
  fallback?: ReactNode;
}) {
  return permissions.includes(permission) || permissions.includes('*.*') ? children : fallback;
}
