import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as searchService from '@/services/search.service';

import ClientAutocomplete, { type ClientLocationResponse } from './index';

vi.mock('@/services/search.service', () => ({
  getClientsByName: vi.fn(),
  getClientsByNumber: vi.fn(),
}));

const mockGetByName = vi.mocked(searchService.getClientsByName);

const client = (clientNumber: string, clientLocnCode: string, city: string): ClientLocationResponse => ({
  clientNumber,
  clientName: 'EXAMPLE FORESTRY LTD.',
  clientLocnCode,
  clientLocnName: 'Head Office',
  city,
  province: 'BC',
});

// Rows that differ only by number or location must still read differently.
const FIRST = client('00000001', '00', 'Victoria');
const SECOND = client('00000002', '05', 'Nanaimo');

const renderField = () => {
  const onSelect = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ClientAutocomplete id="client-name" titleText="Client name" onSelect={onSelect} />
    </QueryClientProvider>,
  );
  return { onSelect, input: screen.getByRole('combobox', { name: /client name/i }) };
};

describe('ClientAutocomplete', () => {
  beforeEach(() => {
    mockGetByName.mockReset();
    mockGetByName.mockResolvedValue([FIRST, SECOND]);
  });

  it('shows the number and location on each row', async () => {
    const { input } = renderField();
    await userEvent.type(input, 'example');

    await screen.findByRole('option', { name: /00000002/ }, { timeout: 3000 });
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'EXAMPLE FORESTRY LTD. · 00000001 Location 00 · Head Office · Victoria, BC',
      'EXAMPLE FORESTRY LTD. · 00000002 Location 05 · Head Office · Nanaimo, BC',
    ]);
  });

  it('selects the chosen row and shows only the name in the input', async () => {
    const { input, onSelect } = renderField();
    await userEvent.type(input, 'example');

    await userEvent.click(await screen.findByRole('option', { name: /00000002/ }, { timeout: 3000 }));

    expect(onSelect).toHaveBeenLastCalledWith(SECOND);
    expect(input).toHaveValue('EXAMPLE FORESTRY LTD.');
  });
});
