import { primaryRole, type Role } from '@/context/auth/permissions';

// The team that supports LEXIS also supports CSP.
const SUPPORT_EMAIL = 'Heartwood@gov.bc.ca';

/** Where "Report an issue" in the side navigation leads. */
export const REPORT_ISSUE_HREF = `mailto:${SUPPORT_EMAIL}`;

// A placeholder until the CSP access contact is confirmed.
export const REQUEST_ACCESS_EMAIL = SUPPORT_EMAIL;

// Built from docs/manual by `npm run manual:pdf`.
const USER_MANUALS: Record<Role, string> = {
  ADMIN: '/manuals/CSP-Admin-User-Manual.pdf',
  APPROVE: '/manuals/CSP-Approver-User-Manual.pdf',
  ENTRY: '/manuals/CSP-Data-Entry-User-Manual.pdf',
  VIEW: '/manuals/CSP-Viewer-User-Manual.pdf',
  SUBMITTER: '/manuals/CSP-Industry-User-Manual.pdf',
};

export const userManualsForRoles = (privileges: readonly Role[] | undefined) => {
  const role = primaryRole(privileges);
  return role ? [{ label: 'User manual', href: USER_MANUALS[role] }] : [];
};
