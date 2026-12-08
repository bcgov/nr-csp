import { describe, expect, it } from 'vitest';

import { genericActionFailureMessage, sanitizeNotificationText } from './notificationMessages';

describe('sanitizeNotificationText', () => {
  it('keeps a message written for users', () => {
    expect(sanitizeNotificationText('  Sort code A already exists. ')).toBe('Sort code A already exists.');
  });

  it.each([
    'Request failed with status code 409',
    'HTTP 500',
    'Internal Server Error',
    'ORA-00001: unique constraint violated',
    'java.lang.NullPointerException',
    '{"timestamp":"2026-12-07","status":500}',
    'Failed calling /api/invoices/1',
  ])('replaces technical text: %s', (text) => {
    expect(sanitizeNotificationText(text)).toBe(genericActionFailureMessage);
  });

  it('uses the fallback it is given, and returns nothing for blank text', () => {
    expect(sanitizeNotificationText('Bad Gateway', 'Notification')).toBe('Notification');
    expect(sanitizeNotificationText('   ')).toBe('');
  });
});
