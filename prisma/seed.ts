import { PrismaClient } from '@prisma/client';
import { randomBytes, scrypt as scryptCb } from 'node:crypto';
import { promisify } from 'node:util';
const db = new PrismaClient();
const scrypt = promisify(scryptCb);
async function passwordHash(password: string) {
  const salt = randomBytes(16).toString('hex');
  const key = (await scrypt(password, salt, 64)) as Buffer;
  return `scrypt$${salt}$${key.toString('hex')}`;
}
async function main() {
  const org = await db.organization.upsert({
    where: { slug: 'acme-demo' },
    update: { name: 'Acme, Inc.' },
    create: { name: 'Acme, Inc.', slug: 'acme-demo' },
  });
  const roleNames = [
    'Super Admin',
    'HR Admin',
    'Manager',
    'Developer',
    'Viewer',
    'Project Contributor',
  ];
  const roles = Object.fromEntries(
    await Promise.all(
      roleNames.map(async (name) => [
        name,
        await db.role.upsert({
          where: { organizationId_name: { organizationId: org.id, name } },
          update: {},
          create: {
            organizationId: org.id,
            name,
            isSystem: ['Super Admin', 'HR Admin', 'Manager', 'Developer', 'Viewer'].includes(name),
          },
        }),
      ]),
    ),
  ) as Record<string, { id: string }>;
  const permissions = [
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
  const permissionRecords = await Promise.all(
    permissions.map(([resource, action]) =>
      db.permission.upsert({
        where: { resource_action_scope: { resource, action, scope: 'ORGANIZATION' } },
        update: {},
        create: { resource, action, scope: 'ORGANIZATION' },
      }),
    ),
  );
  const all = permissionRecords.map((p) => p.id);
  const by = (names: string[]) =>
    permissionRecords.filter((p) => names.includes(p.resource + '.' + p.action)).map((p) => p.id);
  const matrix: Record<string, string[]> = {
    'Super Admin': all,
    'HR Admin': by([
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
    ]),
    Manager: by([
      'employees.view',
      'departments.view',
      'teams.view',
      'projects.view',
      'projects.edit',
      'accessRequests.view',
      'accessRequests.approve',
      'environments.view',
      'notifications.view',
    ]),
    Developer: by([
      'employees.view',
      'projects.view',
      'accessRequests.view',
      'accessRequests.submit',
      'notifications.view',
    ]),
    Viewer: by([
      'employees.view',
      'departments.view',
      'teams.view',
      'projects.view',
      'notifications.view',
    ]),
    'Project Contributor': by(['projects.view', 'accessRequests.submit']),
  };
  for (const [roleName, ids] of Object.entries(matrix)) {
    await db.rolePermission.deleteMany({ where: { roleId: roles[roleName].id } });
    await db.rolePermission.createMany({
      data: ids.map((permissionId) => ({ roleId: roles[roleName].id, permissionId })),
      skipDuplicates: true,
    });
  }
  const departmentNames = ['Engineering', 'Design', 'Product', 'Marketing', 'People & Operations'];
  const departments = Object.fromEntries(
    await Promise.all(
      departmentNames.map(async (name) => [
        name,
        await db.department.upsert({
          where: { organizationId_name: { organizationId: org.id, name } },
          update: {},
          create: { organizationId: org.id, name },
        }),
      ]),
    ),
  ) as Record<string, { id: string }>;
  const envNames = ['Development', 'QA', 'Staging', 'Production'];
  const envs = Object.fromEntries(
    await Promise.all(
      envNames.map(async (name) => [
        name,
        await db.environment.upsert({
          where: { organizationId_slug: { organizationId: org.id, slug: name.toLowerCase() } },
          update: { name },
          create: { organizationId: org.id, name, slug: name.toLowerCase() },
        }),
      ]),
    ),
  ) as Record<string, { id: string; name: string }>;
  const projectData = [
    ['Mobile App Redesign', 'MOB', 'Design'],
    ['API Platform', 'API', 'Engineering'],
    ['Website V2', 'WEB', 'Product'],
    ['Data Warehouse', 'DATA', 'Engineering'],
    ['Customer Portal', 'PORTAL', 'Product'],
  ];
  const projects = [] as { id: string; name: string; key: string }[];
  for (const [name, key] of projectData) {
    projects.push(
      await db.project.upsert({
        where: { organizationId_key: { organizationId: org.id, key } },
        update: { name },
        create: { organizationId: org.id, name, key, status: 'ACTIVE' },
      }),
    );
  }
  const accounts = [
    ['jamie@acme.io', 'Jamie Davidson', 'Super Admin', 'People & Operations', 'Administrator'],
    ['alex@acme.io', 'Alex Morgan', 'HR Admin', 'People & Operations', 'HR Administrator'],
    ['taylor@acme.io', 'Taylor Brooks', 'HR Admin', 'People & Operations', 'HR Administrator'],
    ['sam@acme.io', 'Sam Rivera', 'Manager', 'Engineering', 'Engineering Manager'],
    ['jordan@acme.io', 'Jordan Lee', 'Manager', 'Product', 'Product Manager'],
    ['casey@acme.io', 'Casey Nguyen', 'Manager', 'Design', 'Design Manager'],
    ...Array.from(
      { length: 10 },
      (_, i) =>
        [
          `developer${i + 1}@acme.io`,
          `Developer ${String(i + 1).padStart(2, '0')}`,
          'Developer',
          i % 2 ? 'Product' : 'Engineering',
          'Software Developer',
        ] as string[],
    ),
    ['viewer1@acme.io', 'Riley Morgan', 'Viewer', 'Marketing', 'Business Analyst'],
    ['viewer2@acme.io', 'Avery Chen', 'Viewer', 'Design', 'Research Analyst'],
  ];
  const seeded = [] as {
    userId: string;
    employeeId: string;
    name: string;
    role: string;
    department: string;
  }[];
  const hash = await passwordHash('DemoPass123!');
  for (const [email, name, role, department, designation] of accounts) {
    const account = await db.user.upsert({
      where: { email },
      update: { name, active: true, passwordHash: hash },
      create: { email, name, passwordHash: hash },
    });
    await db.organizationMember.upsert({
      where: { organizationId_userId: { organizationId: org.id, userId: account.id } },
      update: {},
      create: { organizationId: org.id, userId: account.id },
    });
    const employee = await db.employee.upsert({
      where: { userId: account.id },
      update: {
        organizationId: org.id,
        designation,
        departmentId: departments[department].id,
        status: 'ACTIVE',
      },
      create: {
        organizationId: org.id,
        userId: account.id,
        designation,
        departmentId: departments[department].id,
      },
    });
    await db.userRole.upsert({
      where: {
        userId_roleId_organizationId: {
          userId: account.id,
          roleId: roles[role].id,
          organizationId: org.id,
        },
      },
      update: {},
      create: { userId: account.id, roleId: roles[role].id, organizationId: org.id },
    });
    seeded.push({ userId: account.id, employeeId: employee.id, name, role, department });
  }
  for (const d of departmentNames) {
    const head = seeded.find((x) => x.role === 'Manager' && x.department === d);
    if (head)
      await db.department.update({
        where: { id: departments[d].id },
        data: { headId: head.employeeId },
      });
  }
  const teamData = [
    ['Platform', 'Engineering'],
    ['Client Applications', 'Engineering'],
    ['Product Design', 'Design'],
    ['Product Strategy', 'Product'],
    ['Growth', 'Marketing'],
  ];
  for (const [name, department] of teamData) {
    const team = await db.team.upsert({
      where: { departmentId_name: { departmentId: departments[department].id, name } },
      update: {},
      create: { organizationId: org.id, departmentId: departments[department].id, name },
    });
    const group = seeded.filter((x) => x.department === department);
    for (const member of group.slice(0, 4))
      await db.teamMember.upsert({
        where: { teamId_employeeId: { teamId: team.id, employeeId: member.employeeId } },
        update: {},
        create: { teamId: team.id, employeeId: member.employeeId },
      });
  }
  const managers = seeded.filter((x) => x.role === 'Manager');
  for (let i = 0; i < projects.length; i++) {
    const manager = managers[i % managers.length];
    await db.project.update({ where: { id: projects[i].id }, data: { ownerId: manager.userId } });
    for (const env of Object.values(envs))
      await db.projectEnvironment.upsert({
        where: { projectId_environmentId: { projectId: projects[i].id, environmentId: env.id } },
        update: {},
        create: { projectId: projects[i].id, environmentId: env.id },
      });
  }
  const devs = seeded.filter((x) => x.role === 'Developer');
  const examples = [
    {
      dev: 0,
      project: 0,
      environment: 'Production',
      role: 'Developer',
      status: 'PENDING',
      justification:
        'I need to validate the release candidate and investigate a production-only rendering issue.',
    },
    {
      dev: 1,
      project: 1,
      environment: 'Staging',
      role: 'Developer',
      status: 'PENDING',
      justification: 'I need staging access to verify the API integration before the next release.',
    },
    {
      dev: 2,
      project: 2,
      environment: 'QA',
      role: 'Viewer',
      status: 'PENDING',
      justification: 'I need to review the QA test results for my assigned feature.',
    },
    {
      dev: 3,
      project: 3,
      environment: 'Development',
      role: 'Developer',
      status: 'APPROVED',
      justification: 'I need development access to implement the analytics pipeline.',
    },
    {
      dev: 4,
      project: 4,
      environment: 'Production',
      role: 'Developer',
      status: 'REJECTED',
      justification: 'I need production access to review customer portal behavior.',
    },
  ] as const;
  for (const item of examples) {
    const requester = devs[item.dev],
      project = projects[item.project],
      environment = envs[item.environment],
      approver = managers[item.project % managers.length];
    let request = await db.accessRequest.findFirst({
      where: {
        organizationId: org.id,
        requesterId: requester.userId,
        projectId: project.id,
        environmentId: environment.id,
        justification: item.justification,
      },
    });
    if (!request)
      request = await db.accessRequest.create({
        data: {
          organizationId: org.id,
          requesterId: requester.userId,
          projectId: project.id,
          environmentId: environment.id,
          requestedRole: item.role,
          justification: item.justification,
          status: item.status,
        },
      });
    await db.auditLog.upsert({
      where: { id: `seed-${request.id}` },
      update: {},
      create: {
        id: `seed-${request.id}`,
        organizationId: org.id,
        actorId: requester.userId,
        action: 'SUBMIT',
        resource: 'AccessRequest',
        resourceId: request.id,
        details: { project: project.key, environment: environment.name },
      },
    });
    if (item.status === 'PENDING') {
      await db.notification.upsert({
        where: { id: `seed-notification-${request.id}` },
        update: {},
        create: {
          id: `seed-notification-${request.id}`,
          userId: approver.userId,
          type: 'ACCESS_REQUEST',
          title: 'New access request',
          body: `${requester.name} requested ${environment.name} access to ${project.name}.`,
        },
      });
    } else {
      const approval = await db.approval.findFirst({ where: { requestId: request.id } });
      if (!approval)
        await db.approval.create({
          data: {
            requestId: request.id,
            approverId: approver.userId,
            decision: item.status,
            comment:
              item.status === 'APPROVED'
                ? 'Approved for assigned project delivery.'
                : 'Production access requires a separate on-call assignment.',
          },
        });
      await db.projectMember.upsert({
        where: {
          projectId_employeeId: { projectId: project.id, employeeId: requester.employeeId },
        },
        update: { role: item.status === 'APPROVED' ? item.role : 'Viewer' },
        create: {
          projectId: project.id,
          employeeId: requester.employeeId,
          role: item.status === 'APPROVED' ? item.role : 'Viewer',
        },
      });
      await db.notification.upsert({
        where: { id: `seed-notification-${request.id}` },
        update: {},
        create: {
          id: `seed-notification-${request.id}`,
          userId: requester.userId,
          type: 'ACCESS_DECISION',
          title: `Request ${item.status.toLowerCase()}`,
          body: `Your ${project.name} request was ${item.status.toLowerCase()}.`,
        },
      });
    }
  }
  const welcome = seeded[0];
  await db.notification.upsert({
    where: { id: 'seed-welcome' },
    update: {},
    create: {
      id: 'seed-welcome',
      userId: welcome.userId,
      type: 'WELCOME',
      title: 'Welcome to TeamSphere',
      body: 'Your demo workspace is ready.',
    },
  });
  console.log(
    `Seeded ${org.name}: ${seeded.length} employees, ${projects.length} projects, ${envNames.length} environments. Shared demo password: DemoPass123!`,
  );
}
main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
