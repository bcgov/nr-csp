import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as searchService from '@/services/search.service';

import ClientNumberAutocomplete, { type ClientLocationResponse } from './index';

vi.mock('@/services/search.service', () => ({
  getClientsByName: vi.fn(),
  getClientsByNumber: vi.fn(),
}));

const mockGetByNumber = vi.mocked(searchService.getClientsByNumber);

const location = (clientLocnCode: string, clientLocnName: string, city: string): ClientLocationResponse => ({
  clientNumber: '00000001',
  clientName: 'EXAMPLE FORESTRY LTD.',
  clientLocnCode,
  clientLocnName,
  city,
  province: 'BC',
});

// Two locations of one client: the number lookup returns every location.
const HEAD_OFFICE = location('00', 'Head Office', 'Victoria');
const COAST_DIVISION = location('05', 'Coast Division', 'Nanaimo');

const renderField = () => {
  const onSelect = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ClientNumberAutocomplete id="client-number" titleText="Client number" onSelect={onSelect} />
    </QueryClientProvider>,
  );
  return { onSelect, input: screen.getByRole('combobox', { name: /client number/i }) };
};

describe('ClientNumberAutocomplete', () => {
  beforeEach(() => {
    mockGetByNumber.mockReset();
    mockGetByNumber.mockResolvedValue([HEAD_OFFICE, COAST_DIVISION]);
  });

  it('lists each location of a client as its own row', async () => {
    const { input } = renderField();
    await userEvent.type(input, '00000001');

    await screen.findByRole('option', { name: /location 05/i }, { timeout: 3000 });
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'EXAMPLE FORESTRY LTD. · 00000001 Location 00 · Head Office · Victoria, BC',
      'EXAMPLE FORESTRY LTD. · 00000001 Location 05 · Coast Division · Nanaimo, BC',
    ]);
  });

  it('selects the chosen location and shows only the number in the input', async () => {
    const { input, onSelect } = renderField();
    await userEvent.type(input, '00000001');

    await userEvent.click(await screen.findByRole('option', { name: /location 05/i }, { timeout: 3000 }));

    expect(onSelect).toHaveBeenLastCalledWith(COAST_DIVISION);
    expect(input).toHaveValue('00000001');
  });
});
