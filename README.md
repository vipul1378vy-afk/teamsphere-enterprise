# TeamSphere

**TeamSphere is a workforce and project access management app.** A workspace can organize employees, roles, departments, teams, projects, and environments. Employees request access; HR Admins and Managers can submit specific employee workflow requests; Super Admins review and decide them.

This repository is the source code for the TeamSphere portfolio project. It starts with an empty database: the first person creates the workspace and becomes its Super Admin. Normal setup does not create sample employees or projects.

Repository: [vipul1378vy-afk/teamsphere-enterprise](https://github.com/vipul1378vy-afk/teamsphere-enterprise)

Live demo: [https://teamsphere-enterprise.onrender.com](https://teamsphere-enterprise.onrender.com)

## What you can do

- Manage employee accounts and assign workspace roles.
- Organize employees into departments and teams.
- Create projects and map Testing, Staging, Production, or other environments to them.
- Let employees request access to one or more mapped project environments.
- Let HR Admins request that an active employee join a project.
- Let Managers request reactivation of an inactive employee.
- Let Super Admins approve or reject requests and notify the people involved.
- Review role permissions, notifications, workspace totals, and employee-specific project/environment views.

### Roles at a glance

| Role            | Typical use                                                                                                                   |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **Super Admin** | Manages the workspace and roles; approves requests; can reactivate employees. The first workspace account receives this role. |
| **HR Admin**    | Creates employee accounts and requests project assignments for active employees.                                              |
| **Manager**     | Reviews permitted workspace information and requests reactivation for inactive employees.                                     |
| **Developer**   | Views assigned projects and requests project-environment access.                                                              |
| **Viewer**      | Reads the workspace information allowed by its permissions.                                                                   |

Permissions are checked by the API. A page or button hidden in the UI is not the security boundary.

## Start using the app

There are two ways to try TeamSphere:

1. **Use the deployed demo:** Open [TeamSphere on Render](https://teamsphere-enterprise.onrender.com) and sign in with an account created by the workspace Super Admin. Ask them for your workspace slug if the sign-in form requests it. Public demo credentials are not stored in this repository.
2. **Run your own local workspace:** Follow the setup below. You will create a fresh database and become its Super Admin.

## Run locally on Windows

### Requirements

- Node.js 22 or newer and npm
- PostgreSQL 16 or newer, or a Supabase PostgreSQL database
- PowerShell (the commands below use `npm.cmd` to work when PowerShell blocks `npm.ps1`)

### 1. Get the code

```powershell
git clone https://github.com/vipul1378vy-afk/teamsphere-enterprise.git
cd teamsphere-enterprise
npm.cmd ci
```

If the project is already open in VS Code, open its integrated terminal at the project root and continue with the next step.

### 2. Configure PostgreSQL

Copy the example environment file:

```powershell
Copy-Item .env.example .env
```

The example is configured for a local PostgreSQL database named `teamsphere`, using the local-only role `teamsphere` and password `teamsphere_local_dev_only`. These example credentials are for a local development machine only.

Start PostgreSQL and create the role and database. You can do this in pgAdmin or in `psql` as a PostgreSQL administrator:

```sql
CREATE ROLE teamsphere WITH LOGIN PASSWORD 'teamsphere_local_dev_only';
CREATE DATABASE teamsphere OWNER teamsphere;
```

If the role already exists, update it instead of creating it again:

```sql
ALTER ROLE teamsphere WITH LOGIN PASSWORD 'teamsphere_local_dev_only';
ALTER DATABASE teamsphere OWNER TO teamsphere;
```

Confirm PostgreSQL is listening on port `5432`. The `DATABASE_URL` in `.env.example` expects `localhost:5432`; edit it if your database uses a different host, port, database name, or password.

If you use Supabase instead, put a **Session Pooler** connection URI in `DATABASE_URL`. Keep its password private. Use a development database for local changes; do not point local experiments at a database containing important live data. If a password contains URL-reserved characters such as `@` or `#`, URL-encode those characters in the password portion of the URI.

The example `JWT_SECRET` is for local development. Replace it with a private random value of at least 32 characters before using the app outside your own machine. Never commit `.env`; it is ignored by Git.

### 3. Generate Prisma Client and apply migrations

Run these commands from the project root:

```powershell
npm.cmd run db:generate
npm.cmd run db:deploy
```

`db:generate` creates the Prisma Client from the schema. `db:deploy` applies the migration files checked into `prisma/migrations` to the database in `DATABASE_URL`.

For normal first-time setup, use `db:deploy`. `db:migrate` is the development migration command and Prisma may need the database role to create a shadow database.

### 4. Start the API and web app

Open **two PowerShell terminals**, both at the project root.

In Terminal 1, start the API:

```powershell
npm.cmd run server
```

Leave it running. In Terminal 2, start the web UI:

```powershell
npm.cmd run dev
```

Open [http://localhost:5173](http://localhost:5173). Vite forwards `/api` requests to the API at `http://localhost:4000`.

To stop the servers, press `Ctrl+C` in each terminal.

### 5. Create your workspace

On the first visit to a fresh database, choose **Create your workspace** and enter:

- **Organization name:** for example, `QuickResume`
- **Workspace URL slug:** for example, `quickresume` (lowercase letters, numbers, and hyphens)
- **Your name and work email**
- **Password:** at least 10 characters; save it securely

The first account becomes the workspace **Super Admin**. Workspace setup happens once per database. Later visitors to that database sign in with an account created by an administrator. There is no public employee sign-up or password recovery flow.

## First-time workspace walkthrough

Use fictional records while learning the app. These values are examples; replace them with data you control.

### Step 1: Create a department

Open **Departments → Add department**.

- Name: `Engineering`

Departments group employees by their business function. Other examples are `Product` and `Customer Support`.

### Step 2: Create an environment

Open **Environments → Add environment**.

- Name: `Testing`
- Slug: `testing`
- Environment URL: `https://testing.example.com`

The URL is a launch link for employees. Use an HTTP or HTTPS URL you control. The `example.com` address above is illustrative and is not a real app. TeamSphere does not create accounts or enforce permissions inside the external site.

### Step 3: Create a project and map the environment

Open **Projects → Add project**.

- Project name: `QuickResume Web`
- Project key: `QRWEB`
- Available environments: select `Testing`

A project can have multiple mapped environments. An employee can only request environments mapped to the project.

### Step 4: Create a separate employee account

Open **Employees → Add employee**.

- Name: `vipul yadav`
- Work email: use a unique email you control, for example `vipul@example.com`
- Initial password: at least 8 characters; share it securely
- Designation: `Software Engineer`
- Department: `Engineering`
- Role: `Developer`

New employee accounts default to **Viewer** if no other role is selected. Use the least access needed. Account creation does not send an invitation email.

### Step 5: Request project environment access

Sign out and sign in as the employee. Use the workspace slug `quickresume` if prompted. Open **Request access**:

1. Select `QuickResume Web · QRWEB`.
2. Select the mapped environment `Testing`.
3. Explain the task, for example: “Need Testing access to reproduce issue QR-42 before the release.”
4. Submit the request.

Selecting multiple environments creates a separate approval request for each one. The request stays pending until a Super Admin decides it.

### Step 6: Review the request as Super Admin

Sign in as the Super Admin and open **Approvals**. Review the employee, project, environment, and justification, then approve or reject the request. The employee receives an in-app notification. After approval, the employee can see the approved environment under **My environments** and use its configured URL.

### Other role workflows

- **HR Admin:** Open **Project requests**, select an active employee and a project they are not already assigned to, check the employee’s current projects, and explain the business reason. Example: “Jamie will implement the account recovery flow.” A Super Admin decides the request.
- **Manager:** In **Employees**, find an inactive employee and choose the reactivation request action. Example reason: “Jamie is returning to the release team on Monday.” A Super Admin decides the request.
- **Super Admin:** An employee deactivation disables sign-in, revokes active sessions, records the change, and notifies HR Admins and Managers. A Super Admin can reactivate an employee directly or decide a Manager’s request.

## Docker Compose option

Docker Compose runs PostgreSQL, applies migrations, builds the app, and serves it at [http://localhost:4000](http://localhost:4000). Install and start Docker Desktop first, then from PowerShell:

```powershell
Copy-Item .env.example .env
docker compose up --build -d
docker compose logs -f app
```

The browser opens the same first-workspace setup described above. Stop the stack with:

```powershell
docker compose down
```

Add `-v` only if you intentionally want to delete the local PostgreSQL data volume and everything stored in it.

## Troubleshooting

### `P1001: Can't reach database server`

PostgreSQL is stopped, or the host/port in `DATABASE_URL` is incorrect. Start PostgreSQL and confirm that `localhost:5432` is reachable. In PowerShell, check the configured PostgreSQL service in Services or test the port with:

```powershell
Test-NetConnection localhost -Port 5432
```

### `P1000: Authentication failed`

The username or password in `DATABASE_URL` does not match the database. Check the role/password in PostgreSQL and make sure the connection URI uses the correct username. For Supabase Session Pooler, copy the full URI from Supabase and replace only its password placeholder.

### `P3014: could not create the shadow database`

This usually occurs with `npm.cmd run db:migrate`, because Prisma’s development migration command creates a temporary shadow database. For first-time setup, run `npm.cmd run db:deploy`. If you need `db:migrate`, connect with a development database role that is allowed to create databases.

### PowerShell says `npm.ps1 cannot be loaded`

Use `npm.cmd` instead of `npm`, as shown in the commands above. This avoids changing the machine’s PowerShell execution policy.

### The page is blank or the API is unavailable

Keep both the API and Vite terminals open. The API should listen on port `4000`, and Vite on `5173`. Visit [http://localhost:4000/api/health](http://localhost:4000/api/health); a healthy API responds with a small JSON status message. Check the terminal output for the first error.

### A page or action is missing

The current role may not have permission for that action, or an employee may not yet be assigned to the project. Check **Settings** for the signed-in role and ask the workspace Super Admin to review the role or assignment.

## Deployment

The live portfolio demo is [teamsphere-enterprise.onrender.com](https://teamsphere-enterprise.onrender.com). It is deployed using a Render Blueprint and Supabase PostgreSQL. The checked-in [`render.yaml`](render.yaml) configures the Render service. The deployment uses a Supabase **Session Pooler** URI for `DATABASE_URL`; Render generates `JWT_SECRET`. The production start command applies committed Prisma migrations and then starts Express. Render checks `/api/health`.

The deployed demo runs on free tiers and may take time to wake after inactivity. Free hosted services can have storage, backup, inactivity, and availability limits. Use fictional data in the public demo; do not store private employee records or production credentials there.

For a new deployment, create a Supabase project, copy its Session Pooler URI, then create a Render Blueprint from this repository’s `main` branch and supply that URI as `DATABASE_URL`. Keep database credentials and secrets in Render environment variables, never in source files. Review the hosting provider’s current free-tier limits before relying on the demo.

## How it is built

```mermaid
flowchart LR
  Browser[React + TypeScript] -->|same-origin /api| Express[Express API]
  Express --> Auth[Session, role, permission checks]
  Auth --> Prisma[Prisma Client]
  Prisma --> DB[(PostgreSQL)]
  Express -->|Production static files| Browser
```

| Area           | Technology                                                |
| -------------- | --------------------------------------------------------- |
| Web client     | React 19, TypeScript, Vite, TanStack Query                |
| API            | Node.js 22, Express, TypeScript, Zod                      |
| Data           | PostgreSQL 16+, Prisma ORM, checked-in migrations         |
| Access control | Database-backed roles/permissions plus project membership |
| Hosting        | Render web service and Supabase PostgreSQL                |

The API validates inputs, loads current grants, derives workspace scope from the authenticated session, and checks protected actions. Prisma transactions keep related approval and employee-state changes together. Environment cards launch configured URLs; access is not provisioned inside those external systems.

## Useful commands

Run these from the project root. In PowerShell, prefix npm commands with `npm.cmd`.

| Command                    | What it does                                                                     |
| -------------------------- | -------------------------------------------------------------------------------- |
| `npm.cmd run dev`          | Starts the Vite web client on port 5173.                                         |
| `npm.cmd run server`       | Starts the API on port 4000 and loads `.env`.                                    |
| `npm.cmd run db:generate`  | Generates Prisma Client from the schema.                                         |
| `npm.cmd run db:deploy`    | Applies committed migrations to `DATABASE_URL`.                                  |
| `npm.cmd run db:migrate`   | Creates/applies a development migration; may require shadow database privileges. |
| `npm.cmd run db:status`    | Shows migration status for the configured database.                              |
| `npm.cmd run db:seed`      | Adds the optional Acme demo fixture. Use only with a disposable local database.  |
| `npm.cmd run lint`         | Runs ESLint.                                                                     |
| `npm.cmd run format:check` | Checks formatting with Prettier.                                                 |
| `npm.cmd run typecheck`    | Type-checks client and server.                                                   |
| `npm.cmd run build`        | Type-checks and builds the client and production server.                         |
| `npm.cmd test`             | Runs the unit test suite.                                                        |

## Project layout

```text
src/
  api/                  Browser API client
  components/common/    Shared UI, permissions, search, dialogs
  features/             Auth, dashboard, employees, requests, roles, support
  hooks/                Shared React hooks
  theme/                Global theme tokens and styles
  styles/               Layout, feature, and authentication styles
server/
  app.ts                Express routes and API behavior
  index.ts              Server startup and shutdown
prisma/
  schema.prisma         Relational data model
  migrations/           Versioned database migrations
  seed.ts               Optional Acme demo fixture
render.yaml             Render Blueprint
Dockerfile              Multi-stage production container
docker-compose.yml      Local PostgreSQL + app stack
```

## Current limits

TeamSphere is a portfolio project and free-tier demo. It does not currently include password recovery, email invitations, MFA, refresh-token rotation, external identity-provider provisioning, or an uptime guarantee. The browser stores its bearer token in localStorage, and login throttling is process-local. Use fictional data and treat the hosted app as a demonstration, not a system for confidential workforce information.

For questions that are not covered by the in-app **Help & support** page, contact [vipul1378.vy@gmail.com](mailto:vipul1378.vy@gmail.com).
