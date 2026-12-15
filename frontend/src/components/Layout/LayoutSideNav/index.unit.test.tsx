import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useAuth } from '@/context/auth/useAuth';
import { LayoutProvider } from '@/context/layout/LayoutProvider';
import { useLayout } from '@/context/layout/useLayout';
import { ROUTES } from '@/routes/routePaths';
import { REPORT_ISSUE_HREF } from '@/utils/support';

import { LayoutSideNav } from './index';

import type { Role } from '@/context/auth/permissions';

vi.mock('@/context/auth/useAuth', () => ({ useAuth: vi.fn() }));

// Stands in for the header's menu button.
function MenuButton() {
  const { isSideNavExpanded, toggleSideNav } = useLayout();
  return (
    <button id="navigation-toggle" onClick={toggleSideNav}>
      {isSideNavExpanded ? 'Close menu' : 'Open menu'}
    </button>
  );
}

function CurrentPath() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="current-path">{pathname}</output>
      <button onClick={() => navigate(`${ROUTES.SUBMISSION_HISTORY}/123`)}>Open a submission</button>
    </>
  );
}

describe('LayoutSideNav', () => {
  const arrange = (initialPath = '/', privileges: Role[] = ['ADMIN']) => {
    vi.mocked(useAuth).mockReturnValue({
      user: { username: 'u', email: '', roles: [], privileges, forestClientNumbers: [] },
    } as unknown as ReturnType<typeof useAuth>);
    return render(
      <MemoryRouter initialEntries={[initialPath]}>
        <LayoutProvider>
          <MenuButton />
          <LayoutSideNav />
          <CurrentPath />
        </LayoutProvider>
      </MemoryRouter>,
    );
  };
  const group = (name: string) => screen.getByRole('button', { name });
  const menuOf = (toggle: HTMLElement) => document.getElementById(toggle.getAttribute('aria-controls') ?? '');

  beforeEach(() => {
    window.localStorage.clear();
  });
  afterEach(() => vi.restoreAllMocks());

  it('renders the top-level navigation links with their routes', () => {
    arrange();

    // Exact names: report links like "Invoice Print Out" also contain these words.
    expect(screen.getByRole('link', { name: 'Search' })).toHaveAttribute('href', ROUTES.SEARCH);
    expect(screen.getByRole('link', { name: 'Inbox' })).toHaveAttribute('href', ROUTES.INBOX);
    expect(screen.getByRole('link', { name: 'Invoice' })).toHaveAttribute('href', ROUTES.INVOICE);
  });

  it('renders grouped links under their group title', () => {
    arrange();

    const submissions = screen.getByRole('button', { name: 'Submissions', expanded: false });
    fireEvent.click(submissions);
    expect(submissions).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: /submission history/i })).toHaveAttribute(
      'href',
      ROUTES.SUBMISSION_HISTORY,
    );
  });

  it('marks the link matching the current location as the current page', () => {
    arrange(ROUTES.SEARCH);

    expect(screen.getByRole('link', { name: 'Search' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Inbox' })).not.toHaveAttribute('aria-current', 'page');
  });

  it('opens the Submissions group for a submission detail deep link', () => {
    arrange(`${ROUTES.SUBMISSION_HISTORY}/123`);
    expect(screen.getByRole('button', { name: 'Submissions', expanded: true })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Submission History' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Reports', expanded: false })).toBeInTheDocument();
  });

  it('opens the group of a page reached from another page, keeping groups the user opened', () => {
    arrange(ROUTES.SEARCH);
    fireEvent.click(group('Reports'));

    fireEvent.click(screen.getByRole('button', { name: 'Open a submission' }));

    expect(group('Submissions')).toHaveAttribute('aria-expanded', 'true');
    expect(group('Reports')).toHaveAttribute('aria-expanded', 'true');
  });

  it('marks a closed group, not its hidden link, as holding the current page; Escape closes an open group', () => {
    arrange(ROUTES.SUBMISSION_HISTORY);
    const submissions = group('Submissions');
    const submissionHistory = screen.getByRole('link', { name: 'Submission History' });
    expect(submissions).not.toHaveAttribute('aria-current');

    fireEvent.click(submissions);

    expect(submissions).toHaveAttribute('aria-current', 'true');
    expect(submissions).toHaveAttribute('aria-description', 'Contains current page: Submission History');
    expect(menuOf(submissions)).toHaveAttribute('hidden');
    expect(submissionHistory).not.toHaveAttribute('aria-current');

    fireEvent.click(submissions);
    submissionHistory.focus();
    fireEvent.keyDown(submissionHistory, { key: 'Escape' });

    expect(submissions).toHaveFocus();
    expect(submissions).toHaveAttribute('aria-expanded', 'false');
  });

  it.each(['ADMIN', 'APPROVE', 'VIEW'] as Role[])('shows %s every page, as before', (role) => {
    arrange('/', [role]);

    for (const name of ['Table maintenance', 'Submissions']) {
      fireEvent.click(group(name));
    }
    for (const name of ['Search', 'Inbox', 'Invoice', 'Flat price conversion', 'Sort code', 'Submission History']) {
      expect(screen.getByRole('link', { name })).toBeInTheDocument();
    }
    expect(group('Reports')).toBeInTheDocument();
  });

  it.each([
    ['ADMIN', true],
    ['APPROVE', true],
    ['VIEW', false],
  ] as [Role, boolean][])('shows %s Upload Submission: %s', (role, shown) => {
    arrange('/', [role]);
    fireEvent.click(group('Submissions'));
    expect(!!screen.queryByRole('link', { name: 'Upload Submission' })).toBe(shown);
  });

  it('shows a Business BCeID submitter only Upload Submission and Submission History', () => {
    arrange(ROUTES.UPLOAD_SUBMISSION, ['SUBMITTER']);
    expect(screen.getByRole('button', { name: 'Submissions', expanded: true })).toBeInTheDocument();

    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Upload Submission',
      'Submission History',
      'User manual',
      'Report an issue',
    ]);
    // Groups left with nothing the user may open are dropped.
    const menu = within(screen.getByRole('navigation', { name: 'Side navigation' }));
    expect(menu.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(['Submissions']);
  });

  // The downloads a click on the link starts in code, beyond the link's own.
  const downloadsStartedBy = (link: HTMLElement) => {
    const started: (string | null)[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      if (this.hasAttribute('download')) started.push(this.getAttribute('href'));
    });
    // jsdom cannot follow the link itself.
    link.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(link);
    return started;
  };

  it('offers one User manual link under Support, outside the navigation, as a download', () => {
    arrange(ROUTES.SEARCH, ['APPROVE']);
    const support = screen.getByRole('group', { name: 'Support' });
    expect(screen.getByRole('navigation', { name: 'Side navigation' })).not.toContainElement(support);

    const manual = within(support).getByRole('link', { name: 'User manual' });
    expect(manual).toHaveAttribute('href', '/manuals/CSP-Approver-User-Manual.pdf');
    expect(manual).toHaveAttribute('download');
    expect(downloadsStartedBy(manual)).toEqual([]);
  });

  it('downloads the manual for every role from the one link when a user has several', () => {
    arrange(ROUTES.SEARCH, ['VIEW', 'ENTRY', 'APPROVE', 'ADMIN']);

    const manuals = within(screen.getByRole('group', { name: 'Support' })).getAllByRole('link', { name: /manual/i });
    expect(manuals).toHaveLength(1);
    expect(manuals[0]).toHaveTextContent(/^User manual$/);
    expect(manuals[0]).toHaveAttribute('href', '/manuals/CSP-Admin-User-Manual.pdf');
    expect(downloadsStartedBy(manuals[0])).toEqual([
      '/manuals/CSP-Approver-User-Manual.pdf',
      '/manuals/CSP-Data-Entry-User-Manual.pdf',
      '/manuals/CSP-Viewer-User-Manual.pdf',
    ]);
    // The temporary links are gone again.
    expect(document.querySelectorAll('a[download]')).toHaveLength(1);
  });

  it('ends Support with Report an issue, an email to the support team', () => {
    arrange(ROUTES.SEARCH, ['APPROVE']);
    const links = within(screen.getByRole('group', { name: 'Support' })).getAllByRole('link');

    const reportIssue = links.at(-1);
    expect(reportIssue).toHaveTextContent('Report an issue');
    expect(reportIssue).toHaveAttribute('href', REPORT_ISSUE_HREF);
    expect(reportIssue).not.toHaveAttribute('download');
  });

  it('collapses to an icon rail that still names every link, and remembers it', () => {
    arrange(ROUTES.SEARCH, ['VIEW', 'APPROVE']);
    const sideNav = document.getElementById('side-navigation');

    fireEvent.click(screen.getByRole('button', { name: 'Close menu' }));

    expect(sideNav).toHaveClass('is-collapsed');
    expect(screen.getByRole('link', { name: 'Inbox' })).toHaveAttribute('aria-label', 'Inbox');
    expect(screen.getByRole('link', { name: 'User manual' })).toHaveAttribute('aria-label', 'User manual');
    expect(screen.getByRole('link', { name: 'Report an issue' })).toHaveAttribute('aria-label', 'Report an issue');
    expect(window.localStorage.getItem('csp.sideNavCollapsed')).toBe('true');
  });

  it('names Report an issue in a tooltip on the rail', () => {
    arrange(ROUTES.SEARCH);
    fireEvent.click(screen.getByRole('button', { name: 'Close menu' }));
    const reportIssue = screen.getByRole('link', { name: 'Report an issue' });

    act(() => reportIssue.focus());

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('Report an issue');
    expect(reportIssue).toHaveAttribute('aria-describedby', tooltip.id);
  });

  it('opens only the selected group with the menu from the rail, but every open group from the menu button', () => {
    arrange(ROUTES.SEARCH);
    fireEvent.click(group('Reports'));
    fireEvent.click(group('Submissions'));

    fireEvent.click(screen.getByRole('button', { name: 'Close menu' }));
    expect(menuOf(group('Reports'))).toHaveAttribute('hidden');
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    expect(group('Reports')).toHaveAttribute('aria-expanded', 'true');
    expect(group('Submissions')).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Close menu' }));
    fireEvent.click(group('Table maintenance'));

    expect(screen.getByRole('button', { name: 'Close menu' })).toBeInTheDocument();
    expect(group('Table maintenance')).toHaveAttribute('aria-expanded', 'true');
    expect(group('Reports')).toHaveAttribute('aria-expanded', 'false');
    expect(group('Submissions')).toHaveAttribute('aria-expanded', 'false');
  });

  it('names a rail item and the current page of a rail group in a tooltip on focus, only while collapsed', () => {
    arrange(ROUTES.SUBMISSION_HISTORY);
    const submissions = group('Submissions');
    act(() => submissions.focus());
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    act(() => submissions.blur());

    fireEvent.click(screen.getByRole('button', { name: 'Close menu' }));
    act(() => submissions.focus());

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('Submissions: Submission History');
    expect(submissions).toHaveAttribute('aria-describedby', tooltip.id);

    fireEvent.keyDown(submissions, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(submissions).not.toHaveAttribute('aria-describedby');
  });

  // A phone (under 576px) matches every narrow query; 576-671px matches only the 671px one.
  const arrangeNarrowScreen = ({ phone = true } = {}) =>
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) =>
        ({
          matches: phone || query.includes('671px'),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }) as unknown as MediaQueryList,
    );
  const overlay = () => document.querySelector('.csp-side-nav__overlay');

  it('closes the narrow-screen drawer on Escape, after an open group has closed', () => {
    arrangeNarrowScreen();
    arrange(ROUTES.SEARCH);
    const sideNav = document.getElementById('side-navigation');
    const toggle = screen.getByRole('button', { name: 'Open menu' });
    fireEvent.click(toggle);
    fireEvent.click(group('Reports'));

    const report = screen.getByRole('link', { name: 'R07 - Reconciliation' });
    fireEvent.keyDown(report, { key: 'Escape' });
    expect(group('Reports')).toHaveAttribute('aria-expanded', 'false');
    expect(sideNav).not.toHaveClass('is-collapsed');

    fireEvent.keyDown(screen.getByRole('link', { name: 'Inbox' }), { key: 'Escape' });
    expect(sideNav).toHaveClass('is-collapsed');
    expect(toggle).toHaveFocus();
  });

  it('keeps the menu open on Escape on a wide screen', () => {
    arrange(ROUTES.SEARCH);
    fireEvent.keyDown(screen.getByRole('link', { name: 'Inbox' }), { key: 'Escape' });
    expect(document.getElementById('side-navigation')).not.toHaveClass('is-collapsed');
  });

  it('closes the drawer covering a phone screen on a tap beside it, with focus back on the menu button', () => {
    arrangeNarrowScreen();
    arrange(ROUTES.SEARCH);
    const sideNav = document.getElementById('side-navigation');
    const toggle = screen.getByRole('button', { name: 'Open menu' });
    expect(overlay()).not.toBeInTheDocument();

    fireEvent.click(toggle);
    // The tap lands on this layer, which covers the page beside the drawer, not on the page itself.
    expect(overlay()).toBeInTheDocument();
    fireEvent.click(overlay()!);

    expect(sideNav).toHaveClass('is-collapsed');
    expect(toggle).toHaveFocus();
    expect(overlay()).not.toBeInTheDocument();
    expect(screen.getByTestId('current-path')).toHaveTextContent(ROUTES.SEARCH);
  });

  it('leaves the page usable beside the open drawer from 576px', () => {
    arrangeNarrowScreen({ phone: false });
    arrange(ROUTES.SEARCH);
    const sideNav = document.getElementById('side-navigation');
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    expect(sideNav).not.toHaveClass('is-collapsed');
    expect(overlay()).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Open a submission' }));

    expect(screen.getByTestId('current-path')).toHaveTextContent(`${ROUTES.SUBMISSION_HISTORY}/123`);
    expect(sideNav).not.toHaveClass('is-collapsed');
  });

  it('closes the expanded rail after a destination on a narrow screen', () => {
    arrangeNarrowScreen();
    arrange(ROUTES.SEARCH);
    const sideNav = document.getElementById('side-navigation');
    expect(sideNav).toHaveClass('is-collapsed');

    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    expect(sideNav).not.toHaveClass('is-collapsed');
    fireEvent.click(screen.getByRole('link', { name: 'Inbox' }));

    expect(screen.getByTestId('current-path')).toHaveTextContent(ROUTES.INBOX);
    expect(sideNav).toHaveClass('is-collapsed');
    expect(window.localStorage.getItem('csp.sideNavCollapsed')).toBeNull();
  });

  it('shows a user without a CSP role only Report an issue', () => {
    arrange('/', []);

    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['Report an issue']);
  });
});
