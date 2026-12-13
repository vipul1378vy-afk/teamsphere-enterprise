INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "Role" r
JOIN "Permission" p ON (p."resource" = 'employees' AND p."action" IN ('view', 'edit'))
                    OR (p."resource" = 'roles' AND p."action" = 'assign')
WHERE r."name" = 'Super Admin'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
