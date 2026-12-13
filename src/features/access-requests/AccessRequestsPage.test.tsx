import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccessRequestsPage } from './AccessRequestsPage';

const mockFetch = vi.fn();
function mount(notify = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AccessRequestsPage notify={notify} />
    </QueryClientProvider>,
  );
  return notify;
}
beforeEach(() => {
  localStorage.setItem('teamsphere.token', 'test-token');
  mockFetch.mockReset();
  global.fetch = mockFetch;
});

describe('AccessRequestsPage', () => {
  it('submits a project and environment access request with justification', async () => {
    mockFetch.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      let data: unknown = {};
      if (url.includes('/auth/me'))
        data = {
          data: {
            id: 'u-dev',
            name: 'Developer',
            email: 'dev@acme.io',
            organizationId: 'org',
            roles: ['Developer'],
            permissions: ['accessRequests.submit', 'accessRequests.view'],
          },
        };
      else if (url.includes('/projects'))
        data = { data: [{ id: 'p1', name: 'Mobile App', key: 'MOB' }], meta: { total: 1 } };
      else if (url.includes('/environments'))
        data = { data: [{ id: 'e1', name: 'Development' }], meta: { total: 1 } };
      else if (url.includes('/access-requests') && init?.method === 'POST')
        data = { data: { id: 'req-1', ...body } };
      else if (url.includes('/access-requests')) data = { data: [], meta: { total: 0 } };
      return new Response(JSON.stringify(data), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    const notify = mount();
    await screen.findByText('No requests yet');
    fireEvent.click(screen.getByRole('button', { name: 'Request access' }));
    fireEvent.change(screen.getByLabelText('Project'), { target: { value: 'p1' } });
    fireEvent.change(screen.getByLabelText('Environment'), { target: { value: 'e1' } });
    fireEvent.change(screen.getByLabelText('Business justification'), {
      target: { value: 'Need access to test the next release.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit request' }));
    await waitFor(() =>
      expect(mockFetch).toHaveBeenCalledWith(
        '/api/access-requests',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
    expect(notify).toHaveBeenCalledWith('Access request submitted');
  });
  it('lets an authorized approver decide a pending request', async () => {
    mockFetch.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      let data: unknown = {};
      if (url.includes('/auth/me'))
        data = {
          data: {
            id: 'manager',
            name: 'Sam Manager',
            email: 'sam@acme.io',
            organizationId: 'org',
            roles: ['Manager'],
            permissions: ['accessRequests.approve', 'accessRequests.view'],
          },
        };
      else if (url.includes('/projects')) data = { data: [], meta: { total: 0 } };
      else if (url.includes('/environments')) data = { data: [], meta: { total: 0 } };
      else if (url.includes('/approvals/req-1/decision')) data = { data: { status: 'APPROVED' } };
      else if (url.includes('/access-requests'))
        data = {
          data: [
            {
              id: 'req-1',
              status: 'PENDING',
              createdAt: new Date().toISOString(),
              requestedRole: 'Developer',
              justification: 'Need access for assigned work.',
              project: { name: 'API Platform' },
              requester: { name: 'Developer 01' },
            },
          ],
          meta: { total: 1 },
        };
      return new Response(JSON.stringify(data), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    const notify = mount();
    const approveButton = await screen.findByRole('button', { name: 'Approve' });
    fireEvent.click(approveButton);
    await waitFor(() =>
      expect(mockFetch).toHaveBeenCalledWith(
        '/api/approvals/req-1/decision',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
    expect(notify).toHaveBeenCalledWith('Decision recorded');
  });
});
