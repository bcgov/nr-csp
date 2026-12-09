import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setSignOutReason } from '@/context/auth/signOutReason';
import * as useAuthModule from '@/context/auth/useAuth';

import { WelcomePage } from './index';

vi.mock('@/context/auth/useAuth', () => ({ useAuth: vi.fn() }));
vi.mock('@/components/core/LoadingScreen', () => ({
  LoadingScreen: () => <div>Loading</div>,
}));

const mockUseAuth = useAuthModule.useAuth as ReturnType<typeof vi.fn>;
const signIn = vi.fn();

/** Renders at '/' with stand-ins for the app's authenticated home pages. */
const tree = (returnTo?: string) => (
  <MemoryRouter initialEntries={[returnTo ? { pathname: '/', state: { returnTo } } : '/']}>
    <Routes>
      <Route path="/" element={<WelcomePage />} />
      <Route path="/search" element={<div>Search page</div>} />
      <Route path="/upload-submission" element={<div>Upload page</div>} />
    </Routes>
  </MemoryRouter>
);

const arrange = () => render(tree());

describe('WelcomePage', () => {
  beforeEach(() => {
    vi.stubGlobal('location', { search: '' });
    // signIn returns a promise, which the page chains .catch() onto.
    signIn.mockResolvedValue(undefined);
    mockUseAuth.mockReturnValue({ isAuthenticated: false, isLoading: false, signIn });
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    sessionStorage.clear();
  });

  it('offers both sign-in options to an anonymous visitor', () => {
    arrange();

    expect(screen.getByRole('heading', { level: 1, name: 'CSP' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Coast Selling Price System' })).toBeInTheDocument();
    expect(screen.getByText('Submit and review coastal log sale invoices.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /log in with idir/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /log in with business bceid/i })).toBeInTheDocument();
  });

  it('explains how to request access in a passive dialog', async () => {
    const user = userEvent.setup();
    arrange();

    const requestAccess = screen.getByRole('button', { name: 'Request access to CSP' });
    expect(requestAccess).toHaveClass('cds--link');
    expect(requestAccess).toHaveAttribute('aria-haspopup', 'dialog');
    expect(screen.getByText('An active Business BCeID account is required.')).toBeInTheDocument();
    const dialog = screen.getByRole('dialog', { name: 'Request access to CSP' });
    const modal = dialog.closest('.cds--modal');
    expect(modal).not.toHaveClass('is-visible');

    await user.click(requestAccess);

    expect(modal).toHaveClass('is-visible');
    expect(within(dialog).queryByRole('button', { name: /submit|ok|cancel/i })).toBeNull();
    expect(
      within(dialog)
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual(['Where to send your request', 'What to include']);
    const email = within(dialog).getByRole('link', { name: 'Heartwood@gov.bc.ca' });
    expect(email).toHaveAttribute('href', 'mailto:Heartwood@gov.bc.ca');
    expect(
      within(within(dialog).getByRole('list'))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Name',
      'Email address',
      'Phone number',
      'Business BCeID username',
      'Company you represent as an employee or agent (include authorization)',
      'Ministry of Forests client number',
    ]);
    await waitFor(() => expect(email).toHaveFocus());

    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(modal).not.toHaveClass('is-visible');
    await waitFor(() => expect(requestAccess).toHaveFocus());
  });

  it('exposes the BC Gov logo but keeps the photo out of the accessibility tree', () => {
    const { container } = arrange();

    expect(screen.getAllByRole('img')).toHaveLength(1);
    expect(screen.getByAltText('Government of British Columbia')).toBeInTheDocument();
    expect(container.querySelector('.welcome-page__photo img')).toHaveAttribute('alt', '');
  });

  it.each([
    ['Log in with IDIR', 'idir'],
    ['Log in with Business BCeID', 'business-bceid'],
  ])('starts the selected provider when clicking "%s"', async (buttonName, provider) => {
    const user = userEvent.setup();
    const returnTo = '/submission-history/9001?tab=invoices#details';
    render(tree(returnTo));

    await user.click(screen.getByRole('button', { name: buttonName }));

    expect(signIn).toHaveBeenCalledExactlyOnceWith(provider, returnTo);
  });

  it('starts sign-in with no destination on a direct visit', async () => {
    const user = userEvent.setup();
    arrange();

    await user.click(screen.getByRole('button', { name: 'Log in with IDIR' }));

    expect(signIn).toHaveBeenCalledExactlyOnceWith('idir', undefined);
  });

  it('reports a sign-in that fails before it leaves the page', async () => {
    const user = userEvent.setup();
    signIn.mockRejectedValueOnce(new Error('UserAlreadyAuthenticatedException'));
    arrange();

    await user.click(screen.getByRole('button', { name: /log in with idir/i }));

    expect(await screen.findByText(/could not start sign-in/i)).toBeInTheDocument();
  });

  it('shows a sign-in that failed on the way back', () => {
    mockUseAuth.mockReturnValue({
      isAuthenticated: false,
      isLoading: false,
      signIn,
      loginError: 'Sign-in could not be completed. Please try again.',
    });
    arrange();

    expect(screen.getByRole('alert')).toHaveTextContent('Session error');
    expect(screen.getByRole('alert')).toHaveTextContent('Sign-in could not be completed. Please try again.');
  });

  it('sends an already-authenticated visitor into the app', () => {
    mockUseAuth.mockReturnValue({ isAuthenticated: true, isLoading: false, signIn });

    arrange();

    expect(screen.getByText('Search page')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'CSP' })).not.toBeInTheDocument();
  });

  it('sends an authenticated Business BCeID submitter to Upload Submission', () => {
    mockUseAuth.mockReturnValue({
      isAuthenticated: true,
      isLoading: false,
      signIn,
      user: { username: 'u', email: '', roles: [], privileges: ['SUBMITTER'], forestClientNumbers: ['00000001'] },
    });

    arrange();

    expect(screen.getByText('Upload page')).toBeInTheDocument();
  });

  it('waits rather than showing the sign-in choice while the session is still loading', () => {
    mockUseAuth.mockReturnValue({ isAuthenticated: false, isLoading: true, signIn });

    arrange();

    expect(screen.getByText('Loading')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'CSP' })).not.toBeInTheDocument();
  });

  // Authorization params on the URL may still be exchanged — without the guard
  // the welcome screen would flash at someone who is mid-way through signing in.
  it('does not flash the sign-in choice mid-OAuth-callback', () => {
    vi.stubGlobal('location', { search: '?code=abc&state=xyz' });

    arrange();

    expect(screen.getByText('Loading')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /log in with idir/i })).not.toBeInTheDocument();
  });

  // Stale params outlive the exchange that produced them — a reload, a back
  // button, a second tab — and re-exchanging a consumed code fails, so nothing
  // clears them. Waiting on that would stall someone who is already signed in.
  it('sends an authenticated visitor on without waiting out stale callback params', () => {
    vi.stubGlobal('location', { search: '?code=abc&state=xyz', pathname: '/' });
    mockUseAuth.mockReturnValue({ isAuthenticated: true, isLoading: false, signIn });

    arrange();

    expect(screen.getByText('Search page')).toBeInTheDocument();
    expect(screen.queryByText('Loading')).not.toBeInTheDocument();
  });

  // Params that are never exchanged are never cleared, so without a bounded wait
  // the loading screen would stay up for good — and still be up after a reload.
  it('falls back to the sign-in choice when the callback never completes', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('location', { search: '?code=abc&state=xyz', pathname: '/' });
    const replaceState = vi.fn();
    vi.stubGlobal('history', { replaceState });

    try {
      arrange();
      expect(screen.getByText('Loading')).toBeInTheDocument();

      await act(async () => {
        vi.advanceTimersByTime(15_000);
      });

      expect(screen.getByRole('button', { name: /log in with idir/i })).toBeInTheDocument();
      expect(replaceState).toHaveBeenCalledWith(null, '', '/');
    } finally {
      vi.useRealTimers();
    }
  });

  // A timed-out session and a deliberate sign-out land here identically — the
  // logout chain's return URL is fixed — so the reason stashed before the chain
  // ran is the only thing that can explain why the user is back on the welcome
  // screen instead of the page they were working on.
  describe('an expired session', () => {
    it('says the session expired when the sign-out was a timeout', async () => {
      setSignOutReason('timeout');

      arrange();

      expect(await screen.findByText(/you've been logged out/i)).toBeInTheDocument();
      expect(screen.getByText(/any unsaved changes were lost\. log in again to continue\./i)).toBeInTheDocument();
    });

    it('says nothing after a deliberate sign-out', async () => {
      arrange();

      await screen.findByRole('heading', { name: 'CSP' });
      expect(screen.queryByText(/you've been logged out/i)).not.toBeInTheDocument();
    });

    // takeSignOutReason() clears the flag on read, so a reload or a second
    // visit must not repeat a stale expiry notice.
    it('does not repeat the notice on a later visit', async () => {
      setSignOutReason('timeout');

      const first = arrange();
      expect(await screen.findByText(/you've been logged out/i)).toBeInTheDocument();
      first.unmount();

      arrange();

      await screen.findByRole('heading', { name: 'CSP' });
      expect(screen.queryByText(/you've been logged out/i)).not.toBeInTheDocument();
    });

    // The reason is consumed on mount, before the session check has settled, so
    // the notice has to survive the loading screen rather than be lost behind it.
    it('still shows the notice when the session check is slower than the mount', async () => {
      setSignOutReason('timeout');
      mockUseAuth.mockReturnValue({ isAuthenticated: false, isLoading: true, signIn });

      const { rerender } = arrange();
      expect(screen.getByText('Loading')).toBeInTheDocument();

      mockUseAuth.mockReturnValue({ isAuthenticated: false, isLoading: false, signIn });
      rerender(tree());

      expect(await screen.findByText(/you've been logged out/i)).toBeInTheDocument();
    });

    // Reachable when a sign-out redirect is abandoned before CSS ends its
    // session: a later sign-in can return with the flag still set.
    it('shows nothing to a visitor who turns out to be signed in', () => {
      setSignOutReason('timeout');
      mockUseAuth.mockReturnValue({ isAuthenticated: true, isLoading: false, signIn });

      arrange();

      expect(screen.getByText('Search page')).toBeInTheDocument();
      expect(screen.queryByText(/you've been logged out/i)).not.toBeInTheDocument();
    });

    // isAuthenticated is still false while the session check is in flight, so
    // reading the reason before it settles would queue the notice anyway and
    // only then discover the live session.
    it('waits for the session check before reading the reason', async () => {
      setSignOutReason('timeout');
      mockUseAuth.mockReturnValue({ isAuthenticated: false, isLoading: true, signIn });

      const { rerender } = arrange();
      expect(screen.getByText('Loading')).toBeInTheDocument();

      // Settles as signed in, so the notice never shows.
      mockUseAuth.mockReturnValue({ isAuthenticated: true, isLoading: false, signIn });
      rerender(tree());

      expect(await screen.findByText('Search page')).toBeInTheDocument();
      expect(screen.queryByText(/you've been logged out/i)).not.toBeInTheDocument();
    });

    // The sign-out fired because the user was idle, so the page loads while
    // they are away. The notice stays until they close it, as in LEXIS.
    it('keeps the notice up until it is closed', async () => {
      vi.useFakeTimers();
      setSignOutReason('timeout');

      try {
        arrange();
        await vi.waitFor(() => expect(screen.getByText(/you've been logged out/i)).toBeInTheDocument());

        await act(async () => {
          vi.advanceTimersByTime(60_000);
        });
        expect(screen.getByText(/you've been logged out/i)).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }

      await userEvent.click(screen.getByRole('button', { name: /close notification/i }));
      expect(screen.queryByText(/you've been logged out/i)).not.toBeInTheDocument();
    });
  });
});
