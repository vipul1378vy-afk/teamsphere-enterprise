import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BriefcaseBusiness, Copy, KeyRound, Search, ShieldCheck } from 'lucide-react';
import { apiClient } from '../../api/client';

type Environment = { id: string; name: string; slug: string; url: string | null };
type Membership = {
  project: { id: string; name: string; key: string; environments: { environment: Environment }[] };
};
type Dashboard = { memberships: Membership[] };
type Envelope<T> = { data: T };

export function MyEnvironmentsPage({
  onRequest,
  notify,
}: {
  onRequest: () => void;
  notify: (message: string) => void;
}) {
  const [search, setSearch] = useState('');
  const dashboard = useQuery({
    queryKey: ['my-dashboard'],
    queryFn: () => apiClient.get<Envelope<Dashboard>>('/my-dashboard'),
  });
  const environments = useMemo(() => {
    const all = (dashboard.data?.data.memberships ?? []).flatMap((membership) =>
      membership.project.environments.map((mapping) => ({
        environment: mapping.environment,
        project: membership.project,
      })),
    );
    const query = search.trim().toLowerCase();
    return all.filter(
      (item) =>
        !query ||
        `${item.environment.name} ${item.environment.slug} ${item.project.name} ${item.project.key}`
          .toLowerCase()
          .includes(query),
    );
  }, [dashboard.data, search]);
  if (dashboard.isLoading)
    return <div className="panel feature-loading">Loading your environments…</div>;
  if (dashboard.error)
    return (
      <div className="panel feature-error">
        {dashboard.error instanceof Error
          ? dashboard.error.message
          : 'Could not load your environments'}
      </div>
    );
  const total = (dashboard.data?.data.memberships ?? []).reduce(
    (count, membership) => count + membership.project.environments.length,
    0,
  );
  return (
    <div className="feature-page">
      <div className="feature-title">
        <div>
          <h2>My environments</h2>
          <p>Environments available through your approved project access.</p>
        </div>
      </div>
      {total ? (
        <>
          <div className="environment-summary">
            <KeyRound size={16} />
            <span>
              {total} project environment access{total === 1 ? '' : 'es'} approved for you
            </span>
          </div>
          <label className="table-search environment-search">
            <Search size={15} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Filter by environment or project"
            />
          </label>
          {environments.length ? (
            <div className="my-environment-grid">
              {environments.map(({ environment, project }) => (
                <article
                  className="panel my-environment-card"
                  key={`${project.id}:${environment.id}`}
                >
                  <div className="my-environment-icon">
                    <BriefcaseBusiness size={19} />
                  </div>
                  <div className="my-environment-heading">
                    <h3>{environment.name}</h3>
                    <span className="status active">
                      <i />
                      Approved
                    </span>
                  </div>
                  <p className="environment-slug">{environment.slug}</p>
                  <div className="my-environment-meta">
                    <span>Project</span>
                    <b>
                      {project.name} · {project.key}
                    </b>
                  </div>
                  <div className="my-environment-meta">
                    <span>Access</span>
                    <b>
                      <ShieldCheck size={14} />
                      Approved
                    </b>
                  </div>
                  {environment.url ? (
                    <a
                      className="button primary open-environment"
                      href={environment.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open environment
                    </a>
                  ) : (
                    <span className="environment-unconfigured">
                      URL not configured. Ask your workspace admin.
                    </span>
                  )}
                  <button
                    className="button secondary copy-environment"
                    onClick={() =>
                      void navigator.clipboard
                        .writeText(environment.slug)
                        .then(() => notify('Environment slug copied'))
                        .catch(() => notify('Could not copy environment slug'))
                    }
                  >
                    <Copy size={14} />
                    Copy environment slug
                  </button>
                </article>
              ))}
            </div>
          ) : (
            <div className="panel feature-empty">
              <b>No environments match your filter</b>
              <span>Try another environment or project name.</span>
            </div>
          )}
        </>
      ) : (
        <div className="panel feature-empty my-environment-empty">
          <KeyRound size={23} />
          <b>No approved environments yet</b>
          <span>Request access to a project environment. It will appear here after approval.</span>
          <button className="button primary" onClick={onRequest}>
            Request environment access
          </button>
        </div>
      )}
    </div>
  );
}
