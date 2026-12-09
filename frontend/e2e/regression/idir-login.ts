import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { freshTotp } from './totp';

// The IDIR button goes through CSS (Keycloak) to Microsoft. Credentials and codes are typed on that origin only.
const MICROSOFT_SIGN_IN_ORIGIN = 'https://login.microsoftonline.com';
// Leaves room to wait out one 30-second code.
const LOGIN_TIMEOUT_MS = 90_000;
const PROMPT_CLICK_TIMEOUT_MS = 5_000;
const LOGIN_ERROR_TEXT =
  /account or password is incorrect|username or password.*incorrect|expected verification code|code you entered is incorrect|account has been locked/i;

const REGRESSION_BASE_URL = process.env.E2E_BASE_URL || 'https://nr-csp-test.apps.gold.devops.gov.bc.ca';

export const hasIdirCredentials = (): boolean =>
  Boolean(process.env.E2E_IDIR_USER?.trim() && process.env.E2E_IDIR_PASSWORD);

export const sideNavigation = (page: Page): Locator => page.getByRole('navigation', { name: 'Side navigation' });

const isShown = (locator: Locator): Promise<boolean> =>
  locator
    .first()
    .isVisible()
    .catch(() => false);

const isSignedIn = async (page: Page): Promise<boolean> =>
  page.url().startsWith(new URL(REGRESSION_BASE_URL).origin) && isShown(sideNavigation(page));

const isMicrosoftSignIn = (url: string): boolean => {
  try {
    return new URL(url).origin === MICROSOFT_SIGN_IN_ORIGIN;
  } catch {
    return false;
  }
};

// Microsoft refused the password or code. Another try would be refused too and count towards locking the account,
// which LEXIS shares, so later tests in the run don't sign in again. Playwright clears this folder at each run's start.
const rejectedSignInMarker = (): string => path.join(test.info().project.outputDir, 'idir-sign-in-rejected');

const firstVisible = async (page: Page, selector: string): Promise<Locator | null> => {
  const locator = page.locator(selector).filter({ visible: true }).first();
  return (await isShown(locator)) ? locator : null;
};

/**
 * Types into this element only once its own document is checked to be Microsoft's sign-in page. A navigation after the
 * check detaches the element, so typing fails rather than moving to the next page. Playwright's own errors would carry
 * the typed value in their call logs, so they are replaced.
 */
const typeOnMicrosoftSignIn = async (input: Locator, value: string, fieldName: string, submit = false) => {
  const element = await input.elementHandle({ timeout: PROMPT_CLICK_TIMEOUT_MS }).catch(() => null);
  const frame = await element?.ownerFrame();
  if (!element || !frame || !isMicrosoftSignIn(frame.url())) {
    throw new Error(`IDIR login did not type the ${fieldName}: the field is not on Microsoft's sign-in page.`);
  }
  try {
    await element.fill(value);
    if (submit) await element.press('Enter');
  } catch {
    throw new Error(`IDIR login could not fill the ${fieldName} field.`);
  }
};

const throwOnLoginError = async (page: Page): Promise<void> => {
  if (await isShown(page.getByText(LOGIN_ERROR_TEXT))) {
    mkdirSync(path.dirname(rejectedSignInMarker()), { recursive: true });
    writeFileSync(rejectedSignInMarker(), '');
    throw new Error('IDIR login was rejected by the identity provider.');
  }
};

/** Fills the user name and/or password step. A screen is submitted once: a slow response can leave it visible. */
const submitCredentialScreen = async (page: Page, submittedScreens: Set<string>): Promise<void> => {
  const [usernameInput, passwordInput] = await Promise.all([
    firstVisible(page, 'input[name="loginfmt"], input[type="email"]'),
    firstVisible(page, 'input[name="passwd"], input[type="password"]'),
  ]);
  if (!usernameInput && !passwordInput) return;

  // Microsoft shows both steps on one address, so the heading tells them apart.
  const [heading = ''] = await page
    .getByRole('heading')
    .allInnerTexts()
    .catch(() => []);
  const screenKey = JSON.stringify([page.url(), Boolean(usernameInput), Boolean(passwordInput), heading.trim()]);
  if (submittedScreens.has(screenKey) || submittedScreens.size >= 4) return;
  submittedScreens.add(screenKey);

  if (usernameInput) await typeOnMicrosoftSignIn(usernameInput, process.env.E2E_IDIR_USER?.trim() ?? '', 'user name');
  if (passwordInput) await typeOnMicrosoftSignIn(passwordInput, process.env.E2E_IDIR_PASSWORD ?? '', 'password');

  const submitButton = page.locator('input[type="submit"], button[type="submit"]').filter({ visible: true }).first();
  if (await isShown(submitButton)) await submitButton.click();
  else await (passwordInput ?? usernameInput)?.press('Enter');
};

/** Enters an authenticator code on the second-factor screen. True once submitted. */
const submitSecondFactorCode = async (page: Page): Promise<boolean> => {
  // Microsoft has two layouts for this screen; the newer one is found by its title.
  const titledCodeInput = page
    .locator('body')
    .filter({ has: page.getByText(/^Enter (the )?code$/) })
    .getByRole('textbox')
    .filter({ visible: true })
    .last();
  const codeInput =
    (await firstVisible(page, 'input[name="otc"], #idTxtBx_SAOTCC_OTC')) ??
    ((await isShown(titledCodeInput)) ? titledCodeInput : null);
  if (!codeInput) {
    // The account's default method may be an app notification; switch to a code.
    const codeMethod =
      (await firstVisible(page, '[data-value="PhoneAppOTP"]')) ?? (await firstVisible(page, '#signInAnotherWay'));
    await codeMethod?.click({ timeout: PROMPT_CLICK_TIMEOUT_MS }).catch(() => undefined);
    return false;
  }

  const totpSecret = process.env.E2E_IDIR_TOTP_SECRET?.trim();
  if (!totpSecret) throw new Error('IDIR login asked for an authenticator code. Set E2E_IDIR_TOTP_SECRET.');
  // Generating a code can wait out a 30-second step, so the field is checked after it.
  const code = await freshTotp(totpSecret);
  await typeOnMicrosoftSignIn(codeInput, code, 'authenticator code', true);
  return true;
};

/** Answers "Stay signed in?", which Microsoft can show after the code. */
const dismissStaySignedIn = async (page: Page): Promise<void> => {
  if (!(await isShown(page.getByText('Stay signed in?')))) return;
  await page
    .locator('#idBtn_Back')
    .or(page.getByRole('button', { name: 'No', exact: true }))
    .first()
    .click({ timeout: PROMPT_CLICK_TIMEOUT_MS })
    .catch(() => undefined);
};

/** Signs in through the welcome page's IDIR button, unless this page already has a CSP session. */
export async function signInWithIdir(page: Page): Promise<void> {
  if (await isSignedIn(page)) return;
  if (existsSync(rejectedSignInMarker())) {
    throw new Error('IDIR login was rejected earlier in this run, so it is not tried again.');
  }

  await page.goto(new URL('/', REGRESSION_BASE_URL).toString());
  const idirButton = page.getByRole('button', { name: 'Log in with IDIR' });
  await expect(idirButton.or(sideNavigation(page)).first()).toBeVisible({ timeout: 30_000 });
  if (await isSignedIn(page)) return;
  await idirButton.click({ noWaitAfter: true });

  const deadline = Date.now() + LOGIN_TIMEOUT_MS;
  const submittedScreens = new Set<string>();
  let codeSubmitted = false;
  while (Date.now() < deadline) {
    if (await isSignedIn(page)) return;
    if (await isShown(page.getByRole('heading', { name: 'Access not granted' }))) {
      throw new Error('The regression IDIR signed in but has no CSP access in this environment.');
    }
    if (isMicrosoftSignIn(page.url())) {
      await throwOnLoginError(page);
      // The identity provider refuses a code it has already seen, and credentials never follow the code.
      codeSubmitted ||= await submitSecondFactorCode(page);
      if (!codeSubmitted) await submitCredentialScreen(page, submittedScreens);
      await dismissStaySignedIn(page);
    }
    await page.waitForTimeout(1_000);
  }
  throw new Error('IDIR login did not establish a CSP session.');
}
