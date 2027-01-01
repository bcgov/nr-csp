/**
 * Format a number with thousands separators (using the en-US locale, so a
 * comma is used) and a fixed number of decimal places. Empty / null /
 * undefined / NaN values render as an em-dash so empty cells stay readable.
 *
 * @example formatNumber(33330)        // "33,330"
 * @example formatNumber(50.985, 3)    // "50.985"
 * @example formatNumber(1234567.5, 2) // "1,234,567.50"
 * @example formatNumber(null)         // "—"
 */
export const formatNumber = (value: number | null | undefined, decimals = 0): string => {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return Number(value).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
};

/**
 * Format a number as a USD-style currency string with a leading "$" and two
 * decimal places. Falls back to an em-dash for null / undefined / NaN.
 *
 * @example formatCurrency(312)      // "$312.00"
 * @example formatCurrency(11393.61) // "$11,393.61"
 * @example formatCurrency(-25)      // "-$25.00"
 * @example formatCurrency(null)     // "—"
 */
export const formatCurrency = (value: number | null | undefined): string => {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return value < 0 ? `-$${formatNumber(Math.abs(value), 2)}` : `$${formatNumber(value, 2)}`;
};

/**
 * Strip the domain qualifier from an audit user id so only the username shows.
 * Audit ids are stored in legacy's form ("IDIR\JSMITH", "BCEID\JSMITH").
 * Values without a qualifier are returned unchanged.
 *
 * @example formatUsername('IDIR\\JSMITH') // "JSMITH"
 * @example formatUsername('JSMITH')       // "JSMITH"
 * @example formatUsername(null)           // "—"
 */
export const formatUsername = (value: string | null | undefined): string => {
  if (!value) return '—';
  const stripped = value.replace(/^.*[\\/]/, '').trim();
  return stripped || '—';
};

/**
 * Format a Date as an ISO `yyyy-MM-dd` string using its LOCAL calendar
 * components. Use this instead of `Date.toISOString().slice(0, 10)` for
 * date-only values — `toISOString()` converts to UTC, which shifts a
 * local-midnight date to the previous day in positive UTC offsets. Reading
 * local components returns the day the user actually picked in any timezone.
 *
 * @example formatIsoDate(new Date(2026, 5, 1)) // "2026-06-01"
 */
export const formatIsoDate = (date: Date): string => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

// A form's value for a DateInput: the date as yyyy-MM-dd, or the typed text when it isn't a date.
export const formDateValue = (dates: Date[], typedText: string): string =>
  dates[0] ? formatIsoDate(dates[0]) : typedText.trim();

// True for a real calendar date written as yyyy-MM-dd.
export const isIsoDate = (value: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) && formatIsoDate(new Date(`${value}T00:00`)) === value;

/**
 * Format a `yyyy-MM-dd` date string as a short human-readable date, e.g. "Dec 9, 2025".
 * Constructs the Date from parts to avoid UTC timezone shifts.
 * Returns "—" for null / undefined values.
 */
export const formatShortDate = (dateStr: string | null | undefined): string => {
  if (!dateStr) return '—';
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

/**
 * The time of a date-time that carries no offset, such as an audit time in BC time. It is read and
 * written in the browser's zone, so it shows as stored.
 *
 * @example formatTimeOfDay('2026-12-30T14:35:00') // "2:35 p.m."
 */
export const formatTimeOfDay = (dateTime: string): string =>
  new Date(dateTime).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit', hour12: true });

/**
 * Format a Date as a `yyyy-MM-dd` string using LOCAL calendar components.
 * Preserves the user's picked calendar day instead of applying UTC shifts.
 *
 * @example formatDisplayDateV2(new Date(2026, 5, 1)) // "2026-06-01"
 */
export const formatDisplayDateV2 = (date: Date): string => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

/**
 * A sort code as legacy lists it, or the code alone when its description isn't known.
 *
 * @example sortCodeLabel({ code: 'A', description: 'Sawlog' }) // "A - Sawlog"
 */
export const sortCodeLabel = (item: { code: string; description: string } | null | undefined): string =>
  [item?.code, item?.description].filter(Boolean).join(' - ');
