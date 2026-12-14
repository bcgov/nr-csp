import { describe, expect, it } from 'vitest';

import { userManualsForRoles } from './support';

import type { Role } from '@/context/auth/permissions';

describe('userManualsForRoles', () => {
  it.each<[Role[], string[]]>([
    [
      ['VIEW', 'ENTRY', 'APPROVE', 'ADMIN'],
      ['Admin', 'Approver', 'Data-Entry', 'Viewer'],
    ],
    [
      ['VIEW', 'ENTRY'],
      ['Data-Entry', 'Viewer'],
    ],
    [['VIEW'], ['Viewer']],
    [['SUBMITTER'], ['Industry']],
  ])('lists the manual for each role in %j, highest role first', (roles, editions) => {
    expect(userManualsForRoles(roles)).toEqual(editions.map((edition) => `/manuals/CSP-${edition}-User-Manual.pdf`));
  });

  it('offers nothing without a CSP role', () => {
    expect(userManualsForRoles([])).toEqual([]);
    expect(userManualsForRoles(undefined)).toEqual([]);
  });
});
