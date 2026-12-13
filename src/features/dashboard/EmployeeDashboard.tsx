import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Clock3, FolderKanban, KeyRound, XCircle } from 'lucide-react';
import { apiClient } from '../../api/client';

type Environment = { id: string; name: string; slug: string };
type Membership = {
  role: string;
  project: {
    id: string;
    name: string;
    key: string;
    environments: { environmentId: string; environment: Environment }[];
  };
};
type Request = {
  id: string;
  status: string;
  createdAt: string;
  project: { id: string; name: string; key: string };
  environment: { id: string; name: string; slug: string };
};
type Dashboard = {
  assignedProjects: number;
  availableEnvironments: number;
  pendingRequests: number;
  approvedRequests: number;
  rejectedRequests: number;
  memberships: Membership[];
  recentRequests: Request[];
};
type Envelope<T> = { data: T };

export function EmployeeDashboard({
  name,
  onRequest,
  onEnvironments,
}: {
  name: string;
  onRequest: () => void;
  onEnvironments: () => void;
}) {
  const dashboard = useQuery({
    queryKey: ['my-dashboard'],
    queryFn: () => apiClient.get<Envelope<Dashboard>>('/my-dashboard'),
  });
  if (dashboard.isLoading)
    return (
      <div className="panel" style={{ padding: 32 }}>
        Loading your workspace data…
      </div>
    );
  if (dashboard.error)
    return (
      <div className="panel" style={{ padding: 32 }}>
        <h3>Could not load your workspace data</h3>
        <p>
          {dashboard.error instanceof Error
            ? dashboard.error.message
            : 'Check that the API and database are running.'}
        </p>
        <button className="button primary" onClick={() => void dashboard.refetch()}>
          Retry
        </button>
      </div>
    );
  const data = dashboard.data?.data;
  return (
    <>
      <section className="metric-grid employee-metrics">
        <Metric
          title="Projects assigned"
          value={data?.assignedProjects ?? 0}
          icon={<FolderKanban size={18} />}
          tint="purple"
        />
        <article className="metric-card">
          <div className="metric-top">
            <div className="metric-icon blue">
              <KeyRound size={18} />
            </div>
          </div>
          <div className="metric-value">{data?.availableEnvironments ?? 0}</div>
          <div className="metric-title">Available environments</div>
          <button className="text-link environment-metric-link" onClick={onEnvironments}>
            Explore environments
          </button>
        </article>
        <Metric
          title="Requests pending"
          value={data?.pendingRequests ?? 0}
          icon={<Clock3 size={18} />}
          tint="orange"
        />
        <Metric
          title="Requests approved"
          value={data?.approvedRequests ?? 0}
          icon={<CheckCircle2 size={18} />}
          tint="green"
        />
      </section>
      <section className="analytics-grid">
        <article className="panel department-panel">
          <div className="panel-head">
            <div>
              <h3>Your project access</h3>
              <p>Projects and environments currently assigned to you</p>
            </div>
          </div>
          {data?.memberships.length ? (
            <div className="org-record-list">
              {data.memberships.map((item) => (
                <article className="org-record" key={item.project.id}>
                  <div className="org-record-icon">
                    <FolderKanban size={17} />
                  </div>
                  <div className="my-access-copy">
                    <b>{item.project.name}</b>
                    <small>
                      {item.project.key} · {item.role} access
                    </small>
                    <div className="my-access-environments">
                      <span>
                        {item.project.environments.length
                          ? item.project.environments.map((x) => x.environment.name).join(', ')
                          : 'No environments mapped'}
                      </span>
                    </div>
                  </div>
                  <span className="status active">
                    <i />
                    Granted
                  </span>
                </article>
              ))}
            </div>
          ) : (
            <div className="feature-empty">
              <FolderKanban size={22} />
              <b>No assigned projects yet</b>
              <span>Request access to a project to see it here after approval.</span>
              <button className="text-link" onClick={onRequest}>
                Request access
              </button>
            </div>
          )}
        </article>
        <article className="panel requests-panel">
          <div className="panel-head">
            <div>
              <h3>Your access requests</h3>
              <p>Recent decisions for your account</p>
            </div>
          </div>
          {data?.recentRequests.length ? (
            <div className="request-list">
              {data.recentRequests.map((request) => (
                <div className="request-item" key={request.id}>
                  <div className="request-copy">
                    <b>
                      {request.project.name} · {request.environment.name}
                    </b>
                    <p> · {new Date(request.createdAt).toLocaleDateString()}</p>
                  </div>
                  <span className={`status ${request.status.toLowerCase()}`}>
                    <i />
                    {request.status}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="feature-empty">
              <XCircle size={21} />
              <b>No requests yet</b>
              <span>Your requests and their decisions will appear here.</span>
            </div>
          )}
          <button className="text-link" onClick={onRequest}>
            Request more access
          </button>
        </article>
      </section>
      <p className="employee-dashboard-note">
        Welcome, {name}. These numbers and records are specific to your account.
      </p>
    </>
  );
}

function Metric({
  title,
  value,
  icon,
  tint,
}: {
  title: string;
  value: number;
  icon: React.ReactNode;
  tint: string;
}) {
  return (
    <article className="metric-card">
      <div className="metric-top">
        <div className={`metric-icon ${tint}`}>{icon}</div>
      </div>
      <div className="metric-value">{value}</div>
      <div className="metric-title">{title}</div>
    </article>
  );
}
