import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import ClientLocationOption from './index';

import type { ClientLocationResponse } from '@/services/search.service';

const client = (overrides: Partial<ClientLocationResponse> = {}): ClientLocationResponse => ({
  clientNumber: '00000001',
  clientName: 'EXAMPLE FORESTRY LTD.',
  clientLocnCode: '05',
  clientLocnName: 'Coast Division',
  city: 'Nanaimo',
  province: 'BC',
  ...overrides,
});

const rowText = (props: ClientLocationResponse, showClientNameAndNumber?: boolean) =>
  render(<ClientLocationOption client={props} showClientNameAndNumber={showClientNameAndNumber} />).container
    .textContent;

describe('ClientLocationOption', () => {
  it('shows the name and number, then the location code, name, city and province', () => {
    expect(rowText(client())).toBe('EXAMPLE FORESTRY LTD. · 00000001 Location 05 · Coast Division · Nanaimo, BC');
  });

  it('leaves out location details the client record does not have', () => {
    expect(rowText(client({ clientLocnName: '', city: '', province: '' }))).toBe(
      'EXAMPLE FORESTRY LTD. · 00000001 Location 05',
    );
    expect(rowText(client({ clientLocnName: null as never, city: 'Seattle', province: 'WA' }))).toBe(
      'EXAMPLE FORESTRY LTD. · 00000001 Location 05 · Seattle, WA',
    );
  });

  it('shows only the location and place when the list holds one client', () => {
    expect(rowText(client(), false)).toBe('Location 05 · Coast Division Nanaimo, BC');
    expect(rowText(client({ clientLocnName: '', city: '', province: '' }), false)).toBe('Location 05');
  });
});
