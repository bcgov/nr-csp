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

const renderField = (props: Partial<React.ComponentProps<typeof ClientNumberAutocomplete>> = {}) => {
  const onSelect = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ClientNumberAutocomplete id="client-number" titleText="Client number" onSelect={onSelect} {...props} />
    </QueryClientProvider>,
  );
  return { onSelect, input: screen.getByRole('combobox', { name: /client number/i }) };
};

const optionTexts = () => screen.getAllByRole('option').map((option) => option.textContent);

describe('ClientNumberAutocomplete', () => {
  beforeEach(() => {
    mockGetByNumber.mockReset();
    mockGetByNumber.mockResolvedValue([COAST_DIVISION, HEAD_OFFICE]);
  });

  describe('by default (report pages)', () => {
    it('lists the client once, at location 00', async () => {
      const { input, onSelect } = renderField();
      await userEvent.type(input, '00000001');

      const onlyRow = await screen.findByRole('option', { name: /location 00/i }, { timeout: 3000 });
      expect(optionTexts()).toEqual(['EXAMPLE FORESTRY LTD. · 00000001 Location 00 · Head Office · Victoria, BC']);

      await userEvent.click(onlyRow);
      expect(onSelect).toHaveBeenLastCalledWith(HEAD_OFFICE);
    });

    // Legacy's report lookups read location 00 only, so another location must not stand in for it.
    it("doesn't offer a client without location 00", async () => {
      mockGetByNumber.mockResolvedValue([COAST_DIVISION]);
      const { input } = renderField();
      await userEvent.type(input, '00000001');

      expect(await screen.findByText(/no data found/i, {}, { timeout: 3000 })).toBeInTheDocument();
      expect(screen.queryByRole('option', { name: /location 05/i })).not.toBeInTheDocument();
    });
  });

  describe('with listEveryLocation (the Invoice page)', () => {
    beforeEach(() => {
      mockGetByNumber.mockResolvedValue([HEAD_OFFICE, COAST_DIVISION]);
    });

    it('lists each location by its code, name and place', async () => {
      const { input } = renderField({ listEveryLocation: true });
      await userEvent.type(input, '00000001');

      await screen.findByRole('option', { name: /location 05/i }, { timeout: 3000 });
      expect(optionTexts()).toEqual([
        'Location 00 · Head Office Victoria, BC',
        'Location 05 · Coast Division Nanaimo, BC',
      ]);
    });

    it('selects the chosen location and shows only the number in the input', async () => {
      const { input, onSelect } = renderField({ listEveryLocation: true });
      await userEvent.type(input, '00000001');

      await userEvent.click(await screen.findByRole('option', { name: /location 05/i }, { timeout: 3000 }));

      expect(onSelect).toHaveBeenLastCalledWith(COAST_DIVISION);
      expect(input).toHaveValue('00000001');
    });

    // Picking the same client by name sets location 00 after a number pick of 05.
    it('marks the new location when the selection moves to another location of the same client', async () => {
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const field = (selectedClient: ClientLocationResponse) => (
        <QueryClientProvider client={queryClient}>
          <ClientNumberAutocomplete
            id="client-number"
            titleText="Client number"
            onSelect={vi.fn()}
            listEveryLocation
            selectedClient={selectedClient}
          />
        </QueryClientProvider>
      );
      const { rerender } = render(field(COAST_DIVISION));
      rerender(field(HEAD_OFFICE));

      await userEvent.click(screen.getByRole('button', { name: 'Open' }));

      expect(await screen.findByRole('option', { name: /location 00/i }, { timeout: 3000 })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      expect(screen.getByRole('option', { name: /location 05/i })).toHaveAttribute('aria-selected', 'false');
    });

    it('reopens a selected client with its location marked', async () => {
      renderField({ listEveryLocation: true, selectedClient: COAST_DIVISION });

      await userEvent.click(screen.getByRole('button', { name: 'Open' }));

      const chosen = await screen.findByRole('option', { name: /location 05/i }, { timeout: 3000 });
      expect(mockGetByNumber).toHaveBeenCalledWith('00000001');
      expect(chosen).toHaveAttribute('aria-selected', 'true');
    });
  });
});
