import { Modal } from '@carbon/react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import SearchableSelect from '@/components/Form/SearchableSelect';

import DetailSidePanel from './index';

// Ported from LEXIS's DetailSidePanel tests, with CSP's SearchableSelect as the menu field.

const escape = (element: Element) => fireEvent.keyDown(element, { key: 'Escape', code: 'Escape', keyCode: 27 });

const EditorPage = ({
  onClose,
  children,
  busy = false,
}: {
  onClose?: () => void;
  children?: ReactNode;
  busy?: boolean;
}) => {
  const launcherRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <div className="editor-page">
      <button ref={launcherRef} type="button" onClick={() => setOpen(true)}>
        Add sort code
      </button>
      <button type="button">Page action</button>
      <DetailSidePanel
        open={open}
        title="Add sort code"
        contentSelector=".editor-page"
        initialFocusSelector="#description"
        launcherRef={launcherRef}
        busy={busy}
        fallbackFocusSelector=".editor-page button"
        actions={[
          { label: 'Cancel', kind: 'tertiary', onClick: () => setOpen(false) },
          { label: 'Save sort code', kind: 'primary', onClick: () => undefined },
        ]}
        onClose={() => {
          onClose?.();
          setOpen(false);
        }}
      >
        <input id="description" aria-label="Description" />
        {children}
      </DetailSidePanel>
    </div>
  );
};

const maturity = (
  <SearchableSelect id="maturity" titleText="Maturity" items={['Old Growth', 'Second Growth']} onChange={vi.fn()} />
);

const mockScreenWidth = (wide: boolean) => {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) =>
      ({
        media: query,
        matches: wide && query === '(min-width: 1312px)',
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }) as MediaQueryList,
  );
};

const openPanel = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Add sort code' }));
  const panel = await screen.findByRole('complementary', { name: 'Add sort code' });
  await waitFor(() => expect(screen.getByLabelText('Description')).toHaveFocus());
  return panel;
};

describe('DetailSidePanel', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['beside the page', true],
    ['over part of the page', false],
  ])('opens %s with focus on its first field and no overlay', async (_layout, wide) => {
    mockScreenWidth(wide);
    const { container } = render(<EditorPage />);

    const panel = await openPanel();

    expect(container.querySelector('.c4p--side-panel__overlay')).toBeNull();
    expect(panel.classList.contains('detail-side-panel--over-page')).toBe(!wide);
  });

  it('closes on Escape or × and returns focus to the launcher', async () => {
    render(<EditorPage />);
    const launcher = screen.getByRole('button', { name: 'Add sort code' });

    await openPanel();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('complementary', { name: 'Add sort code' })).not.toBeInTheDocument();
    await waitFor(() => expect(launcher).toHaveFocus());

    await openPanel();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('complementary', { name: 'Add sort code' })).not.toBeInTheDocument();
    await waitFor(() => expect(launcher).toHaveFocus());
  });

  it('disables the × while saving and enables it again afterwards', async () => {
    const { rerender } = render(<EditorPage busy />);

    await openPanel();
    const close = screen.getByRole('button', { name: 'Close' });
    expect(close).toBeDisabled();

    rerender(<EditorPage busy={false} />);
    expect(close).toBeEnabled();
  });

  it('stays open on Escape while saving', async () => {
    const onClose = vi.fn();
    render(<EditorPage onClose={onClose} busy />);

    await openPanel();
    escape(screen.getByLabelText('Description'));

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('complementary', { name: 'Add sort code' })).toBeInTheDocument();
  });

  it('lets Escape close an open menu before it closes the panel', async () => {
    const onClose = vi.fn();
    render(<EditorPage onClose={onClose}>{maturity}</EditorPage>);
    await openPanel();
    const combobox = screen.getByRole('combobox', { name: 'Maturity' });

    await userEvent.click(combobox);
    expect(screen.getByRole('option', { name: 'Old Growth' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('option', { name: 'Old Growth' })).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('closes from a collapsed menu field, whose Escape Carbon stops from bubbling', async () => {
    const onClose = vi.fn();
    render(<EditorPage onClose={onClose}>{maturity}</EditorPage>);
    await openPanel();
    const combobox = screen.getByRole('combobox', { name: 'Maturity' });
    combobox.focus();
    expect(combobox).toHaveAttribute('aria-expanded', 'false');

    escape(combobox);

    expect(onClose).toHaveBeenCalledOnce();
  });

  it('leaves Escape to a dialog above the panel', async () => {
    const onClose = vi.fn();
    const onDialogClose = vi.fn();
    render(
      <EditorPage onClose={onClose}>
        <Modal open modalHeading="Discard changes?" passiveModal onRequestClose={onDialogClose}>
          <button type="button">Keep editing</button>
        </Modal>
      </EditorPage>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Add sort code' }));

    escape(await screen.findByRole('button', { name: 'Keep editing' }));

    expect(onDialogClose).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not close on an Escape pressed on the page', async () => {
    const onClose = vi.fn();
    render(<EditorPage onClose={onClose} />);
    await openPanel();

    escape(screen.getByRole('button', { name: 'Page action' }));

    expect(onClose).not.toHaveBeenCalled();
  });
});
