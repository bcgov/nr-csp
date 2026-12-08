import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import AutoCompleteInput from './index';

type Client = { id: string; name: string };

const CLIENTS: Client[] = [
  { id: '1', name: 'ACME FOREST LTD' },
  { id: '2', name: 'BIG TIMBER INC' },
];

const renderWithQuery = (ui: React.ReactElement) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
};

describe('AutoCompleteInput', () => {
  const onSelect = vi.fn();
  const onTypedChange = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  const arrange = (onAutoCompleteChange = vi.fn().mockResolvedValue(CLIENTS)) => {
    renderWithQuery(
      <AutoCompleteInput<Client>
        id="client"
        titleText="Client name"
        debounceTime={0}
        onAutoCompleteChange={onAutoCompleteChange}
        onSelect={onSelect}
        onTypedChange={onTypedChange}
      />,
    );
    return onAutoCompleteChange;
  };

  it('does not query for fewer than two typed characters', async () => {
    const user = userEvent.setup();
    const fetcher = arrange();

    await user.type(screen.getByRole('combobox', { name: /client name/i }), 'A');

    expect(onTypedChange).toHaveBeenCalledWith('A');
    await waitFor(() => expect(fetcher).not.toHaveBeenCalled());
  });

  it('fetches suggestions after two characters and shows them in the listbox', async () => {
    const user = userEvent.setup();
    const fetcher = arrange();

    await user.type(screen.getByRole('combobox', { name: /client name/i }), 'AC');

    await waitFor(() => expect(fetcher).toHaveBeenCalledWith('AC'));
    expect(await screen.findByText('ACME FOREST LTD')).toBeInTheDocument();
    expect(screen.getByText('BIG TIMBER INC')).toBeInTheDocument();
  });

  it('calls onSelect with the chosen suggestion', async () => {
    const user = userEvent.setup();
    arrange();

    await user.type(screen.getByRole('combobox', { name: /client name/i }), 'AC');
    await user.click(await screen.findByText('ACME FOREST LTD'));

    expect(onSelect).toHaveBeenCalledWith(CLIENTS[0]);
  });

  it('shows a "no data" entry when the query returns an empty list', async () => {
    const user = userEvent.setup();
    arrange(vi.fn().mockResolvedValue([]));

    await user.type(screen.getByRole('combobox', { name: /client name/i }), 'ZZ');

    expect(await screen.findByText(/no data found/i)).toBeInTheDocument();
  });

  it('searches for the shown value only when a field seeded with a selection opens', async () => {
    const user = userEvent.setup();
    const fetcher = vi.fn().mockResolvedValue(CLIENTS);
    renderWithQuery(
      <AutoCompleteInput<Client>
        id="client"
        titleText="Client name"
        debounceTime={0}
        onAutoCompleteChange={fetcher}
        onSelect={onSelect}
        initialSelectedItem={CLIENTS[1]}
      />,
    );
    expect(fetcher).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Open' }));

    await waitFor(() => expect(fetcher).toHaveBeenCalledWith('BIG TIMBER INC'));
    expect(await screen.findByRole('option', { name: 'BIG TIMBER INC' })).toHaveAttribute('aria-selected', 'true');
  });

  it("searches for the caller's text when the shown value is not what the search matches", async () => {
    const user = userEvent.setup();
    const fetcher = vi.fn().mockResolvedValue(CLIENTS);
    renderWithQuery(
      <AutoCompleteInput<Client>
        id="client"
        titleText="Client name"
        debounceTime={0}
        onAutoCompleteChange={fetcher}
        onSelect={onSelect}
        initialSelectedItem={CLIENTS[1]}
        itemToString={(item) => (item ? `${item.name} – Coast Division` : '')}
        searchTextOf={(item) => item.name}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Open' }));

    await waitFor(() => expect(fetcher).toHaveBeenCalledWith('BIG TIMBER INC'));
    expect(fetcher).not.toHaveBeenCalledWith('BIG TIMBER INC – Coast Division');
  });

  // A row can name only a location (the Invoice number list), so an earlier search's row could be another client's.
  it("doesn't offer an earlier search's results while the newest search waits", async () => {
    const user = userEvent.setup();
    const fetcher = vi.fn((value: string) =>
      Promise.resolve(CLIENTS.filter((client) => client.name.startsWith(value.toUpperCase()))),
    );
    renderWithQuery(
      <AutoCompleteInput<Client>
        id="client"
        titleText="Client name"
        debounceTime={200}
        onAutoCompleteChange={fetcher}
        onSelect={onSelect}
      />,
    );
    const input = screen.getByRole('combobox', { name: /client name/i });
    await user.type(input, 'AC');
    expect(await screen.findByRole('option', { name: 'ACME FOREST LTD' })).toBeInTheDocument();

    await user.clear(input);
    await user.type(input, 'BI');

    expect(screen.queryByRole('option', { name: 'ACME FOREST LTD' })).not.toBeInTheDocument();
    expect(await screen.findByRole('option', { name: 'BIG TIMBER INC' })).toBeInTheDocument();
  });

  it('reports every keystroke through onTypedChange', async () => {
    const user = userEvent.setup();
    arrange();

    await user.type(screen.getByRole('combobox', { name: /client name/i }), 'AB');

    expect(onTypedChange).toHaveBeenNthCalledWith(1, 'A');
    expect(onTypedChange).toHaveBeenNthCalledWith(2, 'AB');
  });
});
