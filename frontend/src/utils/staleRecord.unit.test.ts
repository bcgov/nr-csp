import { describe, expect, it } from 'vitest';

import { staleRecordFrom } from './staleRecord';

describe('staleRecordFrom', () => {
  it('reads who saved and when from a refused save', () => {
    const data = { code: 'STALE_RECORD', savedAt: '2026-12-30T14:35:00', updatedBy: 'IDIR\\JSMITH' };
    expect(staleRecordFrom({ response: { data } })).toEqual({
      savedAt: '2026-12-30T14:35:00',
      updatedBy: 'IDIR\\JSMITH',
    });
  });

  it('keeps a refused save whose user or time is not known', () => {
    expect(staleRecordFrom({ response: { data: { code: 'STALE_RECORD' } } })).toEqual({
      savedAt: null,
      updatedBy: null,
    });
  });

  it.each([
    ['another conflict', { response: { data: { code: 'CONFLICT', message: 'Sort code already exists.' } } }],
    ['an error with no response', new Error('Network Error')],
    ['no error', null],
  ])('is null for %s', (_case, error) => {
    expect(staleRecordFrom(error)).toBeNull();
  });
});
