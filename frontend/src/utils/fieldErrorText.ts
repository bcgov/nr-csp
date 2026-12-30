/**
 * Text for an error shown under a field, as in LEXIS: a one-sentence message drops its closing period. A message
 * with more than one sentence keeps it, as does a closing ellipsis.
 */
export const fieldErrorText = (message: string): string =>
  message.endsWith('.') && !message.endsWith('..') && !/[.?!]\s/.test(message) ? message.slice(0, -1) : message;
