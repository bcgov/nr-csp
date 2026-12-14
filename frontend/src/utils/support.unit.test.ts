import { describe, expect, it } from 'vitest';

import { userManualsForRoles } from './support';

import type { Role } from '@/context/auth/permissions';

describe('userManualsForRoles', () => {
  it.each<[Role[], string]>([
    [['VIEW', 'ENTRY', 'APPROVE', 'ADMIN'], 'Admin'],
    [['ENTRY', 'APPROVE', 'VIEW'], 'Approver'],
    [['VIEW', 'ENTRY'], 'Data-Entry'],
    [['VIEW'], 'Viewer'],
    [['SUBMITTER'], 'Industry'],
  ])('offers one plain link for the highest role in %j', (roles, edition) => {
    expect(userManualsForRoles(roles)).toEqual([
      { label: 'User manual', href: `/manuals/CSP-${edition}-User-Manual.pdf` },
    ]);
  });

  it('offers nothing without a CSP role', () => {
    expect(userManualsForRoles([])).toEqual([]);
    expect(userManualsForRoles(undefined)).toEqual([]);
  });
});
