import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as useAuthModule from '@/context/auth/useAuth';
import { ThemeContext } from '@/context/theme/ThemeContext';

import { UnauthorizedPage } from './index';

import type { AuthUser } from '@/context/auth/types';

vi.mock('@/context/auth/useAuth', () => ({ useAuth: vi.fn() }));

const mockUseAuth = useAuthModule.useAuth as ReturnType<typeof vi.fn>;
const signOut = vi.fn();

const signedInAs = (user: Partial<AuthUser> | null) =>
  mockUseAuth.mockReturnValue({ user: user && { privileges: [], ...user }, isAuthenticated: true, signOut });

describe('UnauthorizedPage', () => {
  beforeEach(() => {
    signOut.mockResolvedValue(undefined);
    document.title = '';
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('names the signed-in IDIR account and sends it to the application administrator', () => {
    signedInAs({ idirUsername: 'jsample', identityProvider: 'idir' });
    const { container } = render(<UnauthorizedPage />);

    expect(screen.getByRole('heading', { name: 'Access not granted' })).toBeInTheDocument();
    expect(
      screen.getByText(
        'You’re signed in as IDIR\\JSAMPLE, but your account is not authorized to use CSP. Contact your application administrator.',
      ),
    ).toBeVisible();
    expect(screen.getAllByRole('img')).toHaveLength(1);
    expect(screen.getByAltText('Government of British Columbia')).toBeInTheDocument();
    expect(container.querySelector('.welcome-page__photo img')).toHaveAttribute('alt', '');
  });

  it('names a Business BCeID account the way CSP audits it', () => {
    signedInAs({ idirUsername: 'PExample', identityProvider: 'bceidbusiness' });
    render(<UnauthorizedPage />);

    expect(screen.getByText(/^You’re signed in as BCEID\\PEXAMPLE,/)).toBeVisible();
  });

  it('still explains the screen when the token carries no username', () => {
    signedInAs({ identityProvider: 'idir' });
    render(<UnauthorizedPage />);

    expect(
      screen.getByText(
        'Your account is signed in, but it is not authorized to use CSP. Contact your application administrator.',
      ),
    ).toBeVisible();
  });

  it.each([undefined, 'github'])('does not name an account from identity provider %s', (identityProvider) => {
    signedInAs({ idirUsername: 'jsample', identityProvider });
    render(<UnauthorizedPage />);

    expect(screen.getByText(/^Your account is signed in, but it is not authorized to use CSP\./)).toBeVisible();
    expect(screen.queryByText(/JSAMPLE/)).not.toBeInTheDocument();
  });

  it('names the browser tab after the heading and restores the previous name on leave', () => {
    document.title = 'Invoice search';
    signedInAs({ idirUsername: 'jsample', identityProvider: 'idir' });
    const { unmount } = render(<UnauthorizedPage />);

    expect(document.title).toBe('Access not granted');

    unmount();

    expect(document.title).toBe('Invoice search');
  });

  it('logs out', async () => {
    signedInAs({ idirUsername: 'jsample', identityProvider: 'idir' });
    render(<UnauthorizedPage />);

    await userEvent.click(screen.getByRole('button', { name: 'Log out' }));

    expect(signOut).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith();
  });

  it('shows the reverse logo in the dark theme', () => {
    signedInAs({ idirUsername: 'jsample', identityProvider: 'idir' });
    render(
      <ThemeContext.Provider value={{ theme: 'g100', toggleTheme: vi.fn() }}>
        <UnauthorizedPage />
      </ThemeContext.Provider>,
    );

    expect(screen.getByAltText('Government of British Columbia').getAttribute('src')).toContain('bc-gov-logo-rev');
  });
});
