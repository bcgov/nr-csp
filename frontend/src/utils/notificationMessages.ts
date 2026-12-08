// LEXIS's notification text guard (utils/notification-messages.ts): technical error text never reaches a user.
export const genericActionFailureMessage =
  'Something went wrong. Please try again. If the problem persists, contact your administrator.';

const TECHNICAL_ERROR_PATTERNS = [
  /\bHTTP\s*\d{3}\b/i,
  /\bstatus(?:\s*code)?["':\s]*\d{3}\b/i,
  /\bInternal Server Error\b/i,
  /\bBad Gateway\b/i,
  /\bGateway Timeout\b/i,
  /\bService Unavailable\b/i,
  /\b(?:SQLException|NullPointerException|IllegalStateException|RuntimeException|Exception)\b/i,
  /\bORA-\d{5}\b/i,
  /\b(?:trace|stacktrace|stack trace)\b/i,
  /"timestamp"\s*:/i,
  /"path"\s*:/i,
  /"error"\s*:/i,
  /(?:^|\s|")\/(?:api|csp)\//i,
];

const isTechnicalErrorText = (value: string): boolean =>
  (value.startsWith('{') && value.endsWith('}')) ||
  (value.startsWith('[') && value.endsWith(']')) ||
  TECHNICAL_ERROR_PATTERNS.some((pattern) => pattern.test(value));

export const sanitizeNotificationText = (value: string, fallbackMessage = genericActionFailureMessage): string => {
  const normalized = value.trim();
  if (!normalized) return '';
  return isTechnicalErrorText(normalized) ? fallbackMessage : normalized;
};
