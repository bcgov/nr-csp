import { type Locator, type Page, expect } from '@playwright/test';

/**
 * An action's result banner by its text, e.g. "Invoice 'E2E-123' created.". As in LEXIS, it stays in the
 * page until it is closed or the next action starts, so asserting it doesn't race a timer.
 */
export const resultBanner = (page: Page, text: string): Locator =>
  page.locator('.app-inline-notification').filter({ hasText: text });

/** Assert an action's result banner is on screen. */
export async function expectResultShown(page: Page, text: string, timeout = 15_000): Promise<void> {
  await expect(resultBanner(page, text)).toBeVisible({ timeout });
}
