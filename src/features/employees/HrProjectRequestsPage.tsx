import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardList, Clock3, Send, ShieldCheck } from 'lucide-react';
import { apiClient } from '../../api/client';
import { useSession } from '../../hooks/useSession';

type Envelope<T> = { data: T; meta?: { total: number } };
type Employee = {
  id: string;
  designation: string;
  status: string;
  user: { id: string; name: string; email: string; userRoles?: { role: { name: string } }[] };
  projects?: { project: { id: string; name: string } }[];
};
type Project = { id: string; name: string; key: string };
type Request = {
  id: string;
  type: string;
  status: string;
  justification: string;
  createdAt: string;
  employee: { user: { name: string; email: string } };
  project?: Project | null;
  decisionComment?: string | null;
};

export function HrProjectRequestsPage({ notify }: { notify: (message: string) => void }) {
  const qc = useQueryClient();
  const session = useSession();
  const [employeeId, setEmployeeId] = useState(''),
    [projectId, setProjectId] = useState(''),
    [justification, setJustification] = useState('');
  const employees = useQuery({
    queryKey: ['hr-project-request-employees'],
    queryFn: () => apiClient.get<Envelope<Employee[]>>('/employees?limit=100&status=ACTIVE'),
  });
  const projects = useQuery({
    queryKey: ['hr-project-request-projects'],
    queryFn: () => apiClient.get<Envelope<Project[]>>('/projects?limit=100'),
  });
  const requests = useQuery({
    queryKey: ['employee-workflow-requests', 'mine'],
    queryFn: () => apiClient.get<Envelope<Request[]>>('/employee-workflow-requests?status=ALL'),
  });
  const requestableEmployees = (employees.data?.data ?? []).filter(
    (item) =>
      item.user.id !== session.data?.data.id &&
      item.designation.trim().toLowerCase() !== 'workspace administrator' &&
      !item.user.userRoles?.some((role) => role.role.name === 'Super Admin'),
  );
  const employee = requestableEmployees.find((item) => item.id === employeeId);
  const eligibleProjects = (projects.data?.data ?? []).filter(
    (project) => !employee?.projects?.some((item) => item.project.id === project.id),
  );
  const create = useMutation({
    mutationFn: () =>
      apiClient.post('/employee-workflow-requests/project-assignment', {
        employeeId,
        projectId,
        justification,
      }),
    onSuccess: () => {
      notify('Project assignment request sent to Super Admin');
      setEmployeeId('');
      setProjectId('');
      setJustification('');
      void qc.invalidateQueries({ queryKey: ['employee-workflow-requests', 'mine'] });
      void qc.invalidateQueries({ queryKey: ['resource', 'Notifications'] });
    },
    onError: (error) =>
      notify(error instanceof Error ? error.message : 'Could not submit project request'),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate();
  };
  return (
    <div className="feature-page">
      <div className="feature-title">
        <div>
          <h2>Request project assignment</h2>
          <p>Ask a Super Admin to add an active employee to a project.</p>
        </div>
      </div>
      <form className="panel request-form" onSubmit={submit}>
        <h3>
          <ClipboardList size={17} /> New project assignment request
        </h3>
        <p>
          Choose any active employee and a project they are not already assigned to. A Super Admin
          must approve the request.
        </p>
        <div className="form-grid">
          <label>
            Employee
            <select
              required
              value={employeeId}
              onChange={(event) => {
                setEmployeeId(event.target.value);
                setProjectId('');
              }}
            >
              <option value="">Select an active employee</option>
              {requestableEmployees.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.user.name} · {item.designation}
                </option>
              ))}
            </select>
            {!employees.isLoading && requestableEmployees.length === 0 && (
              <small>
                No eligible employees. You cannot request for yourself, a Workspace Administrator,
                or a Super Admin.
              </small>
            )}
          </label>
          <label>
            Project
            <select
              required
              value={projectId}
              onChange={(event) => setProjectId(event.target.value)}
              disabled={!employeeId}
            >
              <option value="">
                {!employeeId ? 'Select an employee first' : 'Select a project'}
              </option>
              {eligibleProjects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name} · {project.key}
                </option>
              ))}
            </select>
          </label>
          <div className="wide request-context">
            <b>Current projects</b>
            <span>
              {!employee
                ? 'Select an employee to view current assignments.'
                : employee.projects?.length
                  ? employee.projects.map((item) => item.project.name).join(', ')
                  : 'Not in any project'}
            </span>
            {employee && eligibleProjects.length === 0 && (
              <small>This employee is already assigned to every available project.</small>
            )}
          </div>
          <label className="wide">
            Business justification
            <textarea
              required
              minLength={10}
              maxLength={1000}
              value={justification}
              onChange={(event) => setJustification(event.target.value)}
              placeholder="Explain why this employee needs to join the selected project."
            />
          </label>
        </div>
        <div className="form-actions">
          <button
            className="button primary"
            disabled={
              create.isPending ||
              employees.isLoading ||
              projects.isLoading ||
              !employeeId ||
              !projectId ||
              justification.trim().length < 10
            }
          >
            <Send size={14} />
            {create.isPending ? 'Sending request…' : 'Send to Super Admin'}
          </button>
        </div>
      </form>
      <section className="panel request-history">
        <div className="panel-head">
          <div>
            <h3>Your project assignment requests</h3>
            <p>Track decisions from Super Admin.</p>
          </div>
          <span className="select-button">
            <Clock3 size={14} />
            {requests.data?.data.length ?? 0} total
          </span>
        </div>
        {requests.isLoading ? (
          <div className="feature-loading">Loading your requests…</div>
        ) : requests.error ? (
          <div className="feature-error">
            {requests.error instanceof Error
              ? requests.error.message
              : 'Could not load your requests'}
          </div>
        ) : requests.data?.data.length ? (
          <div className="history-list">
            {requests.data.data.map((request) => (
              <article className="history-item" key={request.id}>
                <div className="history-main">
                  <div className="history-id">
                    <ShieldCheck size={16} />
                  </div>
                  <div>
                    <b>
                      {request.employee.user.name} ·{' '}
                      {request.project?.name ?? 'Project unavailable'}
                    </b>
                    <p>{request.justification}</p>
                    <small>{new Date(request.createdAt).toLocaleString()}</small>
                    {request.decisionComment && (
                      <small>Decision note: {request.decisionComment}</small>
                    )}
                  </div>
                </div>
                <span className={`status ${request.status.toLowerCase()}`}>
                  <i />
                  {request.status}
                </span>
              </article>
            ))}
          </div>
        ) : (
          <div className="feature-empty">
            <ClipboardList size={23} />
            <b>No project requests yet</b>
            <span>Requests you send to Super Admin will appear here.</span>
          </div>
        )}
      </section>
    </div>
  );
}
