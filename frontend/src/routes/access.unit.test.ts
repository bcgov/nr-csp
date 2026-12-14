import { describe, expect, it } from 'vitest';

import { ROLES, type Role } from '@/context/auth/permissions';

import { ROUTE_PAGES, canAccess, homeRouteFor } from './access';
import { ROUTES } from './routePaths';

import type { AuthUser } from '@/context/auth/types';

const userWith = (privileges: Role[]): AuthUser => ({
  username: 'u',
  email: '',
  roles: [],
  privileges,
  forestClientNumbers: privileges.includes('SUBMITTER') ? ['00000001'] : [],
});

const INDUSTRY_ROUTES = [ROUTES.UPLOAD_SUBMISSION, ROUTES.SUBMISSION_HISTORY];

describe('ROUTE_PAGES', () => {
  const protectedPaths = Object.keys(ROUTE_PAGES);

  it('names a page for every route except the public ones', () => {
    const publicRoutes: string[] = [ROUTES.LANDING, ROUTES.LOGOUT, ROUTES.NOT_FOUND];
    expect(protectedPaths.sort()).toEqual(
      Object.values(ROUTES)
        .filter((path) => !publicRoutes.includes(path))
        .sort(),
    );
  });

  it('lets a SUBMITTER open only Upload Submission and Submission History', () => {
    const submitter = userWith(['SUBMITTER']);
    const open = protectedPaths.filter((path) => canAccess(submitter, ROUTE_PAGES[path as keyof typeof ROUTE_PAGES]));
    expect(open.sort()).toEqual([...INDUSTRY_ROUTES].sort());
  });

  it.each(['ADMIN', 'APPROVE'] as Role[])('lets %s open every route, as before', (role) => {
    const staff = userWith([role]);
    for (const path of protectedPaths) {
      expect(canAccess(staff, ROUTE_PAGES[path as keyof typeof ROUTE_PAGES]), path).toBe(true);
    }
  });

  it('lets VIEW open every route but Upload Submission', () => {
    const viewer = userWith(['VIEW']);
    const closed = protectedPaths.filter((path) => !canAccess(viewer, ROUTE_PAGES[path as keyof typeof ROUTE_PAGES]));
    expect(closed).toEqual([ROUTES.UPLOAD_SUBMISSION]);
  });

  it('lets nobody without a privilege open anything', () => {
    for (const page of Object.values(ROUTE_PAGES)) {
      expect(canAccess(userWith([]), page)).toBe(false);
      expect(canAccess(null, page)).toBe(false);
    }
  });

  it('covers every role', () => {
    expect([...ROLES]).toEqual(['ADMIN', 'APPROVE', 'ENTRY', 'VIEW', 'SUBMITTER']);
  });
});

describe('homeRouteFor', () => {
  it('sends a submitter to Upload Submission and everyone else to Search', () => {
    expect(homeRouteFor(userWith(['SUBMITTER']))).toBe(ROUTES.UPLOAD_SUBMISSION);
    expect(homeRouteFor(userWith(['VIEW']))).toBe(ROUTES.SEARCH);
    expect(homeRouteFor(userWith([]))).toBe(ROUTES.SEARCH);
    expect(homeRouteFor(null)).toBe(ROUTES.SEARCH);
  });
});
