WITH environment_create AS (
    INSERT INTO "Permission" ("id", "resource", "action", "scope")
    VALUES ('permission_environments_create_org', 'environments', 'create', 'ORGANIZATION')
    ON CONFLICT ("resource", "action", "scope")
    DO UPDATE SET "action" = EXCLUDED."action"
    RETURNING "id"
)
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT "Role"."id", environment_create."id"
FROM "Role"
CROSS JOIN environment_create
WHERE "Role"."name" = 'Super Admin'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
