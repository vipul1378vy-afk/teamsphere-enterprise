import express, { NextFunction, Request, Response } from 'express';
import { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { resolve } from 'node:path';

const db = new PrismaClient();
const app = express();
const scrypt = promisify(scryptCb);
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
type SessionUser = {
  id: string;
  organizationId: string;
  sessionId: string;
  permissions: string[];
  roles: string[];
};
type AuthRequest = Request & { user?: SessionUser };
const loginAttempts = new Map<string, { started: number; count: number }>();
const environmentUrlSchema = z
  .string()
  .trim()
  .url()
  .refine((value) => /^https?:\/\//i.test(value), 'Environment URLs must use http or https');
const fail = (status: number, code: string, message: string) =>
  Object.assign(new Error(message), { status, code });
const asyncRoute =
  (handler: (req: AuthRequest, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    Promise.resolve(handler(req as AuthRequest, res, next)).catch(next);
const parse = (schema: z.ZodTypeAny, data: unknown) => schema.parse(data);
const json = (res: Response, data: unknown, meta?: unknown, status = 200) =>
  res.status(status).json({ data, ...(meta ? { meta } : {}) });
async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  const key = (await scrypt(password, salt, 64)) as Buffer;
  return `scrypt$${salt}$${key.toString('hex')}`;
}
async function verifyPassword(password: string, stored: string) {
  const [scheme, salt, hex] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hex) return false;
  const expected = Buffer.from(hex, 'hex');
  const actual = (await scrypt(password, salt, expected.length)) as Buffer;
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
function b64(input: string | Buffer) {
  return Buffer.from(input).toString('base64url');
}
function issueToken(payload: Record<string, unknown>) {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32)
    throw fail(500, 'AUTH_CONFIG', 'JWT_SECRET must contain at least 32 characters');
  const head = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64(
    JSON.stringify({
      ...payload,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 60 * 60 * 8,
    }),
  );
  const sig = createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}
function verifyToken(token: string) {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw fail(500, 'AUTH_CONFIG', 'JWT_SECRET is not configured');
  const [head, body, sig] = token.split('.');
  const expected = createHmac('sha256', secret).update(`${head}.${body}`).digest();
  const actual = Buffer.from(sig ?? '', 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
    throw fail(401, 'UNAUTHENTICATED', 'Invalid session');
  const header = JSON.parse(Buffer.from(head, 'base64url').toString()) as { alg?: string };
  if (header.alg !== 'HS256') throw fail(401, 'UNAUTHENTICATED', 'Unsupported token algorithm');
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString()) as Record<string, unknown>;
  if (Number(payload.exp) < Date.now() / 1000) throw fail(401, 'SESSION_EXPIRED', 'Sign in again');
  return payload;
}
const requireAuth = asyncRoute(async (req, res, next) => {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!token) throw fail(401, 'UNAUTHENTICATED', 'Authentication required');
  const payload = verifyToken(token);
  if (
    typeof payload.sub !== 'string' ||
    typeof payload.org !== 'string' ||
    typeof payload.jti !== 'string'
  )
    throw fail(401, 'UNAUTHENTICATED', 'Invalid session');
  const session = await db.authSession.findFirst({
    where: {
      id: payload.jti,
      userId: payload.sub,
      organizationId: payload.org,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    include: { user: { select: { active: true } } },
  });
  if (!session) throw fail(401, 'SESSION_REVOKED', 'Session is no longer active');
  if (!session.user.active) throw fail(401, 'ACCOUNT_INACTIVE', 'This account is inactive');
  const grants = await db.userRole.findMany({
    where: { userId: payload.sub, organizationId: payload.org },
    include: { role: { include: { permissions: { include: { permission: true } } } } },
  });
  if (!grants.length) throw fail(403, 'NO_ORGANIZATION', 'Organization membership is required');
  const roles = grants.map((x) => x.role.name);
  const permissions = [
    ...new Set(
      grants.flatMap((x) =>
        x.role.permissions.map((p) => `${p.permission.resource}.${p.permission.action}`),
      ),
    ),
  ];
  req.user = {
    id: payload.sub,
    organizationId: payload.org,
    sessionId: session.id,
    roles,
    permissions,
  };
  return next();
});
const allow = (permission: string) => (req: AuthRequest, _res: Response, next: NextFunction) => {
  if (!req.user) return next(fail(401, 'UNAUTHENTICATED', 'Authentication required'));
  if (!req.user.permissions.includes(permission) && !req.user.permissions.includes('*.*'))
    return next(fail(403, 'FORBIDDEN', `Missing permission: ${permission}`));
  next();
};
const org = (req: AuthRequest) => req.user!.organizationId;
const user = (req: AuthRequest) => req.user!.id;
async function ensureEmployeeCanBeTarget(
  employee: { designation: string; userId: string },
  organizationId: string,
  requesterId?: string,
) {
  if (requesterId && employee.userId === requesterId)
    throw fail(403, 'SELF_TARGET', 'You cannot raise a request for your own employee account');
  if (employee.designation.trim().toLowerCase() === 'workspace administrator')
    throw fail(403, 'PROTECTED_EMPLOYEE', 'Requests cannot target the Workspace Administrator');
  const superAdmin = await db.userRole.findFirst({
    where: { organizationId, userId: employee.userId, role: { name: 'Super Admin' } },
    select: { userId: true },
  });
  if (superAdmin)
    throw fail(403, 'PROTECTED_EMPLOYEE', 'Requests cannot target a Super Admin account');
}
const audit = async (
  tx: Prisma.TransactionClient,
  req: AuthRequest,
  action: string,
  resource: string,
  resourceId: string,
  details: Prisma.InputJsonValue = {},
) =>
  tx.auditLog.create({
    data: { organizationId: org(req), actorId: user(req), action, resource, resourceId, details },
  });
const notify = async (
  tx: Prisma.TransactionClient,
  userId: string,
  type: string,
  title: string,
  body: string,
) => tx.notification.create({ data: { userId, type, title, body } });
const pageArgs = (req: Request) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  return { page, limit, skip: (page - 1) * limit };
};
async function projectVisibilityWhere(req: AuthRequest): Promise<Prisma.ProjectWhereInput> {
  const where: Prisma.ProjectWhereInput = { organizationId: org(req) };
  if (req.query.requestable === 'true') {
    if (
      !req.user!.permissions.includes('accessRequests.submit') &&
      !req.user!.permissions.includes('*.*')
    )
      throw fail(403, 'FORBIDDEN', 'Project request options require accessRequests.submit');
    return where;
  }
  if (req.user!.roles.some((role) => ['Super Admin', 'HR Admin', 'Manager'].includes(role)))
    return where;
  const employee = await db.employee.findFirst({
    where: { organizationId: org(req), userId: user(req) },
    select: { id: true },
  });
  where.OR = [
    { ownerId: user(req) },
    ...(employee ? [{ members: { some: { employeeId: employee.id } } }] : []),
  ];
  return where;
}
const paged = async <T>(
  res: Response,
  itemsPromise: Promise<T[]>,
  countPromise: Promise<number>,
  page: number,
  limit: number,
) => json(res, await itemsPromise, { page, limit, total: await countPromise });
app.get('/api/health', (_req, res) => json(res, { status: 'ok', service: 'teamsphere-api' }));
app.get(
  '/api/auth/setup-status',
  asyncRoute(async (_req, res) => json(res, { configured: (await db.organization.count()) > 0 })),
);
app.post(
  '/api/auth/bootstrap',
  asyncRoute(async (req, res) => {
    const input = parse(
      z.object({
        organizationName: z.string().trim().min(2).max(80),
        organizationSlug: z
          .string()
          .trim()
          .toLowerCase()
          .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
          .min(2)
          .max(50),
        name: z.string().trim().min(2).max(80),
        email: z.string().trim().email().toLowerCase(),
        password: z.string().min(10).max(128),
      }),
      req.body,
    );
    const sessionId = randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + 60 * 60 * 8 * 1000);
    try {
      const result = await db.$transaction(
        async (tx) => {
          if (await tx.organization.count())
            throw fail(
              409,
              'ALREADY_CONFIGURED',
              'Workspace setup is already complete. Sign in instead.',
            );
          const organization = await tx.organization.create({
            data: { name: input.organizationName, slug: input.organizationSlug },
          });
          const account = await tx.user.create({
            data: {
              name: input.name,
              email: input.email,
              passwordHash: await hashPassword(input.password),
            },
          });
          await tx.organizationMember.create({
            data: { organizationId: organization.id, userId: account.id },
          });
          const roleNames = ['Super Admin', 'HR Admin', 'Manager', 'Developer', 'Viewer'];
          const roles = Object.fromEntries(
            await Promise.all(
              roleNames.map(async (name) => [
                name,
                await tx.role.create({
                  data: {
                    organizationId: organization.id,
                    name,
                    description: `${name} access profile`,
                    isSystem: true,
                  },
                }),
              ]),
            ),
          ) as Record<string, { id: string }>;
          const definitions = [
            ['employees', 'view'],
            ['employees', 'create'],
            ['employees', 'edit'],
            ['employees', 'delete'],
            ['departments', 'view'],
            ['departments', 'create'],
            ['departments', 'edit'],
            ['departments', 'delete'],
            ['teams', 'view'],
            ['teams', 'create'],
            ['teams', 'edit'],
            ['teams', 'delete'],
            ['projects', 'view'],
            ['projects', 'create'],
            ['projects', 'edit'],
            ['roles', 'view'],
            ['roles', 'create'],
            ['roles', 'edit'],
            ['roles', 'delete'],
            ['roles', 'assign'],
            ['accessRequests', 'view'],
            ['accessRequests', 'submit'],
            ['accessRequests', 'approve'],
            ['auditLogs', 'view'],
            ['auditLogs', 'export'],
            ['environments', 'view'],
            ['environments', 'create'],
            ['environments', 'edit'],
            ['environments', 'delete'],
            ['notifications', 'view'],
          ];
          const permissions = await Promise.all(
            definitions.map(([resource, action]) =>
              tx.permission.upsert({
                where: { resource_action_scope: { resource, action, scope: 'ORGANIZATION' } },
                update: {},
                create: { resource, action, scope: 'ORGANIZATION' },
              }),
            ),
          );
          const grants: Record<string, string[]> = {
            'Super Admin': permissions.map((p) => `${p.resource}.${p.action}`),
            'HR Admin': [
              'employees.view',
              'employees.create',
              'employees.edit',
              'departments.view',
              'departments.create',
              'departments.edit',
              'teams.view',
              'teams.create',
              'projects.view',
              'accessRequests.view',
              'auditLogs.view',
              'notifications.view',
            ],
            Manager: [
              'employees.view',
              'departments.view',
              'teams.view',
              'projects.view',
              'projects.edit',
              'accessRequests.view',
              'accessRequests.approve',
              'environments.view',
              'notifications.view',
            ],
            Developer: [
              'employees.view',
              'projects.view',
              'accessRequests.view',
              'accessRequests.submit',
              'notifications.view',
            ],
            Viewer: [
              'employees.view',
              'departments.view',
              'teams.view',
              'projects.view',
              'notifications.view',
            ],
          };
          for (const [roleName, role] of Object.entries(roles)) {
            const granted = permissions.filter((p) =>
              grants[roleName].includes(`${p.resource}.${p.action}`),
            );
            await tx.rolePermission.createMany({
              data: granted.map((permission) => ({ roleId: role.id, permissionId: permission.id })),
            });
          }
          await tx.userRole.create({
            data: {
              organizationId: organization.id,
              userId: account.id,
              roleId: roles['Super Admin'].id,
            },
          });
          await tx.employee.create({
            data: {
              organizationId: organization.id,
              userId: account.id,
              designation: 'Workspace Administrator',
            },
          });
          await tx.authSession.create({
            data: { id: sessionId, userId: account.id, organizationId: organization.id, expiresAt },
          });
          return { organization, account };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      const token = issueToken({
        sub: result.account.id,
        org: result.organization.id,
        jti: sessionId,
      });
      json(
        res,
        {
          token,
          user: { id: result.account.id, name: result.account.name, email: result.account.email },
          organization: {
            id: result.organization.id,
            name: result.organization.name,
            slug: result.organization.slug,
          },
        },
        undefined,
        201,
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw fail(
          409,
          'ALREADY_CONFIGURED',
          'Workspace already exists or this email is already registered',
        );
      throw error;
    }
  }),
);
app.post(
  '/api/auth/login',
  asyncRoute(async (req, res) => {
    const ip = req.socket.remoteAddress ?? 'unknown';
    const now = Date.now();
    const attempts = loginAttempts.get(ip);
    if (attempts && now - attempts.started < 60_000 && attempts.count >= 10)
      throw fail(429, 'RATE_LIMITED', 'Too many login attempts. Try again in a minute.');
    if (!attempts || now - attempts.started >= 60_000)
      loginAttempts.set(ip, { started: now, count: 0 });
    const input = parse(
      z.object({
        email: z.string().email(),
        password: z.string().min(8),
        organizationSlug: z.string().optional(),
      }),
      req.body,
    );
    const found = await db.user.findUnique({
      where: { email: input.email },
      include: { memberships: { include: { organization: true } } },
    });
    if (!found || !found.active || !(await verifyPassword(input.password, found.passwordHash))) {
      const current = loginAttempts.get(ip)!;
      current.count++;
      throw fail(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }
    const membership = found.memberships.find(
      (m) => !input.organizationSlug || m.organization.slug === input.organizationSlug,
    );
    if (!membership) throw fail(403, 'NO_ORGANIZATION', 'No matching organization membership');
    loginAttempts.delete(ip);
    const sessionId = randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + 60 * 60 * 8 * 1000);
    await db.authSession.create({
      data: {
        id: sessionId,
        userId: found.id,
        organizationId: membership.organizationId,
        expiresAt,
      },
    });
    const token = issueToken({ sub: found.id, org: membership.organizationId, jti: sessionId });
    json(
      res,
      {
        token,
        user: { id: found.id, name: found.name, email: found.email },
        organization: {
          id: membership.organization.id,
          name: membership.organization.name,
          slug: membership.organization.slug,
        },
      },
      undefined,
      200,
    );
  }),
);
app.use('/api', requireAuth);
app.get(
  '/api/auth/me',
  asyncRoute(async (req, res) => {
    const [u, organization] = await Promise.all([
      db.user.findUniqueOrThrow({
        where: { id: user(req) },
        select: { id: true, name: true, email: true },
      }),
      db.organization.findUniqueOrThrow({
        where: { id: org(req) },
        select: { name: true, slug: true },
      }),
    ]);
    json(res, {
      ...u,
      organizationId: org(req),
      organizationName: organization.name,
      organizationSlug: organization.slug,
      roles: req.user!.roles,
      permissions: req.user!.permissions,
    });
  }),
);
app.get(
  '/api/dashboard',
  allow('employees.view'),
  asyncRoute(async (req, res) => {
    const organizationId = org(req);
    const approvalFilter: Prisma.AccessRequestWhereInput = {
      organizationId,
      status: 'PENDING',
      ...(!req.user!.roles.includes('Super Admin') ? { project: { ownerId: user(req) } } : {}),
    };
    const [
      employees,
      activeEmployees,
      departments,
      teams,
      projects,
      pendingRequests,
      pendingApprovals,
      byDepartment,
      recentEmployees,
    ] = await Promise.all([
      db.employee.count({ where: { organizationId } }),
      db.employee.count({ where: { organizationId, status: 'ACTIVE' } }),
      db.department.count({ where: { organizationId } }),
      db.team.count({ where: { organizationId } }),
      db.project.count({ where: { organizationId, status: 'ACTIVE' } }),
      db.accessRequest.count({ where: { organizationId, status: 'PENDING' } }),
      db.accessRequest.count({ where: approvalFilter }),
      db.employee.groupBy({
        by: ['departmentId'],
        where: { organizationId },
        _count: { _all: true },
      }),
      db.employee.findMany({
        where: { organizationId },
        include: { user: { select: { id: true, name: true, email: true } }, department: true },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);
    const departmentIds = byDepartment
      .map((x) => x.departmentId)
      .filter((x): x is string => Boolean(x));
    const departmentRecords = departmentIds.length
      ? await db.department.findMany({
          where: { id: { in: departmentIds }, organizationId },
          select: { id: true, name: true },
        })
      : [];
    const names = new Map(departmentRecords.map((x) => [x.id, x.name]));
    json(res, {
      employees,
      activeEmployees,
      departments,
      teams,
      projects,
      pendingRequests,
      pendingApprovals,
      byDepartment: byDepartment.map((x) => ({
        name: x.departmentId ? (names.get(x.departmentId) ?? 'Unassigned') : 'Unassigned',
        employees: x._count._all,
      })),
      recentEmployees,
    });
  }),
);
app.get(
  '/api/my-dashboard',
  allow('projects.view'),
  asyncRoute(async (req, res) => {
    const employee = await db.employee.findFirst({
      where: { organizationId: org(req), userId: user(req) },
      select: { id: true },
    });
    const memberships = employee
      ? await db.projectMember.findMany({
          where: { employeeId: employee.id, project: { organizationId: org(req) } },
          include: { project: { include: { environments: { include: { environment: true } } } } },
          orderBy: { project: { name: 'asc' } },
        })
      : [];
    const approvedEnvironmentGrants = await db.accessRequest.findMany({
      where: { organizationId: org(req), requesterId: user(req), status: 'APPROVED' },
      select: { projectId: true, environmentId: true },
    });
    const scopedMemberships = memberships.map((item) => ({
      ...item,
      project: {
        ...item.project,
        environments: item.project.environments.filter((mapping) =>
          approvedEnvironmentGrants.some(
            (grant) =>
              grant.projectId === item.projectId && grant.environmentId === mapping.environmentId,
          ),
        ),
      },
    }));
    const [pendingRequests, approvedRequests, rejectedRequests, recentRequests] = await Promise.all(
      [
        db.accessRequest.count({
          where: { organizationId: org(req), requesterId: user(req), status: 'PENDING' },
        }),
        db.accessRequest.count({
          where: { organizationId: org(req), requesterId: user(req), status: 'APPROVED' },
        }),
        db.accessRequest.count({
          where: { organizationId: org(req), requesterId: user(req), status: 'REJECTED' },
        }),
        db.accessRequest.findMany({
          where: { organizationId: org(req), requesterId: user(req) },
          include: {
            project: { select: { id: true, name: true, key: true } },
            environment: { select: { id: true, name: true, slug: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 5,
        }),
      ],
    );
    const environmentIds = new Set(approvedEnvironmentGrants.map((grant) => grant.environmentId));
    json(res, {
      assignedProjects: memberships.length,
      availableEnvironments: environmentIds.size,
      pendingRequests,
      approvedRequests,
      rejectedRequests,
      memberships: scopedMemberships,
      recentRequests,
    });
  }),
);
app.post(
  '/api/auth/logout',
  asyncRoute(async (req, res) => {
    await db.authSession.updateMany({
      where: { id: req.user!.sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    json(res, { loggedOut: true });
  }),
);

app.get(
  '/api/employees',
  allow('employees.view'),
  asyncRoute(async (req, res) => {
    const { page, limit, skip } = pageArgs(req);
    const search = String(req.query.search ?? '');
    const where: Prisma.EmployeeWhereInput = {
      organizationId: org(req),
      ...(req.query.status ? { status: String(req.query.status).toUpperCase() } : {}),
      ...(search
        ? {
            user: {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { email: { contains: search, mode: 'insensitive' } },
              ],
            },
          }
        : {}),
    };
    return paged(
      res,
      db.employee.findMany({
        where,
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              userRoles: { where: { organizationId: org(req) }, include: { role: true } },
            },
          },
          department: true,
          projects: { include: { project: { select: { id: true, name: true, key: true } } } },
        },
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      db.employee.count({ where }),
      page,
      limit,
    );
  }),
);
app.post(
  '/api/employees',
  allow('employees.create'),
  asyncRoute(async (req, res) => {
    const d = parse(
      z.object({
        name: z.string().min(2),
        email: z.string().email(),
        password: z.string().min(8),
        designation: z.string(),
        departmentId: z.string().optional(),
        roleId: z.string().optional(),
      }),
      req.body,
    );
    if (
      d.roleId &&
      !req.user!.permissions.includes('roles.assign') &&
      !req.user!.permissions.includes('*.*')
    )
      throw fail(403, 'FORBIDDEN', 'Assigning roles requires roles.assign');
    if (
      d.departmentId &&
      !(await db.department.findFirst({ where: { id: d.departmentId, organizationId: org(req) } }))
    )
      throw fail(400, 'INVALID_DEPARTMENT', 'Department is not in this organization');
    const created = await db.$transaction(async (tx) => {
      const account = await tx.user.create({
        data: { name: d.name, email: d.email, passwordHash: await hashPassword(d.password) },
      });
      await tx.organizationMember.create({
        data: { organizationId: org(req), userId: account.id },
      });
      const employee = await tx.employee.create({
        data: {
          organizationId: org(req),
          userId: account.id,
          designation: d.designation,
          departmentId: d.departmentId ?? null,
        },
      });
      if (d.roleId) {
        const role = await tx.role.findFirst({ where: { id: d.roleId, organizationId: org(req) } });
        if (!role) throw fail(400, 'INVALID_ROLE', 'Role is not in this organization');
        await tx.userRole.create({
          data: { organizationId: org(req), userId: account.id, roleId: role.id },
        });
      } else {
        const viewer = await tx.role.findFirst({
          where: { organizationId: org(req), name: 'Viewer' },
        });
        if (viewer)
          await tx.userRole.create({
            data: { organizationId: org(req), userId: account.id, roleId: viewer.id },
          });
      }
      await audit(tx, req, 'CREATE', 'Employee', employee.id, { email: d.email });
      return employee;
    });
    json(res, created, undefined, 201);
  }),
);
app.patch(
  '/api/employees/:id',
  allow('employees.edit'),
  asyncRoute(async (req, res) => {
    const d = parse(
      z.object({
        designation: z.string().optional(),
        departmentId: z.string().nullable().optional(),
        managerId: z.string().nullable().optional(),
        status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
        name: z.string().min(2).optional(),
        password: z.string().min(8).max(128).optional(),
        roleId: z.string().optional(),
      }),
      req.body,
    );
    if (d.status && !req.user!.roles.includes('Super Admin'))
      throw fail(403, 'FORBIDDEN', 'Only a Super Admin can change employee status');
    if (
      d.roleId &&
      !req.user!.permissions.includes('roles.assign') &&
      !req.user!.permissions.includes('*.*')
    )
      throw fail(403, 'FORBIDDEN', 'Assigning roles requires roles.assign');
    const result = await db.$transaction(async (tx) => {
      const old = await tx.employee.findFirst({
        where: { id: String(req.params.id), organizationId: org(req) },
        include: { user: true },
      });
      if (!old) throw fail(404, 'NOT_FOUND', 'Employee not found');
      if (
        d.departmentId &&
        !(await tx.department.findFirst({
          where: { id: d.departmentId, organizationId: org(req) },
        }))
      )
        throw fail(400, 'INVALID_DEPARTMENT', 'Department is not in this organization');
      if (
        d.managerId &&
        !(await tx.employee.findFirst({ where: { id: d.managerId, organizationId: org(req) } }))
      )
        throw fail(400, 'INVALID_MANAGER', 'Manager is not in this organization');
      const e = await tx.employee.update({
        where: { id: old.id },
        data: {
          designation: d.designation,
          departmentId: d.departmentId,
          managerId: d.managerId,
          status: d.status,
        },
      });
      if (d.status)
        await tx.user.update({
          where: { id: old.userId },
          data: { active: d.status === 'ACTIVE' },
        });
      if (d.name || d.password)
        await tx.user.update({
          where: { id: old.userId },
          data: {
            ...(d.name ? { name: d.name } : {}),
            ...(d.password ? { passwordHash: await hashPassword(d.password) } : {}),
          },
        });
      if (d.roleId) {
        const role = await tx.role.findFirst({ where: { id: d.roleId, organizationId: org(req) } });
        if (!role) throw fail(400, 'INVALID_ROLE', 'Role is not in this organization');
        const current = await tx.userRole.findMany({
          where: { organizationId: org(req), userId: old.userId },
          include: { role: true },
        });
        if (
          current.some((row) => row.role.name === 'Super Admin') &&
          role.name !== 'Super Admin' &&
          (await tx.userRole.count({
            where: { organizationId: org(req), role: { name: 'Super Admin' } },
          })) <= 1
        )
          throw fail(409, 'LAST_SUPER_ADMIN', 'The last Super Admin role cannot be removed');
        await tx.userRole.deleteMany({ where: { organizationId: org(req), userId: old.userId } });
        await tx.userRole.create({
          data: { organizationId: org(req), userId: old.userId, roleId: role.id },
        });
      }
      await audit(tx, req, 'UPDATE', 'Employee', e.id, {
        ...d,
        password: undefined,
      } as Prisma.InputJsonValue);
      return e;
    });
    json(res, result);
  }),
);
app.delete(
  '/api/employees/:id',
  allow('employees.delete'),
  asyncRoute(async (req, res) => {
    const employee = await db.employee.findFirst({
      where: { id: String(req.params.id), organizationId: org(req) },
      include: { user: { select: { name: true, email: true } } },
    });
    if (!employee) throw fail(404, 'NOT_FOUND', 'Employee not found');
    await db.$transaction(async (tx) => {
      await tx.employee.update({ where: { id: employee.id }, data: { status: 'INACTIVE' } });
      await tx.user.update({ where: { id: employee.userId }, data: { active: false } });
      await tx.authSession.updateMany({
        where: { userId: employee.userId, organizationId: org(req), revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await audit(tx, req, 'DEACTIVATE', 'Employee', employee.id, {
        name: employee.user.name,
        email: employee.user.email,
      });
      const recipients = await tx.userRole.findMany({
        where: { organizationId: org(req), role: { name: { in: ['HR Admin', 'Manager'] } } },
        select: { userId: true },
        distinct: ['userId'],
      });
      const actor = await tx.user.findUnique({ where: { id: user(req) }, select: { name: true } });
      for (const recipient of recipients)
        await notify(
          tx,
          recipient.userId,
          'EMPLOYEE_DEACTIVATED',
          'Employee deactivated',
          `${employee.user.name} (${employee.user.email}) was deactivated by ${actor?.name ?? 'an administrator'}.`,
        );
    });
    json(res, { id: employee.id, status: 'INACTIVE' });
  }),
);
app.post(
  '/api/employees/:id/reactivate',
  asyncRoute(async (req, res) => {
    if (!req.user!.roles.includes('Super Admin'))
      throw fail(403, 'FORBIDDEN', 'Only a Super Admin can reactivate employees');
    const employee = await db.employee.findFirst({
      where: { id: String(req.params.id), organizationId: org(req) },
      include: { user: { select: { name: true, email: true } } },
    });
    if (!employee) throw fail(404, 'NOT_FOUND', 'Employee not found');
    if (employee.status === 'ACTIVE')
      throw fail(409, 'ALREADY_ACTIVE', 'Employee is already active');
    await db.$transaction(async (tx) => {
      await tx.employee.update({ where: { id: employee.id }, data: { status: 'ACTIVE' } });
      await tx.user.update({ where: { id: employee.userId }, data: { active: true } });
      await audit(tx, req, 'REACTIVATE', 'Employee', employee.id, {
        name: employee.user.name,
        email: employee.user.email,
      });
      const recipients = await tx.userRole.findMany({
        where: { organizationId: org(req), role: { name: { in: ['HR Admin', 'Manager'] } } },
        select: { userId: true },
        distinct: ['userId'],
      });
      const actor = await tx.user.findUnique({ where: { id: user(req) }, select: { name: true } });
      for (const recipient of recipients)
        await notify(
          tx,
          recipient.userId,
          'EMPLOYEE_REACTIVATED',
          'Employee reactivated',
          `${employee.user.name} (${employee.user.email}) was reactivated by ${actor?.name ?? 'a Super Admin'}.`,
        );
    });
    json(res, { id: employee.id, status: 'ACTIVE' });
  }),
);
app.get(
  '/api/employee-workflow-requests',
  asyncRoute(async (req, res) => {
    const isSuperAdmin = req.user!.roles.includes('Super Admin');
    const isHrAdmin = req.user!.roles.includes('HR Admin');
    if (!isSuperAdmin && !isHrAdmin)
      throw fail(403, 'FORBIDDEN', 'Only HR Admins and Super Admins can view these requests');
    const status = String(req.query.status ?? (isSuperAdmin ? 'PENDING' : 'ALL')).toUpperCase();
    const where: Prisma.EmployeeWorkflowRequestWhereInput = {
      organizationId: org(req),
      ...(status === 'ALL' ? {} : { status }),
      ...(!isSuperAdmin ? { requesterId: user(req), type: 'PROJECT_ASSIGNMENT' } : {}),
    };
    const records = await db.employeeWorkflowRequest.findMany({
      where,
      include: {
        requester: { select: { name: true, email: true } },
        employee: { include: { user: { select: { name: true, email: true } } } },
        project: { select: { name: true, key: true } },
        decisionBy: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    json(res, records);
  }),
);
app.post(
  '/api/employee-workflow-requests/reactivation',
  asyncRoute(async (req, res) => {
    if (!req.user!.roles.includes('Manager'))
      throw fail(403, 'FORBIDDEN', 'Only a Manager can request employee reactivation');
    const d = parse(
      z.object({ employeeId: z.string(), justification: z.string().trim().min(10).max(1000) }),
      req.body,
    );
    const employee = await db.employee.findFirst({
      where: { id: d.employeeId, organizationId: org(req) },
      include: { user: { select: { name: true } } },
    });
    if (!employee) throw fail(404, 'NOT_FOUND', 'Employee not found');
    await ensureEmployeeCanBeTarget(employee, org(req), user(req));
    if (employee.status !== 'INACTIVE')
      throw fail(409, 'EMPLOYEE_ACTIVE', 'Employee is already active');
    if (
      await db.employeeWorkflowRequest.findFirst({
        where: {
          organizationId: org(req),
          employeeId: employee.id,
          type: 'REACTIVATION',
          status: 'PENDING',
        },
      })
    )
      throw fail(
        409,
        'REQUEST_PENDING',
        'A reactivation request is already pending for this employee',
      );
    const created = await db.$transaction(async (tx) => {
      const record = await tx.employeeWorkflowRequest.create({
        data: {
          organizationId: org(req),
          requesterId: user(req),
          employeeId: employee.id,
          type: 'REACTIVATION',
          justification: d.justification,
        },
      });
      await audit(tx, req, 'SUBMIT', 'EmployeeReactivationRequest', record.id, {
        employeeId: employee.id,
      });
      const requester = await tx.user.findUnique({
        where: { id: user(req) },
        select: { name: true },
      });
      const admins = await tx.userRole.findMany({
        where: { organizationId: org(req), role: { name: 'Super Admin' } },
        select: { userId: true },
        distinct: ['userId'],
      });
      for (const admin of admins)
        await notify(
          tx,
          admin.userId,
          'EMPLOYEE_WORKFLOW_REQUEST',
          'Employee reactivation requested',
          `${requester?.name ?? 'A Manager'} requested reactivation for ${employee.user.name}. Reason: ${d.justification}`,
        );
      return record;
    });
    json(res, created, undefined, 201);
  }),
);
app.post(
  '/api/employee-workflow-requests/project-assignment',
  asyncRoute(async (req, res) => {
    if (!req.user!.roles.includes('HR Admin'))
      throw fail(403, 'FORBIDDEN', 'Only an HR Admin can request project assignment');
    const d = parse(
      z.object({
        employeeId: z.string(),
        projectId: z.string(),
        justification: z.string().trim().min(10).max(1000),
      }),
      req.body,
    );
    const [employee, project] = await Promise.all([
      db.employee.findFirst({
        where: { id: d.employeeId, organizationId: org(req) },
        include: { user: { select: { name: true } } },
      }),
      db.project.findFirst({
        where: { id: d.projectId, organizationId: org(req) },
        select: { id: true, name: true },
      }),
    ]);
    if (!employee || !project)
      throw fail(404, 'NOT_FOUND', 'Employee or project not found in this workspace');
    await ensureEmployeeCanBeTarget(employee, org(req), user(req));
    if (employee.status !== 'ACTIVE')
      throw fail(
        409,
        'EMPLOYEE_INACTIVE',
        'Reactivate the employee before requesting project assignment',
      );
    if (
      await db.projectMember.findUnique({
        where: { projectId_employeeId: { projectId: project.id, employeeId: employee.id } },
      })
    )
      throw fail(409, 'ALREADY_ASSIGNED', 'Employee is already assigned to this project');
    if (
      await db.employeeWorkflowRequest.findFirst({
        where: {
          organizationId: org(req),
          employeeId: employee.id,
          projectId: project.id,
          type: 'PROJECT_ASSIGNMENT',
          status: 'PENDING',
        },
      })
    )
      throw fail(409, 'REQUEST_PENDING', 'A project assignment request is already pending');
    const created = await db.$transaction(async (tx) => {
      const record = await tx.employeeWorkflowRequest.create({
        data: {
          organizationId: org(req),
          requesterId: user(req),
          employeeId: employee.id,
          projectId: project.id,
          type: 'PROJECT_ASSIGNMENT',
          justification: d.justification,
        },
      });
      await audit(tx, req, 'SUBMIT', 'ProjectAssignmentRequest', record.id, {
        employeeId: employee.id,
        projectId: project.id,
      });
      const requester = await tx.user.findUnique({
        where: { id: user(req) },
        select: { name: true },
      });
      const admins = await tx.userRole.findMany({
        where: { organizationId: org(req), role: { name: 'Super Admin' } },
        select: { userId: true },
        distinct: ['userId'],
      });
      for (const admin of admins)
        await notify(
          tx,
          admin.userId,
          'EMPLOYEE_WORKFLOW_REQUEST',
          'Project assignment requested',
          `${requester?.name ?? 'An HR Admin'} requested ${employee.user.name} for ${project.name}. Reason: ${d.justification}`,
        );
      return record;
    });
    json(res, created, undefined, 201);
  }),
);
app.post(
  '/api/employee-workflow-requests/:id/decision',
  asyncRoute(async (req, res) => {
    if (!req.user!.roles.includes('Super Admin'))
      throw fail(403, 'FORBIDDEN', 'Only a Super Admin can decide employee workflow requests');
    const d = parse(
      z.object({
        decision: z.enum(['APPROVED', 'REJECTED']),
        comment: z.string().trim().max(1000).optional(),
      }),
      req.body,
    );
    const result = await db.$transaction(async (tx) => {
      const request = await tx.employeeWorkflowRequest.findFirst({
        where: { id: String(req.params.id), organizationId: org(req), status: 'PENDING' },
        include: {
          employee: { include: { user: { select: { name: true } } } },
          project: { select: { id: true, name: true } },
        },
      });
      if (!request) throw fail(404, 'NOT_FOUND', 'Pending employee workflow request not found');
      await ensureEmployeeCanBeTarget(request.employee, org(req));
      if (d.decision === 'APPROVED' && request.type === 'REACTIVATION') {
        await tx.employee.update({ where: { id: request.employeeId }, data: { status: 'ACTIVE' } });
        await tx.user.update({ where: { id: request.employee.userId }, data: { active: true } });
      }
      if (d.decision === 'APPROVED' && request.type === 'PROJECT_ASSIGNMENT' && request.projectId) {
        await tx.projectMember.upsert({
          where: {
            projectId_employeeId: { projectId: request.projectId, employeeId: request.employeeId },
          },
          create: {
            projectId: request.projectId,
            employeeId: request.employeeId,
            role: 'Developer',
          },
          update: { role: 'Developer' },
        });
      }
      const updated = await tx.employeeWorkflowRequest.update({
        where: { id: request.id },
        data: {
          status: d.decision,
          decisionById: user(req),
          decisionComment: d.comment,
          decidedAt: new Date(),
        },
      });
      await audit(tx, req, d.decision, 'EmployeeWorkflowRequest', request.id, {
        type: request.type,
        employeeId: request.employeeId,
        projectId: request.projectId,
        comment: d.comment ?? null,
      });
      await notify(
        tx,
        request.requesterId,
        'EMPLOYEE_WORKFLOW_DECISION',
        `Request ${d.decision.toLowerCase()}`,
        `Your ${request.type === 'REACTIVATION' ? 'reactivation' : 'project assignment'} request for ${request.employee.user.name} was ${d.decision.toLowerCase()}.`,
      );
      return updated;
    });
    json(res, result);
  }),
);

const simpleResources = [
  {
    name: 'departments',
    model: 'department',
    permission: 'departments.view',
    createPermission: 'departments.create',
    schema: z.object({ name: z.string().min(2), headId: z.string().optional() }),
  },
  {
    name: 'teams',
    model: 'team',
    permission: 'teams.view',
    createPermission: 'teams.create',
    schema: z.object({
      name: z.string().min(2),
      departmentId: z.string(),
      managerId: z.string().optional(),
    }),
  },
  {
    name: 'projects',
    model: 'project',
    permission: 'projects.view',
    createPermission: 'projects.create',
    schema: z.object({
      name: z.string().min(2),
      key: z.string().min(2).max(10),
      status: z.string().optional(),
      environmentIds: z.array(z.string()).optional(),
    }),
  },
  {
    name: 'roles',
    model: 'role',
    permission: 'roles.view',
    createPermission: 'roles.create',
    schema: z.object({ name: z.string().min(2), description: z.string().optional() }),
  },
  {
    name: 'environments',
    model: 'environment',
    permission: 'environments.view',
    createPermission: 'environments.create',
    schema: z.object({
      name: z.string().trim().min(2),
      slug: z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
      url: environmentUrlSchema,
    }),
  },
] as const;
for (const resource of simpleResources) {
  const model = db[resource.model] as unknown as {
    findMany: (args: unknown) => Promise<unknown[]>;
    count: (args: unknown) => Promise<number>;
    create: (args: unknown) => Promise<unknown>;
  };
  app.get(
    `/api/${resource.name}`,
    allow(resource.permission),
    asyncRoute(async (req, res) => {
      const { page, limit, skip } = pageArgs(req);
      const where =
        resource.model === 'project'
          ? await projectVisibilityWhere(req)
          : {
              organizationId: org(req),
              ...(req.query.search
                ? { name: { contains: String(req.query.search), mode: 'insensitive' } }
                : {}),
            };
      if (resource.model === 'project' && req.query.search)
        (where as Prisma.ProjectWhereInput).name = {
          contains: String(req.query.search),
          mode: 'insensitive',
        };
      const args = {
        where,
        skip,
        take: limit,
        ...(resource.model === 'role'
          ? { include: { permissions: { include: { permission: true } } } }
          : resource.model === 'project'
            ? { include: { environments: { include: { environment: true } } } }
            : {}),
      };
      return paged(res, model.findMany(args), model.count({ where }), page, limit);
    }),
  );
  app.post(
    `/api/${resource.name}`,
    allow(resource.createPermission),
    asyncRoute(async (req, res) => {
      const data = resource.schema.parse(req.body) as Record<string, unknown>;
      if (
        resource.model === 'team' &&
        !(await db.department.findFirst({
          where: { id: String(data.departmentId), organizationId: org(req) },
        }))
      )
        throw fail(400, 'INVALID_DEPARTMENT', 'Team department is not in this organization');
      if (
        resource.model === 'team' &&
        data.managerId &&
        !(await db.employee.findFirst({
          where: { id: String(data.managerId), organizationId: org(req) },
        }))
      )
        throw fail(400, 'INVALID_MANAGER', 'Team manager is not in this organization');
      if (
        resource.model === 'department' &&
        data.headId &&
        !(await db.employee.findFirst({
          where: { id: String(data.headId), organizationId: org(req) },
        }))
      )
        throw fail(400, 'INVALID_HEAD', 'Department head is not in this organization');
      let record: unknown;
      if (resource.model === 'project') {
        const environmentIds = Array.isArray(data.environmentIds)
          ? (data.environmentIds as string[])
          : [];
        const mapped = await db.environment.findMany({
          where: {
            organizationId: org(req),
            ...(environmentIds.length ? { id: { in: environmentIds } } : {}),
          },
        });
        if (environmentIds.length && mapped.length !== new Set(environmentIds).size)
          throw fail(
            400,
            'INVALID_ENVIRONMENT',
            'Project environments must belong to this organization',
          );
        const projectData = { ...data };
        delete projectData.environmentIds;
        record = await db.$transaction(async (tx) => {
          const project = await tx.project.create({
            data: {
              name: String(projectData.name),
              key: String(projectData.key),
              status: typeof projectData.status === 'string' ? projectData.status : 'ACTIVE',
              ownerId: user(req),
              organizationId: org(req),
            },
          });
          if (mapped.length)
            await tx.projectEnvironment.createMany({
              data: mapped.map((e) => ({ projectId: project.id, environmentId: e.id })),
            });
          return project;
        });
      } else record = await model.create({ data: { ...data, organizationId: org(req) } });
      const id = (record as { id: string }).id;
      await db.auditLog.create({
        data: {
          organizationId: org(req),
          actorId: user(req),
          action: 'CREATE',
          resource: resource.name,
          resourceId: id,
          details: { name: String(data.name) },
        },
      });
      json(res, record, undefined, 201);
    }),
  );
}

for (const item of [
  {
    name: 'departments',
    model: db.department,
    edit: 'departments.edit',
    del: 'departments.delete',
  },
  { name: 'teams', model: db.team, edit: 'teams.edit', del: 'teams.delete' },
  {
    name: 'environments',
    model: db.environment,
    edit: 'environments.edit',
    del: 'environments.delete',
  },
] as const) {
  const resourceModel = item.model as unknown as {
    findFirst: (args: unknown) => Promise<{ id: string } | null>;
    update: (args: unknown) => Promise<unknown>;
    delete: (args: unknown) => Promise<unknown>;
  };
  app.patch(
    '/api/' + item.name + '/:id',
    allow(item.edit),
    asyncRoute(async (req, res) => {
      const body =
        item.name === 'departments'
          ? parse(z.object({ name: z.string().trim().min(2).optional() }), req.body)
          : item.name === 'teams'
            ? parse(
                z.object({
                  name: z.string().trim().min(2).optional(),
                  departmentId: z.string().optional(),
                }),
                req.body,
              )
            : parse(
                z.object({
                  name: z.string().trim().min(2).optional(),
                  slug: z
                    .string()
                    .trim()
                    .toLowerCase()
                    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
                    .optional(),
                  url: environmentUrlSchema.optional(),
                }),
                req.body,
              );
      const existing = await resourceModel.findFirst({
        where: { id: String(req.params.id), organizationId: org(req) },
      });
      if (!existing) throw fail(404, 'NOT_FOUND', item.name.slice(0, -1) + ' not found');
      if (
        item.name === 'teams' &&
        'departmentId' in body &&
        !(await db.department.findFirst({
          where: { id: body.departmentId, organizationId: org(req) },
        }))
      )
        throw fail(400, 'INVALID_DEPARTMENT', 'Team department is not in this organization');
      const result = await resourceModel.update({ where: { id: existing.id }, data: body });
      await audit(
        db,
        req,
        'UPDATE',
        item.name.slice(0, -1),
        existing.id,
        body as Prisma.InputJsonValue,
      );
      json(res, result);
    }),
  );
  app.delete(
    '/api/' + item.name + '/:id',
    allow(item.del),
    asyncRoute(async (req, res) => {
      const existing = await resourceModel.findFirst({
        where: { id: String(req.params.id), organizationId: org(req) },
      });
      if (!existing) throw fail(404, 'NOT_FOUND', item.name.slice(0, -1) + ' not found');
      if (item.name === 'departments') {
        const [employees, teams] = await Promise.all([
          db.employee.count({ where: { departmentId: existing.id } }),
          db.team.count({ where: { departmentId: existing.id } }),
        ]);
        if (employees || teams)
          throw fail(
            409,
            'RECORD_IN_USE',
            'Department is assigned to ' +
              employees +
              ' employee(s) and ' +
              teams +
              ' team(s). Reassign them before deleting.',
          );
      }
      if (item.name === 'environments') {
        const [projects, requests] = await Promise.all([
          db.projectEnvironment.count({ where: { environmentId: existing.id } }),
          db.accessRequest.count({ where: { environmentId: existing.id } }),
        ]);
        if (projects || requests)
          throw fail(
            409,
            'RECORD_IN_USE',
            'Environment is used by ' +
              projects +
              ' project mapping(s) and ' +
              requests +
              ' access request(s). Remove those references before deleting.',
          );
      }
      await resourceModel.delete({ where: { id: existing.id } });
      await audit(db, req, 'DELETE', item.name.slice(0, -1), existing.id);
      json(res, { id: existing.id, deleted: true });
    }),
  );
}
app.get(
  '/api/users',
  allow('employees.view'),
  asyncRoute(async (req, res) => {
    const { page, limit, skip } = pageArgs(req);
    const where: Prisma.OrganizationMemberWhereInput = {
      organizationId: org(req),
      ...(req.query.search
        ? { user: { name: { contains: String(req.query.search), mode: 'insensitive' } } }
        : {}),
    };
    return paged(
      res,
      db.organizationMember.findMany({
        where,
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              active: true,
              userRoles: { where: { organizationId: org(req) }, include: { role: true } },
            },
          },
        },
        skip,
        take: limit,
      }),
      db.organizationMember.count({ where }),
      page,
      limit,
    );
  }),
);
app.put(
  '/api/users/:id/roles',
  allow('roles.assign'),
  asyncRoute(async (req, res) => {
    const d = parse(z.object({ roleIds: z.array(z.string()).min(1) }), req.body);
    const target = await db.organizationMember.findFirst({
      where: { organizationId: org(req), userId: String(req.params.id) },
    });
    if (!target) throw fail(404, 'NOT_FOUND', 'User is not in this organization');
    const roles = await db.role.findMany({
      where: { organizationId: org(req), id: { in: d.roleIds } },
    });
    if (roles.length !== new Set(d.roleIds).size)
      throw fail(400, 'INVALID_ROLE', 'A role is not in this organization');
    await db.$transaction(async (tx) => {
      await tx.userRole.deleteMany({
        where: { organizationId: org(req), userId: String(req.params.id) },
      });
      await tx.userRole.createMany({
        data: roles.map((r) => ({
          userId: String(req.params.id),
          roleId: r.id,
          organizationId: org(req),
        })),
      });
      await audit(tx, req, 'ASSIGN_ROLES', 'User', String(req.params.id), { roleIds: d.roleIds });
    });
    json(res, { userId: String(req.params.id), roleIds: d.roleIds });
  }),
);
app.patch(
  '/api/departments/:id',
  allow('departments.edit'),
  asyncRoute(async (req, res) => {
    const d = parse(
      z.object({ name: z.string().min(2).optional(), headId: z.string().nullable().optional() }),
      req.body,
    );
    const exists = await db.department.findFirst({
      where: { id: String(req.params.id), organizationId: org(req) },
    });
    if (!exists) throw fail(404, 'NOT_FOUND', 'Department not found');
    if (
      d.headId &&
      !(await db.employee.findFirst({ where: { id: d.headId, organizationId: org(req) } }))
    )
      throw fail(400, 'INVALID_HEAD', 'Department head is not in this organization');
    const result = await db.department.update({ where: { id: exists.id }, data: d });
    await db.auditLog.create({
      data: {
        organizationId: org(req),
        actorId: user(req),
        action: 'UPDATE',
        resource: 'Department',
        resourceId: result.id,
        details: d,
      },
    });
    json(res, result);
  }),
);
app.post(
  '/api/teams/:id/members',
  allow('teams.edit'),
  asyncRoute(async (req, res) => {
    const d = parse(z.object({ employeeIds: z.array(z.string()).min(1) }), req.body);
    const team = await db.team.findFirst({
      where: { id: String(req.params.id), organizationId: org(req) },
    });
    if (!team) throw fail(404, 'NOT_FOUND', 'Team not found');
    const employees = await db.employee.findMany({
      where: { organizationId: org(req), id: { in: d.employeeIds } },
    });
    if (employees.length !== new Set(d.employeeIds).size)
      throw fail(400, 'INVALID_MEMBER', 'All employees must belong to this organization');
    await db.teamMember.createMany({
      data: employees.map((e) => ({ teamId: team.id, employeeId: e.id })),
      skipDuplicates: true,
    });
    json(
      res,
      await db.team.findUnique({
        where: { id: team.id },
        include: { members: { include: { employee: { include: { user: true } } } } },
      }),
      undefined,
      201,
    );
  }),
);
app.delete(
  '/api/teams/:teamId/members/:employeeId',
  allow('teams.edit'),
  asyncRoute(async (req, res) => {
    const team = await db.team.findFirst({
      where: { id: String(req.params.teamId), organizationId: org(req) },
    });
    if (!team) throw fail(404, 'NOT_FOUND', 'Team not found');
    const result = await db.teamMember.deleteMany({
      where: {
        teamId: team.id,
        employeeId: String(req.params.employeeId),
        employee: { organizationId: org(req) },
      },
    });
    if (!result.count) throw fail(404, 'NOT_FOUND', 'Team member not found');
    json(res, { removed: true });
  }),
);
app.patch(
  '/api/projects/:id',
  allow('projects.edit'),
  asyncRoute(async (req, res) => {
    const d = parse(
      z.object({
        name: z.string().min(2).optional(),
        key: z.string().min(2).max(10).optional(),
        status: z.enum(['ACTIVE', 'ARCHIVED', 'COMPLETED']).optional(),
        ownerId: z.string().nullable().optional(),
        startDate: z.string().datetime().nullable().optional(),
        endDate: z.string().datetime().nullable().optional(),
        environmentIds: z.array(z.string()).optional(),
      }),
      req.body,
    );
    const project = await db.project.findFirst({
      where: { id: String(req.params.id), organizationId: org(req) },
    });
    if (!project) throw fail(404, 'NOT_FOUND', 'Project not found');
    if (
      d.key &&
      (await db.project.findFirst({
        where: { organizationId: org(req), key: d.key, id: { not: project.id } },
      }))
    )
      throw fail(409, 'DUPLICATE_PROJECT_KEY', 'A project with this key already exists');
    if (d.ownerId) {
      const member = await db.organizationMember.findFirst({
        where: { organizationId: org(req), userId: d.ownerId },
      });
      if (!member) throw fail(400, 'INVALID_OWNER', 'Project owner must be in this organization');
    }
    let environments: { id: string }[] = [];
    if (d.environmentIds) {
      environments = await db.environment.findMany({
        where: { organizationId: org(req), id: { in: d.environmentIds } },
        select: { id: true },
      });
      if (environments.length !== new Set(d.environmentIds).size)
        throw fail(
          400,
          'INVALID_ENVIRONMENT',
          'Project environments must belong to this organization',
        );
    }
    const { environmentIds, ...projectData } = d;
    const result = await db.$transaction(async (tx) => {
      const updated = await tx.project.update({
        where: { id: project.id },
        data: {
          ...projectData,
          startDate: d.startDate ? new Date(d.startDate) : d.startDate,
          endDate: d.endDate ? new Date(d.endDate) : d.endDate,
        },
      });
      if (environmentIds) {
        await tx.projectEnvironment.deleteMany({ where: { projectId: project.id } });
        if (environments.length)
          await tx.projectEnvironment.createMany({
            data: environments.map((environment) => ({
              projectId: project.id,
              environmentId: environment.id,
            })),
          });
      }
      await audit(tx, req, 'UPDATE', 'Project', updated.id, d as Prisma.InputJsonValue);
      return updated;
    });
    json(res, result);
  }),
);
app.put(
  '/api/projects/:id/environments',
  allow('projects.edit'),
  asyncRoute(async (req, res) => {
    const d = parse(z.object({ environmentIds: z.array(z.string()) }), req.body);
    const project = await db.project.findFirst({
      where: { id: String(req.params.id), organizationId: org(req) },
    });
    if (!project) throw fail(404, 'NOT_FOUND', 'Project not found');
    const environments = await db.environment.findMany({
      where: { organizationId: org(req), id: { in: d.environmentIds } },
    });
    if (environments.length !== new Set(d.environmentIds).size)
      throw fail(400, 'INVALID_ENVIRONMENT', 'Environment is not in this organization');
    await db.$transaction(async (tx) => {
      await tx.projectEnvironment.deleteMany({ where: { projectId: project.id } });
      await tx.projectEnvironment.createMany({
        data: environments.map((e) => ({ projectId: project.id, environmentId: e.id })),
      });
      await audit(tx, req, 'MAP_ENVIRONMENTS', 'Project', project.id, {
        environmentIds: d.environmentIds,
      });
    });
    json(res, { projectId: project.id, environmentIds: d.environmentIds });
  }),
);
app.get(
  '/api/permissions',
  allow('roles.view'),
  asyncRoute(async (_req, res) =>
    json(res, await db.permission.findMany({ orderBy: [{ resource: 'asc' }, { action: 'asc' }] })),
  ),
);
app.post(
  '/api/roles/:id/duplicate',
  allow('roles.create'),
  asyncRoute(async (req, res) => {
    const d = parse(z.object({ name: z.string().min(2) }), req.body);
    const source = await db.role.findFirst({
      where: { id: String(req.params.id), organizationId: org(req) },
      include: { permissions: true },
    });
    if (!source) throw fail(404, 'NOT_FOUND', 'Role not found');
    const copy = await db.$transaction(async (tx) => {
      const role = await tx.role.create({
        data: {
          organizationId: org(req),
          name: d.name,
          description: `Custom role based on ${source.name}`,
          isSystem: false,
        },
      });
      await tx.rolePermission.createMany({
        data: source.permissions.map((p) => ({ roleId: role.id, permissionId: p.permissionId })),
      });
      await audit(tx, req, 'DUPLICATE', 'Role', role.id, { sourceRoleId: source.id });
      return role;
    });
    json(res, copy, undefined, 201);
  }),
);
app.delete(
  '/api/roles/:id',
  allow('roles.delete'),
  asyncRoute(async (req, res) => {
    const role = await db.role.findFirst({
      where: { id: String(req.params.id), organizationId: org(req) },
    });
    if (!role) throw fail(404, 'NOT_FOUND', 'Role not found');
    if (role.name === 'Super Admin')
      throw fail(400, 'PROTECTED_ROLE', 'The Super Admin role cannot be deleted');
    if (role.isSystem && !req.user!.roles.includes('Super Admin'))
      throw fail(400, 'SYSTEM_ROLE', 'Only a Super Admin can delete default roles');
    const assigned = await db.userRole.count({
      where: { roleId: role.id, organizationId: org(req) },
    });
    if (assigned) throw fail(409, 'ROLE_ASSIGNED', 'Unassign this role before deleting it');
    await db.$transaction(async (tx) => {
      await audit(tx, req, 'DELETE', 'Role', role.id, { name: role.name });
      await tx.role.delete({ where: { id: role.id } });
    });
    json(res, { deleted: true });
  }),
);
app.put(
  '/api/roles/:id/permissions',
  allow('roles.edit'),
  asyncRoute(async (req, res) => {
    const d = parse(z.object({ permissionIds: z.array(z.string()) }), req.body);
    const role = await db.role.findFirst({
      where: { id: String(req.params.id), organizationId: org(req) },
    });
    if (!role) throw fail(404, 'NOT_FOUND', 'Role not found');
    if (role.isSystem && !req.user!.roles.includes('Super Admin'))
      throw fail(400, 'SYSTEM_ROLE', 'Only a Super Admin can edit default roles');
    if (role.name === 'Super Admin') {
      const critical = await db.permission.findMany({
        where: {
          OR: [
            { resource: 'roles', action: { in: ['view', 'edit', 'assign'] } },
            { resource: 'employees', action: { in: ['view', 'edit'] } },
          ],
        },
      });
      if (critical.some((permission) => !d.permissionIds.includes(permission.id)))
        throw fail(
          400,
          'ADMIN_ACCESS_REQUIRED',
          'Super Admin must retain employee view/edit and role view/edit/assign permissions',
        );
    }
    const records = await db.permission.findMany({ where: { id: { in: d.permissionIds } } });
    if (records.length !== new Set(d.permissionIds).size)
      throw fail(400, 'INVALID_PERMISSION', 'Unknown permission');
    await db.$transaction(async (tx) => {
      await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
      await tx.rolePermission.createMany({
        data: records.map((p) => ({ roleId: role.id, permissionId: p.id })),
      });
      await audit(tx, req, 'UPDATE_PERMISSIONS', 'Role', role.id, {
        permissionIds: d.permissionIds,
      });
    });
    json(res, { roleId: role.id, permissionIds: d.permissionIds });
  }),
);

app.get(
  '/api/access-requests',
  allow('accessRequests.view'),
  asyncRoute(async (req, res) => {
    const { page, limit, skip } = pageArgs(req);
    const where: Prisma.AccessRequestWhereInput = {
      organizationId: org(req),
      ...(req.query.status ? { status: String(req.query.status).toUpperCase() } : {}),
      ...(req.query.projectId ? { projectId: String(req.query.projectId) } : {}),
    };
    if (!req.user!.roles.includes('Super Admin')) {
      if (req.user!.permissions.includes('accessRequests.approve'))
        where.OR = [{ requesterId: user(req) }, { project: { ownerId: user(req) } }];
      else where.requesterId = user(req);
    }
    return paged(
      res,
      db.accessRequest.findMany({
        where,
        include: {
          requester: { select: { name: true, email: true } },
          project: true,
          environment: true,
          approvals: true,
        },
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      db.accessRequest.count({ where }),
      page,
      limit,
    );
  }),
);
app.post(
  '/api/access-requests/bulk',
  allow('accessRequests.submit'),
  asyncRoute(async (req, res) => {
    const d = parse(
      z.object({
        projectId: z.string(),
        environmentIds: z.array(z.string()).min(1).max(25),
        justification: z.string().min(10),
      }),
      req.body,
    );
    const project = await db.project.findFirst({
      where: { id: d.projectId, organizationId: org(req) },
    });
    if (!project) throw fail(404, 'INVALID_TARGET', 'Project not found in this organization');
    const mappings = await db.projectEnvironment.findMany({
      where: { projectId: project.id, environmentId: { in: d.environmentIds } },
      include: { environment: true },
    });
    if (mappings.length !== new Set(d.environmentIds).size)
      throw fail(
        404,
        'INVALID_TARGET',
        'Every selected environment must be mapped to this project',
      );
    const created = await db.$transaction(async (tx) => {
      const requests = [];
      for (const mapping of mappings) {
        const request = await tx.accessRequest.create({
          data: {
            projectId: project.id,
            environmentId: mapping.environmentId,
            requestedRole: 'Developer',
            justification: d.justification,
            organizationId: org(req),
            requesterId: user(req),
          },
        });
        requests.push(request);
        await audit(tx, req, 'SUBMIT', 'AccessRequest', request.id, {
          projectId: project.id,
          environmentId: mapping.environmentId,
          requestedRole: 'Developer',
        });
      }
      const managers = await tx.userRole.findMany({
        where: { organizationId: org(req), role: { name: { in: ['Manager', 'Super Admin'] } } },
        select: { userId: true },
        distinct: ['userId'],
      });
      const environmentNames = mappings.map((mapping) => mapping.environment.name).join(', ');
      const requester = await tx.user.findUnique({
        where: { id: user(req) },
        select: { name: true },
      });
      for (const manager of managers)
        await notify(
          tx,
          manager.userId,
          'ACCESS_REQUEST',
          'New access request',
          `${requester?.name ?? 'An employee'} requested ${project.name} (${environmentNames}). Reason: ${d.justification}`,
        );
      return requests;
    });
    json(res, created, undefined, 201);
  }),
);
app.post(
  '/api/access-requests',
  allow('accessRequests.submit'),
  asyncRoute(async (req, res) => {
    const d = parse(
      z.object({
        projectId: z.string(),
        environmentId: z.string(),
        requestedRole: z.enum(['Viewer', 'Developer']).optional().default('Developer'),
        justification: z.string().min(10),
      }),
      req.body,
    );
    const [project, environment, mapping] = await Promise.all([
      db.project.findFirst({ where: { id: d.projectId, organizationId: org(req) } }),
      db.environment.findFirst({ where: { id: d.environmentId, organizationId: org(req) } }),
      db.projectEnvironment.findUnique({
        where: {
          projectId_environmentId: { projectId: d.projectId, environmentId: d.environmentId },
        },
      }),
    ]);
    if (!project || !environment || !mapping)
      throw fail(
        404,
        'INVALID_TARGET',
        'Project and mapped environment must belong to this organization',
      );
    const created = await db.$transaction(async (tx) => {
      const request = await tx.accessRequest.create({
        data: { ...d, organizationId: org(req), requesterId: user(req) },
      });
      await audit(tx, req, 'SUBMIT', 'AccessRequest', request.id, {
        projectId: d.projectId,
        environmentId: d.environmentId,
        requestedRole: d.requestedRole,
      });
      const managers = await tx.userRole.findMany({
        where: { organizationId: org(req), role: { name: { in: ['Manager', 'Super Admin'] } } },
        select: { userId: true },
      });
      const requester = await tx.user.findUnique({
        where: { id: user(req) },
        select: { name: true },
      });
      for (const manager of managers)
        await notify(
          tx,
          manager.userId,
          'ACCESS_REQUEST',
          'New access request',
          `${requester?.name ?? 'An employee'} requested ${project.name} (${environment.name}). Reason: ${d.justification}`,
        );
      return request;
    });
    json(res, created, undefined, 201);
  }),
);
app.post(
  '/api/approvals/:id/decision',
  allow('accessRequests.approve'),
  asyncRoute(async (req, res) => {
    if (!req.user!.roles.includes('Super Admin'))
      throw fail(403, 'FORBIDDEN', 'Only a Super Admin can decide access requests');
    const d = parse(
      z.object({
        decision: z.enum(['APPROVED', 'REJECTED']),
        comment: z.string().max(1000).optional(),
      }),
      req.body,
    );
    const result = await db.$transaction(async (tx) => {
      const request = await tx.accessRequest.findFirst({
        where: { id: String(req.params.id), organizationId: org(req), status: 'PENDING' },
        include: { project: { select: { name: true } } },
      });
      if (!request) throw fail(404, 'NOT_FOUND', 'Pending request not found');
      const status = d.decision;
      const updated = await tx.accessRequest.update({
        where: { id: request.id },
        data: { status },
      });
      await tx.approval.create({
        data: {
          requestId: request.id,
          approverId: user(req),
          decision: status,
          comment: d.comment,
        },
      });
      if (status === 'APPROVED') {
        const employee = await tx.employee.findFirst({
          where: { userId: request.requesterId, organizationId: org(req) },
        });
        if (employee)
          await tx.projectMember.upsert({
            where: {
              projectId_employeeId: { projectId: request.projectId, employeeId: employee.id },
            },
            create: { projectId: request.projectId, employeeId: employee.id, role: 'Developer' },
            update: { role: 'Developer' },
          });
      }
      await audit(tx, req, status, 'AccessRequest', request.id, { comment: d.comment ?? null });
      const actor = await tx.user.findUnique({ where: { id: user(req) }, select: { name: true } });
      await notify(
        tx,
        request.requesterId,
        'ACCESS_DECISION',
        `Request ${status.toLowerCase()}`,
        `${actor?.name ?? 'A Super Admin'} ${status.toLowerCase()} your request for ${request.project.name} (${request.requestedRole} access).`,
      );
      return updated;
    });
    json(res, result);
  }),
);
app.patch(
  '/api/access-requests/:id/cancel',
  allow('accessRequests.submit'),
  asyncRoute(async (req, res) => {
    const request = await db.accessRequest.findFirst({
      where: {
        id: String(req.params.id),
        organizationId: org(req),
        requesterId: user(req),
        status: 'PENDING',
      },
    });
    if (!request) throw fail(404, 'NOT_FOUND', 'Pending request not found');
    const updated = await db.accessRequest.update({
      where: { id: request.id },
      data: { status: 'CANCELLED' },
    });
    json(res, updated);
  }),
);
app.get(
  '/api/approvals',
  allow('accessRequests.approve'),
  asyncRoute(async (req, res) => {
    if (!req.user!.roles.includes('Super Admin'))
      throw fail(403, 'FORBIDDEN', 'Only a Super Admin can review access requests');
    const status = String(req.query.status ?? 'PENDING').toUpperCase();
    const where: Prisma.AccessRequestWhereInput = { organizationId: org(req), status };
    const items = await db.accessRequest.findMany({
      where,
      include: {
        requester: { select: { name: true, email: true } },
        project: true,
        environment: true,
        approvals: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    json(res, items);
  }),
);
app.get(
  '/api/audit-logs',
  asyncRoute(async (_req, _res) => {
    throw fail(404, 'NOT_FOUND', 'Audit logs have been removed from the application');
  }),
);
app.get(
  '/api/notifications',
  asyncRoute(async (req, res) =>
    json(
      res,
      await db.notification.findMany({
        where: { userId: user(req) },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ),
  ),
);
app.patch(
  '/api/notifications/:id/read',
  asyncRoute(async (req, res) => {
    const result = await db.notification.updateMany({
      where: { id: String(req.params.id), userId: user(req) },
      data: { readAt: new Date() },
    });
    if (!result.count) throw fail(404, 'NOT_FOUND', 'Notification not found');
    json(res, { read: true });
  }),
);
app.post(
  '/api/notifications/read-all',
  asyncRoute(async (req, res) => {
    await db.notification.updateMany({
      where: { userId: user(req), readAt: null },
      data: { readAt: new Date() },
    });
    json(res, { read: true });
  }),
);
app.get(
  '/api/search',
  asyncRoute(async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    if (q.length < 2) return json(res, []);
    const projectWhere = await projectVisibilityWhere(req);
    projectWhere.name = { contains: q, mode: 'insensitive' };
    const [employees, departments, projects, roles] = await Promise.all([
      db.employee.findMany({
        where: { organizationId: org(req), user: { name: { contains: q, mode: 'insensitive' } } },
        include: { user: { select: { name: true, email: true } } },
        take: 5,
      }),
      db.department.findMany({
        where: { organizationId: org(req), name: { contains: q, mode: 'insensitive' } },
        take: 5,
      }),
      db.project.findMany({ where: projectWhere, take: 5 }),
      db.role.findMany({
        where: { organizationId: org(req), name: { contains: q, mode: 'insensitive' } },
        take: 5,
      }),
    ]);
    json(res, { employees, departments, projects, roles });
  }),
);
if (process.env.NODE_ENV === 'production') {
  const clientDirectory = resolve(process.cwd(), 'dist');
  app.use(express.static(clientDirectory, { index: false, maxAge: '1y' }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(resolve(clientDirectory, 'index.html'), (error) => {
      if (error) next(error);
    });
  });
}
app.use((_req, res) =>
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'API route not found' } }),
);
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof z.ZodError)
    return res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'Invalid request', details: err.flatten() },
    });
  const e = err as Error & { status?: number; code?: string };
  res.status(e.status ?? 500).json({
    error: { code: e.code ?? 'REQUEST_FAILED', message: e.message ?? 'Unexpected server error' },
  });
});
export { app, db };
