WITH new_permissions("id", "resource", "action") AS (
    VALUES
      ('permission_departments_delete_org', 'departments', 'delete'),
      ('permission_teams_delete_org', 'teams', 'delete'),
      ('permission_environments_edit_org', 'environments', 'edit'),
      ('permission_environments_delete_org', 'environments', 'delete')
), inserted AS (
    INSERT INTO "Permission" ("id", "resource", "action", "scope")
    SELECT "id", "resource", "action", 'ORGANIZATION' FROM new_permissions
    ON CONFLICT ("resource", "action", "scope")
    DO UPDATE SET "action" = EXCLUDED."action"
    RETURNING "id", "resource", "action"
)
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "Role" r
CROSS JOIN inserted p
WHERE r."name" = 'Super Admin'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
