DELETE FROM "RolePermission" rp
USING "Role" r, "Permission" p
WHERE rp."roleId" = r."id"
  AND rp."permissionId" = p."id"
  AND r."name" IN ('Developer', 'Viewer')
  AND p."resource" = 'environments'
  AND p."action" = 'view';
