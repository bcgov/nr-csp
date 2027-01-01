import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  formatCurrency,
  formatDisplayDateV2,
  formatIsoDate,
  formatNumber,
  formatTimeOfDay,
  formatUsername,
  formDateValue,
  isIsoDate,
  sortCodeLabel,
} from './format';

// ── formatTimeOfDay ─────────────────────────────────────────────────────────

describe('formatTimeOfDay', () => {
  it.each([
    ['2026-12-30T14:35:00', /^2:35\sp\.m\.$/],
    ['2026-12-30T09:05:00', /^9:05\sa\.m\.$/],
  ])('shows the time of %s as stored', (dateTime, expected) => {
    expect(formatTimeOfDay(dateTime)).toMatch(expected);
  });
});

// ── sortCodeLabel ───────────────────────────────────────────────────────────

describe('sortCodeLabel', () => {
  it('joins the code and its description', () => {
    expect(sortCodeLabel({ code: 'A', description: 'Sawlog' })).toBe('A - Sawlog');
  });

  it('shows the code alone without a description, and nothing without an item', () => {
    expect(sortCodeLabel({ code: 'A', description: '' })).toBe('A');
    expect(sortCodeLabel(null)).toBe('');
  });
});

// ── formatNumber ────────────────────────────────────────────────────────────

describe('formatNumber', () => {
  it('adds thousands separators with no decimals by default', () => {
    expect(formatNumber(33330)).toBe('33,330');
  });

  it('honours the decimals argument', () => {
    expect(formatNumber(50.985, 3)).toBe('50.985');
    expect(formatNumber(1234567.5, 2)).toBe('1,234,567.50');
  });

  it('renders an em-dash for null / undefined / NaN', () => {
    expect(formatNumber(null)).toBe('—');
    expect(formatNumber(undefined)).toBe('—');
    expect(formatNumber(NaN)).toBe('—');
  });
});

// ── formatCurrency ──────────────────────────────────────────────────────────

describe('formatCurrency', () => {
  it('prefixes a "$" and forces two decimals', () => {
    expect(formatCurrency(312)).toBe('$312.00');
    expect(formatCurrency(11393.61)).toBe('$11,393.61');
  });

  it('puts the minus sign outside the dollar sign for negatives', () => {
    expect(formatCurrency(-25)).toBe('-$25.00');
    expect(formatCurrency(-11393.61)).toBe('-$11,393.61');
  });

  it('renders an em-dash for null / undefined / NaN', () => {
    expect(formatCurrency(null)).toBe('—');
    expect(formatCurrency(undefined)).toBe('—');
    expect(formatCurrency(NaN)).toBe('—');
  });
});

// ── formatUsername ──────────────────────────────────────────────────────────

describe('formatUsername', () => {
  it('strips a legacy domain qualifier', () => {
    expect(formatUsername('IDIR\\JSMITH')).toBe('JSMITH');
    expect(formatUsername('IDIR/JSMITH')).toBe('JSMITH');
  });

  it('leaves an unqualified username unchanged', () => {
    expect(formatUsername('JSMITH')).toBe('JSMITH');
  });

  it('renders an em-dash for null / undefined / empty / qualifier-only values', () => {
    expect(formatUsername(null)).toBe('—');
    expect(formatUsername(undefined)).toBe('—');
    expect(formatUsername('')).toBe('—');
    expect(formatUsername('IDIR\\')).toBe('—');
  });
});

describe('formDateValue', () => {
  it('gives the date as yyyy-MM-dd, or the trimmed text when there is no date', () => {
    expect(formDateValue([new Date(2099, 1, 1)], '2099/2/1')).toBe('2099-02-01');
    expect(formDateValue([], ' 2099-02-30 ')).toBe('2099-02-30');
    expect(formDateValue([], '')).toBe('');
  });
});

describe('isIsoDate', () => {
  it('accepts a real yyyy-MM-dd date', () => {
    expect(isIsoDate('2099-02-01')).toBe(true);
    expect(isIsoDate('2028-02-29')).toBe(true);
  });

  it('refuses impossible dates, other shapes and partial text', () => {
    for (const text of ['2099-02-30', '2099-13-01', '2027-02-29', '2099-2-1', '2099/02/01', '2099-02', 'abc', '']) {
      expect(isIsoDate(text)).toBe(false);
    }
  });
});

// ── Timezone safety ─────────────────────────────────────────────────────────
//
// DateInput emits local-midnight Date objects; formatIsoDate / formatDisplayDateV2
// read LOCAL calendar components so the day the user picked survives serialization
// in any timezone. These suites pin that contract by forcing the host timezone to
// a positive offset (Tokyo, UTC+9) and a negative one (Vancouver, UTC-8). A naive
// `toISOString().slice(0, 10)` implementation would shift the day back under Tokyo
// and fail here — which is exactly the regression we want to catch.

const runTimezoneContract = (tz: string) => {
  describe(`timezone contract under ${tz}`, () => {
    const original = process.env.TZ;
    beforeAll(() => {
      process.env.TZ = tz;
    });
    afterAll(() => {
      process.env.TZ = original;
    });

    it('formatIsoDate keeps the picked calendar day', () => {
      // Local midnight on the 1st — the worst case for a UTC shift.
      expect(formatIsoDate(new Date(2026, 5, 1))).toBe('2026-06-01');
      expect(formatIsoDate(new Date(2026, 0, 1))).toBe('2026-01-01');
      expect(formatIsoDate(new Date(2026, 11, 31))).toBe('2026-12-31');
    });

    it('formatDisplayDateV2 keeps the picked calendar day', () => {
      expect(formatDisplayDateV2(new Date(2026, 5, 1))).toBe('2026-06-01');
      expect(formatDisplayDateV2(new Date(2026, 11, 31))).toBe('2026-12-31');
    });

    it('zero-pads single-digit months and days', () => {
      expect(formatIsoDate(new Date(2026, 2, 5))).toBe('2026-03-05');
      expect(formatDisplayDateV2(new Date(2026, 2, 5))).toBe('2026-03-05');
    });
  });
};

runTimezoneContract('Asia/Tokyo'); // UTC+9 — exposes UTC-shift bugs
runTimezoneContract('America/Vancouver'); // UTC-8/-7 — the BC users' zone
