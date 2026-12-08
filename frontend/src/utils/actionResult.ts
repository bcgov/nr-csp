// LEXIS's action results (utils/action-result.ts), plus info for a result that needs no action, such as a PDF that
// downloaded because its tab was blocked.
export type ActionResultKind = 'error' | 'success' | 'warning' | 'info';

/** The latest action outcome owned by one page, card, form or dialog. */
export type ActionResult = {
  kind: ActionResultKind;
  message: string;
  title?: string;
};

const DEFAULT_ACTION_RESULT_TITLES: Record<ActionResultKind, string> = {
  error: 'Action failed',
  success: 'Action completed',
  warning: 'Action needs attention',
  info: 'Action completed',
};

export const actionResultTitle = (result: ActionResult): string =>
  result.title ?? DEFAULT_ACTION_RESULT_TITLES[result.kind];

/** For opening or leaving an editor: the failed attempt no longer applies, but a committed result still does. */
export const withoutActionError = <T extends ActionResult>(current: T | null): T | null =>
  current?.kind === 'error' ? null : current;
