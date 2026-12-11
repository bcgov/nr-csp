import { act, fireEvent, render, screen } from '@testing-library/react';
import { ErrorResponse } from 'oidc-client-ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { env } from '@/env';
import * as useIdleTimeoutModule from '@/hooks/useIdleTimeout';
import { getOidcUser, hasSignOutStarted } from '@/service/oidc-service';

import { IdleTimeoutWatcher, SESSION_WARNING_MS } from './IdleTimeoutWatcher';
import { emitSessionExpired } from './sessionExpiredSignal';
import * as useAuthModule from './useAuth';

import type * as OidcService from '@/service/oidc-service';

vi.mock('./useAuth', () => ({
  useAuth: vi.fn(),
}));

vi.mock('@/hooks/useIdleTimeout', () => ({
  useIdleTimeout: vi.fn(),
}));

vi.mock('@/env', () => ({
  env: { mockUser: false, idleTimeoutMs: 30 * 60_000 },
}));

vi.mock('@/service/oidc-service', async (importOriginal) => ({
  getOidcUser: vi.fn(),
  hasSignOutStarted: vi.fn(() => false),
  isSessionEnded: (await importOriginal<typeof OidcService>()).isSessionEnded,
}));

vi.mock('./sessionExpiredSignal', () => ({
  emitSessionExpired: vi.fn(),
}));

const mockUseAuth = useAuthModule.useAuth as ReturnType<typeof vi.fn>;
const mockUseIdleTimeout = useIdleTimeoutModule.useIdleTimeout as ReturnType<typeof vi.fn>;
const mockGetOidcUser = vi.mocked(getOidcUser);
const mockEmitSessionExpired = vi.mocked(emitSessionExpired);
const mockHasSignOutStarted = vi.mocked(hasSignOutStarted);
const continueSession = vi.fn();

const idleState = (warningExpiresAt: number | null = null) => ({ warningExpiresAt, continueSession });

const renderWithWarning = (signOut = vi.fn()) => {
  mockUseAuth.mockReturnValue({ isAuthenticated: true, signOut });
  mockUseIdleTimeout.mockReturnValue(idleState(Date.now() + SESSION_WARNING_MS));
  render(<IdleTimeoutWatcher />);
  return { signOut };
};

describe('IdleTimeoutWatcher', () => {
  beforeEach(() => {
    mockUseIdleTimeout.mockReturnValue(idleState());
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('enables idle tracking when authenticated', () => {
    const signOut = vi.fn();
    mockUseAuth.mockReturnValue({ isAuthenticated: true, signOut });

    render(<IdleTimeoutWatcher />);

    expect(mockUseIdleTimeout).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: true, timeoutMs: env.idleTimeoutMs, warningMs: SESSION_WARNING_MS }),
    );
  });

  it('signs out as a timeout, so the welcome screen explains why', () => {
    const signOut = vi.fn();
    mockUseAuth.mockReturnValue({ isAuthenticated: true, signOut });

    render(<IdleTimeoutWatcher />);

    const { onTimeout } = mockUseIdleTimeout.mock.calls[0][0];
    onTimeout();

    expect(signOut).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith('timeout');
  });

  it('disables idle tracking when not authenticated', () => {
    mockUseAuth.mockReturnValue({ isAuthenticated: false, signOut: vi.fn() });

    render(<IdleTimeoutWatcher />);

    expect(mockUseIdleTimeout).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }));
  });

  it('disables idle tracking in mock-user dev mode even when authenticated', () => {
    mockUseAuth.mockReturnValue({ isAuthenticated: true, signOut: vi.fn() });
    (env as { mockUser: boolean }).mockUser = true;

    render(<IdleTimeoutWatcher />);

    expect(mockUseIdleTimeout).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }));

    (env as { mockUser: boolean }).mockUser = false;
  });

  it('renders nothing until the warning opens', () => {
    mockUseAuth.mockReturnValue({ isAuthenticated: true, signOut: vi.fn() });

    const { container } = render(<IdleTimeoutWatcher />);

    expect(container).toBeEmptyDOMElement();
  });

  it('renews the access token on user activity', () => {
    mockUseAuth.mockReturnValue({ isAuthenticated: true, signOut: vi.fn() });
    mockGetOidcUser.mockResolvedValue(null);

    render(<IdleTimeoutWatcher />);

    const { onActivity } = mockUseIdleTimeout.mock.calls[0][0];
    onActivity();

    expect(mockGetOidcUser).toHaveBeenCalledTimes(1);
    expect(mockGetOidcUser).toHaveBeenCalledWith();
  });

  it('reports an ended session when activity renewal is rejected by SSO', async () => {
    mockUseAuth.mockReturnValue({ isAuthenticated: true, signOut: vi.fn() });
    mockGetOidcUser.mockRejectedValue(new ErrorResponse({ error: 'invalid_grant' }));

    render(<IdleTimeoutWatcher />);

    const { onActivity } = mockUseIdleTimeout.mock.calls[0][0];
    onActivity();

    await vi.waitFor(() => expect(mockEmitSessionExpired).toHaveBeenCalledTimes(1));
  });

  it('keeps the session when activity renewal fails temporarily', async () => {
    mockUseAuth.mockReturnValue({ isAuthenticated: true, signOut: vi.fn() });
    const failure = new TypeError('Failed to fetch');
    mockGetOidcUser.mockRejectedValue(failure);

    render(<IdleTimeoutWatcher />);

    const { onActivity } = mockUseIdleTimeout.mock.calls[0][0];
    onActivity();
    await expect(mockGetOidcUser.mock.results[0].value).rejects.toBe(failure);
    await Promise.resolve();

    expect(mockEmitSessionExpired).not.toHaveBeenCalled();
  });

  it('opens the warning while the hook reports one', () => {
    renderWithWarning();

    expect(screen.getByRole('alertdialog', { name: 'You’re about to be logged out' })).toBeInTheDocument();
  });

  it('renews the token, continues the session and confirms it when the user stays logged in', async () => {
    mockGetOidcUser.mockResolvedValue({ access_token: 'renewed' } as never);
    renderWithWarning();

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Stay logged in' })));

    expect(mockGetOidcUser).toHaveBeenCalledWith({ forceRefresh: true });
    expect(continueSession).toHaveBeenCalledTimes(1);
    expect(screen.getByText('You’re still logged in')).toBeInTheDocument();
    expect(screen.getByText('Your session has been extended.')).toBeInTheDocument();
    expect(mockEmitSessionExpired).not.toHaveBeenCalled();
  });

  it('continues the session before the renewal answers, so the countdown cannot end first', async () => {
    let finishRenewal: (value: never) => void = () => {};
    mockGetOidcUser.mockReturnValue(new Promise((resolve) => (finishRenewal = resolve)));
    renderWithWarning();

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Stay logged in' })));
    expect(continueSession).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('You’re still logged in')).not.toBeInTheDocument();

    await act(async () => finishRenewal({ access_token: 'renewed' } as never));
    expect(screen.getByText('You’re still logged in')).toBeInTheDocument();
  });

  it('ignores the renewal result once sign-out has started', async () => {
    mockGetOidcUser.mockResolvedValue(null);
    mockHasSignOutStarted.mockReturnValueOnce(true);
    renderWithWarning();

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Stay logged in' })));

    expect(mockEmitSessionExpired).not.toHaveBeenCalled();
    expect(screen.queryByText('You’re still logged in')).not.toBeInTheDocument();
  });

  it('ends the session when staying logged in finds it has ended', async () => {
    mockGetOidcUser.mockRejectedValue(new ErrorResponse({ error: 'invalid_grant' }));
    renderWithWarning();

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Stay logged in' })));

    expect(mockEmitSessionExpired).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('You’re still logged in')).not.toBeInTheDocument();
  });

  it('ends the session when staying logged in finds no stored session', async () => {
    mockGetOidcUser.mockResolvedValue(null);
    renderWithWarning();

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Stay logged in' })));

    expect(mockEmitSessionExpired).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('You’re still logged in')).not.toBeInTheDocument();
  });

  it('keeps the session when staying logged in fails temporarily', async () => {
    mockGetOidcUser.mockRejectedValue(new TypeError('Failed to fetch'));
    renderWithWarning();

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Stay logged in' })));

    expect(mockEmitSessionExpired).not.toHaveBeenCalled();
    expect(continueSession).toHaveBeenCalledTimes(1);
  });

  it('logs out as a deliberate sign-out from the warning', () => {
    const { signOut } = renderWithWarning();

    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));

    expect(signOut).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith();
  });
});
