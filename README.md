# TeamSphere

**TeamSphere is a full-stack workforce and project access management platform.** It gives an organization one place to manage employees and their roles, track project membership, request controlled access, and let Super Admins review sensitive changes.

The application starts with an empty workspace. The first user creates the organization and becomes its Super Admin; sample records are never inserted during normal setup.

## What it does

- Creates a workspace and first administrator from an empty PostgreSQL database.
- Manages employees, departments, teams, projects, environments, and custom role permissions.
- Scopes project visibility to organization membership and project assignment.
- Lets employees request project environment access and routes decisions to Super Admins.
- Lets Managers request reactivation for an inactive employee.
- Lets HR Admins request that an employee be assigned to a project.
- Records request decisions and employee lifecycle changes, and sends in-app notifications with useful context.
- Provides live workspace totals, search, pagination, CSV export, responsive layouts, and a persisted dark theme.

## Technology

| Area           | Stack                                                                             |
| -------------- | --------------------------------------------------------------------------------- |
| Web client     | React 19, TypeScript, Vite, TanStack Query                                        |
| API            | Node.js 22, Express, TypeScript, Zod                                              |
| Data           | PostgreSQL 16, Prisma ORM and checked-in migrations                               |
| Access control | Database-backed roles and permissions enforced by the API                         |
| Delivery       | Multi-stage Docker image; Express serves the built client and API from one origin |

## Architecture

```mermaid
flowchart LR
  Browser[React and TypeScript client] -->|/api requests| API[Express API]
  API --> Auth[Session and permission checks]
  Auth --> Prisma[Prisma Client]
  Prisma --> DB[(PostgreSQL)]
  API -->|Production static files| Browser
```

The client’s permission guards control which controls are shown. The API is the security boundary: it validates input, loads current database grants, derives the organization from the authenticated session, and checks permission and role rules for protected actions.

## Run locally

### Requirements

- Node.js 22 or newer
- npm
- PostgreSQL 16 or newer

### Configure the database

In PowerShell, from the project directory:

```powershell
Copy-Item .env.example .env
```

Edit `DATABASE_URL` in `.env` to match your PostgreSQL database. The example expects a local database called `teamsphere` and a database role named `teamsphere` with password `teamsphere_local_dev_only`. If needed, create them from pgAdmin or a PostgreSQL administrator account:

```sql
CREATE ROLE teamsphere WITH LOGIN PASSWORD 'teamsphere_local_dev_only';
CREATE DATABASE teamsphere OWNER teamsphere;
```

Change `JWT_SECRET` in `.env` to a private random value of at least 32 characters. Never commit `.env`.

### Install, migrate, and start

```powershell
npm install
npm run db:generate
npm run db:deploy
npm run server
```

Keep the API terminal open. In a second PowerShell terminal, start the client:

```powershell
npm run dev
```

Open <http://localhost:5173>. Create your organization, workspace slug, account name, work email, and password. This first account receives the Super Admin role. Add your actual project information through the UI; no demo login or sample organization is required.

## Run with Docker Compose

Docker Compose starts PostgreSQL, applies migrations, builds the production client and API, and serves TeamSphere on one local port.

```powershell
Copy-Item .env.example .env
docker compose up --build -d
docker compose logs -f app
```

Open <http://localhost:4000> and create the first workspace. The Compose configuration binds the database and app ports to localhost for development. The values in `.env.example` are local development values; replace them before using any hosted environment.

Stop the stack with `docker compose down`. Add `-v` only when you intentionally want to remove the local PostgreSQL data volume.

## Deploy a free portfolio demo

The repository includes a Render Blueprint for the app and uses Supabase for persistent PostgreSQL. This is suitable for a low-traffic resume demo, with free-tier sleep and inactivity limits.

1. Create a free Supabase project. In **Connect**, copy the **Session pooler** connection string (port `5432`, IPv4). Add `sslmode=require` if the URL does not already include it. Keep the database password private.
2. In Render, create a new **Blueprint** and connect `vipul1378vy-afk/teamsphere-enterprise` on the `main` branch. Render reads [`render.yaml`](render.yaml) and asks for `DATABASE_URL`; paste the Supabase connection string into that field. The Blueprint generates `JWT_SECRET` for you.
3. Wait for the service health check and deploy to succeed. Render provides an `onrender.com` URL.
4. Open the URL and create the first workspace and Super Admin. The database migrations run automatically on service startup. Create separate employee accounts for friends; share only the accounts and roles you intend them to use.

Free tiers have limits: [Render sleeps free web services after 15 minutes without traffic](https://render.com/docs/free), so the next visit can take about a minute to wake the app. [Supabase can pause a free project after a week of low activity](https://supabase.com/docs/guides/platform/free-project-pausing); resume it from the Supabase dashboard. Its free database includes 500 MB and no automatic backups, so use fictional demo data rather than private employee information.

## Role workflows

| Role        | Typical actions                                                                                                     |
| ----------- | ------------------------------------------------------------------------------------------------------------------- |
| Super Admin | Manages roles and people, reactivates accounts, and approves access, reactivation, and project assignment requests. |
| HR Admin    | Creates employee accounts and requests project assignments for active employees.                                    |
| Manager     | Reviews organization information and requests reactivation for inactive employees.                                  |
| Developer   | Views assigned projects and submits project environment access requests.                                            |
| Viewer      | Has read access to the organization information allowed by the role.                                                |

Approval decisions are restricted to Super Admin in both the UI and API. HR Admin and Manager request actions are scoped to the employee directory and their dedicated request workflows. The Workspace Administrator account and the signed-in requester cannot be selected as request targets.

## Project structure

```text
src/
  api/                 API client and request helpers
  components/common/   Shared permission, search, and confirmation UI
  features/            Authentication, employees, requests, dashboard, roles
  hooks/               Shared React hooks
  theme/               Shared light/dark tokens and global styles
  styles/              Layout, authentication, and feature stylesheets
  styles.css           Stylesheet entry point that composes the style modules
server/
  app.ts               Express configuration and API routes
  index.ts             Environment checks and HTTP process lifecycle
render.yaml            Free Render web service blueprint
prisma/
  schema.prisma        Relational data model
  migrations/          Versioned PostgreSQL migrations
  seed.ts              Explicit optional demo fixture; never run automatically
e2e/                   Browser-level scenarios
```

## Useful commands

| Command                    | Purpose                                                                 |
| -------------------------- | ----------------------------------------------------------------------- |
| `npm run dev`              | Start the Vite development client on port 5173.                         |
| `npm run server`           | Start the API on port 4000 using `.env`.                                |
| `npm run format`           | Format source, docs, and configuration with Prettier.                   |
| `npm run format:check`     | Check formatting without changing files.                                |
| `npm run lint`             | Run ESLint across application and server code.                          |
| `npm run lint:fix`         | Automatically apply safe ESLint fixes.                                  |
| `npm run typecheck`        | Type-check the client and server.                                       |
| `npm run build`            | Type-check and build the client and production server.                  |
| `npm run start`            | Start the compiled production server.                                   |
| `npm run start:production` | Apply database migrations, then start the production server.            |
| `npm run db:generate`      | Generate Prisma Client from the schema.                                 |
| `npm run db:deploy`        | Apply checked-in migrations to the configured database.                 |
| `npm run db:status`        | Show migration status.                                                  |
| `npm test`                 | Run the unit test suite.                                                |
| `npm run test:e2e`         | Run the Playwright sign-in scenario against a dedicated test workspace. |

The browser scenario uses an existing account and does not create demo accounts. In PowerShell, configure `E2E_EMAIL`, `E2E_PASSWORD`, and optionally `E2E_WORKSPACE_SLUG` for a dedicated test database before running it. Keep these values out of source control and never use production credentials for browser testing.

## Current scope and deployment status

This repository is prepared for local use and containerized deployment, but it is **not currently deployed**. Email delivery, password recovery, MFA, refresh-token rotation, and distributed login throttling are not implemented. Before public deployment, use managed PostgreSQL, configure HTTPS and private secrets, set up backups and monitoring, and review the application's security limitations.
