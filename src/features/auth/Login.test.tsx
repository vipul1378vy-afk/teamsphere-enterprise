import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Login } from './Login';

describe('Login', () => {
  it('signs in through the API and stores the returned session', async () => {
    localStorage.clear();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { configured: true } }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { token: 'session-token', user: { id: 'user-1' } } }), {
          status: 200,
        }),
      );
    vi.stubGlobal('fetch', fetchMock);
    const onLogin = vi.fn();
    render(<Login onLogin={onLogin} />);

    fireEvent.change(await screen.findByLabelText('Work email'), {
      target: { value: 'person@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(onLogin).toHaveBeenCalledOnce());
    expect(localStorage.getItem('teamsphere.token')).toBe('session-token');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
