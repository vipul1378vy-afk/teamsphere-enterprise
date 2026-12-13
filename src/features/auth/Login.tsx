import { FormEvent, useEffect, useState } from 'react';
import { Command, Eye, EyeOff, LoaderCircle, LockKeyhole } from 'lucide-react';

type AuthResult = { data?: { token: string; user: unknown }; error?: { message?: string } };

async function readAuthResult(response: Response): Promise<AuthResult> {
  const body = await response.text();
  if (!body) return {};
  try {
    return JSON.parse(body) as AuthResult;
  } catch {
    throw new Error(`The server returned an invalid response (${response.status}).`);
  }
}

export function Login({ onLogin }: { onLogin: () => void }) {
  const [setup, setSetup] = useState<boolean | null>(null);
  const [organizationName, setOrganizationName] = useState('');
  const [organizationSlug, setOrganizationSlug] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [slug, setSlug] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/setup-status')
      .then(async (response) => {
        if (!response.ok) throw new Error('API unavailable');
        const payload = await response.json();
        if (active) setSetup(!payload.data.configured);
      })
      .catch(() => {
        if (active)
          setError(
            'Cannot reach TeamSphere API. Start PostgreSQL and the API server, then refresh this page.',
          );
      });
    return () => {
      active = false;
    };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const endpoint = setup ? '/api/auth/bootstrap' : '/api/auth/login';
      const body = setup
        ? { organizationName, organizationSlug, name, email, password }
        : { email, password, organizationSlug: slug || undefined };
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = await readAuthResult(response);
      if (!response.ok || !result.data?.token) {
        throw new Error(result.error?.message ?? `Sign in failed (${response.status}).`);
      }
      localStorage.setItem('teamsphere.token', result.data.token);
      localStorage.setItem('teamsphere.user', JSON.stringify(result.data.user));
      onLogin();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not connect to TeamSphere.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-screen">
      <div className="login-art">
        <div className="login-brand">
          <div className="brand-mark">
            <Command size={19} />
          </div>
          <span>teamsphere</span>
        </div>
        <div className="login-message">
          <span>PEOPLE, PROJECTS &amp; ACCESS</span>
          <h1>
            Great teams
            <br />
            work better <em>together.</em>
          </h1>
          <p>One workspace to manage your people, projects, and access.</p>
        </div>
        <div className="login-bottom">
          Your organization workspace <span>SECURE SIGN IN</span>
        </div>
      </div>
      <div className="login-side">
        <form className="login-form" onSubmit={submit}>
          <div className="login-lock">
            <LockKeyhole size={19} />
          </div>
          <h2>{setup ? 'Create your workspace' : 'Welcome back'}</h2>
          <p>
            {setup
              ? 'Set up your organization and owner account.'
              : 'Sign in to your organization workspace.'}
          </p>
          {setup && (
            <>
              <label>
                Organization name
                <input
                  value={organizationName}
                  onChange={(event) => {
                    const value = event.target.value;
                    setOrganizationName(value);
                    setOrganizationSlug(
                      value
                        .toLowerCase()
                        .trim()
                        .replace(/[^a-z0-9]+/g, '-')
                        .replace(/^-|-$/g, ''),
                    );
                  }}
                  required
                  minLength={2}
                />
              </label>
              <label>
                Workspace URL slug
                <input
                  value={organizationSlug}
                  onChange={(event) => setOrganizationSlug(event.target.value.toLowerCase())}
                  required
                  pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                />
              </label>
              <label>
                Your name
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  required
                  minLength={2}
                  autoComplete="name"
                />
              </label>
            </>
          )}
          {!setup && (
            <label>
              Workspace slug
              <input
                value={slug}
                onChange={(event) => setSlug(event.target.value)}
                placeholder="your-company"
                autoComplete="organization"
              />
            </label>
          )}
          <label>
            Work email
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              autoComplete={setup ? 'email' : 'username'}
            />
          </label>
          <label>
            Password
            <div className="password-field">
              <input
                type={show ? 'text' : 'password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                minLength={setup ? 10 : 8}
                autoComplete={setup ? 'new-password' : 'current-password'}
              />
              <button
                type="button"
                onClick={() => setShow(!show)}
                aria-label={show ? 'Hide password' : 'Show password'}
              >
                {show ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            {setup && (
              <small>
                Use at least 10 characters. Save it securely; password recovery is not implemented
                yet.
              </small>
            )}
          </label>
          {error && (
            <div className="login-error" role="alert">
              {error}
            </div>
          )}
          <button className="button primary login-submit" disabled={busy || setup === null}>
            {busy ? <LoaderCircle className="spin" size={16} /> : null}
            {busy
              ? setup
                ? 'Creating workspace...'
                : 'Signing in...'
              : setup
                ? 'Create workspace'
                : 'Sign in'}
          </button>
          {setup && (
            <small>
              The first account becomes the workspace Super Admin. No sample data will be added.
            </small>
          )}
        </form>
        <div className="login-footer">TeamSphere · Organization access</div>
      </div>
    </div>
  );
}
