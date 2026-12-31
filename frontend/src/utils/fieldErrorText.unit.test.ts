import { describe, expect, it } from 'vitest';

import { fieldErrorText } from './fieldErrorText';

describe('fieldErrorText', () => {
  it.each([
    ['drops the closing period of one sentence', 'Invoice date is required.', 'Invoice date is required'],
    ['keeps a message without a period', 'Invalid date', 'Invalid date'],
    ['keeps the period of several sentences', 'Not found. Try again.', 'Not found. Try again.'],
    ['keeps an ellipsis', 'Checking...', 'Checking...'],
    ['ignores a period inside a number', 'Volume must be at least 0.5.', 'Volume must be at least 0.5'],
  ])('%s', (_case, message, expected) => {
    expect(fieldErrorText(message)).toBe(expected);
  });
});
