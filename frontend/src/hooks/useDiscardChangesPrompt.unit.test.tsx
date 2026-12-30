import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { lazy, Suspense, useState } from 'react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { isSafeToReload } from '@/config/releaseUpdate';
import { hasSignOutStarted } from '@/service/oidc-service';

import { useDiscardChangesPrompt } from './useDiscardChangesPrompt';

vi.mock('@/service/oidc-service', () => ({
  AUTH_CALLBACK_PATH: '/authCallback',
  hasSignOutStarted: vi.fn(() => false),
  isRenewingToken: () => false,
}));

function Editor({
  discardKeepsChanges = false,
  newRecordNoun,
}: {
  discardKeepsChanges?: boolean;
  newRecordNoun?: string;
}) {
  const [hasChanges, setHasChanges] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const { discardPrompt, reloadDiscardingChanges } = useDiscardChangesPrompt({
    hasChanges,
    isSaving,
    saveFailed,
    // The Invoice page's discard is a no-op: leaving unmounts it.
    discard: discardKeepsChanges ? () => {} : () => setHasChanges(false),
    newRecordNoun,
  });
  return (
    <>
      <button type="button" onClick={() => setHasChanges(true)}>
        Change
      </button>
      {/* Puts the form back to its opening values. */}
      <button type="button" onClick={() => setHasChanges(false)}>
        Revert
      </button>
      <button
        type="button"
        onClick={() => {
          setSaving(true);
          setSaveFailed(false);
        }}
      >
        Save
      </button>
      {/* A successful save closes the editor, so nothing is left to lose. */}
      <button
        type="button"
        onClick={() => {
          setSaving(false);
          setHasChanges(false);
        }}
      >
        Save succeeds
      </button>
      <button
        type="button"
        onClick={() => {
          setSaving(false);
          setSaveFailed(true);
        }}
      >
        Save fails
      </button>
      <button type="button" onClick={reloadDiscardingChanges}>
        Refresh
      </button>
      {discardPrompt}
    </>
  );
}

const renderEditor = (newRecordNoun?: string) => {
  const router = createMemoryRouter(
    [
      { path: '/editor', element: <Editor newRecordNoun={newRecordNoun} /> },
      { path: '/inbox', element: <p>Inbox page</p> },
    ],
    { initialEntries: ['/editor'] },
  );
  render(<RouterProvider router={router} />);
  return router;
};

const blockerState = (router: ReturnType<typeof renderEditor>) => [...router.state.blockers.values()][0]?.state;

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

/** Whether the page asks the browser to confirm leaving. */
const asksBeforeUnload = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

describe('useDiscardChangesPrompt', () => {
  afterEach(() => {
    vi.mocked(hasSignOutStarted).mockReturnValue(false);
    vi.unstubAllGlobals();
  });

  it('holds a page change made during a save without asking, then goes once it saves', async () => {
    const router = renderEditor();
    click('Change');
    click('Save');

    act(() => void router.navigate('/inbox'));
    await waitFor(() => expect(blockerState(router)).toBe('blocked'));
    expect(screen.queryByRole('heading', { name: 'Discard changes?' })).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/editor');

    click('Save succeeds');
    expect(await screen.findByText('Inbox page')).toBeInTheDocument();
  });

  // The save decides, not the form: a failed save stays even when the form matches its opening values.
  it.each([
    ['a changed form', ['Change', 'Save']],
    ['an unchanged form', ['Save']],
    ['a form reverted during the save', ['Change', 'Save', 'Revert']],
  ])('stays on the page when a held save of %s fails, so its error is seen', async (_form, steps) => {
    const router = renderEditor();
    steps.forEach((name) => click(name));
    act(() => void router.navigate('/inbox'));
    await waitFor(() => expect(blockerState(router)).toBe('blocked'));

    click('Save fails');

    await waitFor(() => expect(blockerState(router)).toBe('unblocked'));
    expect(router.state.location.pathname).toBe('/editor');
    expect(screen.queryByRole('heading', { name: 'Discard changes?' })).not.toBeInTheDocument();
    expect(screen.queryByText('Inbox page')).not.toBeInTheDocument();
  });

  it('names a new record that would be lost', async () => {
    const router = renderEditor('invoice');
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    act(() => void router.navigate('/inbox'));
    expect(await screen.findByRole('heading', { name: 'Discard this invoice?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(await screen.findByText('Inbox page')).toBeInTheDocument();
  });

  it('asks the browser before unload only while there are changes or a save', () => {
    renderEditor();
    expect(asksBeforeUnload()).toBe(false);

    click('Change');
    expect(asksBeforeUnload()).toBe(true);

    click('Save');
    click('Save succeeds');
    expect(asksBeforeUnload()).toBe(false);

    click('Save');
    expect(asksBeforeUnload()).toBe(true);
  });

  it('holds a reload onto a new release while there are changes or a save, and lets it go once the editor closes', () => {
    renderEditor();
    expect(isSafeToReload('/editor')).toBe(true);

    click('Change');
    expect(isSafeToReload('/editor')).toBe(false);
    click('Revert');
    expect(isSafeToReload('/editor')).toBe(true);

    click('Save');
    expect(isSafeToReload('/editor')).toBe(false);

    cleanup();
    expect(isSafeToReload('/editor')).toBe(true);
  });

  it("reloads a record someone else changed without the browser asking about this user's changes", () => {
    const reload = vi.fn();
    renderEditor();
    click('Change');
    expect(asksBeforeUnload()).toBe(true);

    vi.stubGlobal('location', { reload });
    click('Refresh');

    expect(reload).toHaveBeenCalledOnce();
    expect(asksBeforeUnload()).toBe(false);
  });

  // If the next page's chunk is gone, the tab reloads (stale-chunk recovery) with this page still mounted.
  it("doesn't make the browser ask again about changes the user chose to leave", async () => {
    const NeverLoads = lazy(() => new Promise<never>(() => {}));
    const router = createMemoryRouter(
      [
        {
          element: (
            <Suspense fallback={<p>Loading</p>}>
              <Outlet />
            </Suspense>
          ),
          children: [
            { path: '/editor', element: <Editor discardKeepsChanges /> },
            { path: '/inbox', element: <NeverLoads /> },
          ],
        },
      ],
      { initialEntries: ['/editor'] },
    );
    render(<RouterProvider router={router} />);
    click('Change');

    act(() => void router.navigate('/inbox'));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard changes' }));

    // The next page is still loading, so this one and its changes are still on screen.
    await waitFor(() => expect(router.state.location.pathname).toBe('/inbox'));
    expect(screen.getByRole('button', { name: 'Change' })).toBeInTheDocument();
    expect(asksBeforeUnload()).toBe(false);
  });

  // The Invoice page serves /invoice and /invoice/:id, so React keeps it mounted from one invoice to the next.
  it('asks the browser again about new changes on the next invoice of a page that stays mounted', async () => {
    let mounts = 0;
    function InvoiceEditor() {
      useState(() => (mounts += 1));
      return <Editor discardKeepsChanges />;
    }
    const router = createMemoryRouter(
      [
        { path: '/invoice', element: <InvoiceEditor /> },
        { path: '/invoice/:id', element: <InvoiceEditor /> },
      ],
      { initialEntries: ['/invoice/5'] },
    );
    render(<RouterProvider router={router} />);
    click('Change');

    act(() => void router.navigate('/invoice'));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard changes' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/invoice'));

    expect(mounts).toBe(1);
    click('Change');
    expect(asksBeforeUnload()).toBe(true);
  });

  it('never holds a sign-out, which leaves with changes on screen', async () => {
    const router = renderEditor();
    click('Change');
    vi.mocked(hasSignOutStarted).mockReturnValue(true);

    expect(asksBeforeUnload()).toBe(false);
    act(() => void router.navigate('/inbox'));
    expect(await screen.findByText('Inbox page')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Discard changes?' })).not.toBeInTheDocument();
  });
});
