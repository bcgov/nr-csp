import { expect, test, type BrowserContext, type Page, type Request, type Response } from '@playwright/test';

import { resultsTable } from '../pages/common/carbonHelpers';

import { REGRESSION_BASE_URL, hasIdirCredentials, sideNavigation, signInWithIdir } from './idir-login';

// Read-only: these tests search, list and open records, and never save, submit or change a status.
// Test names are printed in public CI logs, so they carry no business data.

type MenuPage = { group?: string; link: string; path: string; heading: string };

const ADMIN_MENU: MenuPage[] = [
  { link: 'Search', path: '/search', heading: 'Invoice search' },
  { link: 'Inbox', path: '/inbox', heading: 'Inbox' },
  { link: 'Invoice', path: '/invoice', heading: 'Create invoice' },
  {
    group: 'Table maintenance',
    link: 'Flat price conversion',
    path: '/table-maintenance/flat-price-conversion',
    heading: 'Flat price conversion',
  },
  { group: 'Table maintenance', link: 'Sort code', path: '/sort-code', heading: 'Sort code' },
  {
    group: 'Reports',
    link: 'R06 - Invoice print out',
    path: '/reports/r06-invoice-print-out',
    heading: 'R06 - Invoice print out report',
  },
  {
    group: 'Reports',
    link: 'R07 - Reconciliation',
    path: '/reports/r07-reconciliation',
    heading: 'R07 - Reconciliation report',
  },
  {
    group: 'Reports',
    link: 'R08 - Invoice audit',
    path: '/reports/r08-invoice-audit',
    heading: 'R08 - Invoice audit report',
  },
  {
    group: 'Reports',
    link: 'R10 - Species/sort/grade',
    path: '/reports/r10-log-sales-species',
    heading: 'R10 - Log sales species / sort grade report',
  },
  {
    group: 'Reports',
    link: 'R11 - AMV',
    path: '/reports/r11-amv',
    heading: 'R11 - Average market values (AMV) report',
  },
  {
    group: 'Reports',
    link: 'R12 - CFPA extract',
    path: '/reports/r12-cfpa-extract',
    heading: 'R12 - CFPA detailed data extract',
  },
  { group: 'Reports', link: 'R13 - Ad hoc', path: '/reports/r13-ad-hoc', heading: 'R13 - Ad hoc report' },
  { group: 'Submissions', link: 'Upload Submission', path: '/upload-submission', heading: 'CSP Submission' },
  { group: 'Submissions', link: 'Submission History', path: '/submission-history', heading: 'Submission History' },
];

const menuPage = (link: string): MenuPage => {
  const entry = ADMIN_MENU.find((item) => item.link === link);
  if (!entry) throw new Error(`No menu entry ${link}.`);
  return entry;
};

const pageHeading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });

// Rows of the table with this column, without the empty-state row. Read from the page, because react-query may
// answer a page it has shown before from its cache.
const resultRows = (page: Page, columnHeader: string) =>
  resultsTable(page, columnHeader).locator('tbody tr:not(.results-table__empty-row)');

/** Opens a page the way a user does, from the side navigation. */
async function openFromMenu(page: Page, { group, link, path, heading }: MenuPage): Promise<void> {
  const menu = sideNavigation(page);
  if (group) {
    const groupButton = menu.getByRole('button', { name: group, exact: true });
    if ((await groupButton.getAttribute('aria-expanded')) !== 'true') await groupButton.click();
  }
  await menu.getByRole('link', { name: link, exact: true }).click();
  await expect.poll(() => new URL(page.url()).pathname).toBe(path);
  await expect(pageHeading(page, heading)).toBeVisible();
}

const waitForApi = (page: Page, method: string, path: RegExp): Promise<Response> =>
  page.waitForResponse(
    (response) => response.request().method() === method && path.test(new URL(response.url()).pathname),
    { timeout: 60_000 },
  );

/**
 * The CSP_* roles the token grants this client, in the app's own order (famUser.ts): client_roles, else the
 * resource_access roles of the client that requested the token. Only role names leave the page, never the token.
 */
const cspRolesInToken = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const key = Object.keys(sessionStorage).find((name) => name.startsWith('oidc.user:'));
    const stored = key ? (JSON.parse(sessionStorage.getItem(key) ?? '{}') as { access_token?: string }) : {};
    const payload = stored.access_token?.split('.')[1];
    if (!payload) return [];
    const claims = JSON.parse(atob(payload.replaceAll('-', '+').replaceAll('_', '/'))) as {
      azp?: unknown;
      client_roles?: unknown;
      resource_access?: Record<string, { roles?: unknown }>;
    };
    const ownClientRoles = typeof claims.azp === 'string' ? claims.resource_access?.[claims.azp]?.roles : undefined;
    const roles =
      Array.isArray(claims.client_roles) && claims.client_roles.length
        ? claims.client_roles
        : Array.isArray(ownClientRoles)
          ? ownClientRoles
          : [];
    return roles.filter((role): role is string => typeof role === 'string' && role.startsWith('CSP_'));
  });

test.describe('TEST IDIR admin regression', () => {
  test.skip(!hasIdirCredentials(), 'E2E_IDIR_USER and E2E_IDIR_PASSWORD are not set.');

  let context: BrowserContext | undefined;
  let page: Page | undefined;
  // API calls that mean a missing grant or a broken service. Other statuses are checked where they are expected.
  const apiFailures: string[] = [];
  // Writes the suite stopped before they reached TEST. Any entry fails the test: the suite only reads.
  const blockedWrites: string[] = [];
  const pendingApiRequests = new Set<Request>();

  // One browser session for the file, so the shared account signs in once. Each test signs in if it has to,
  // so a failed sign-in fails its own test and the rest still run.
  const signedInPage = async (): Promise<Page> => {
    if (!page) throw new Error('The regression page was not created.');
    await signInWithIdir(page);
    return page;
  };

  test.beforeAll(async ({ browser }) => {
    const appOrigin = new URL(REGRESSION_BASE_URL).origin;
    const isApi = (url: URL) => url.origin === appOrigin && url.pathname.startsWith('/api/');
    const apiPath = (request: Request) => `${request.method()} ${new URL(request.url()).pathname}`;
    // Service workers are blocked because a request a service worker answers skips the write guard below.
    context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    await context.route(isApi, (route) => {
      if (['GET', 'HEAD', 'OPTIONS'].includes(route.request().method())) return route.continue();
      blockedWrites.push(apiPath(route.request()));
      return route.abort('blockedbyclient');
    });
    page = await context.newPage();
    page.on('request', (request) => isApi(new URL(request.url())) && pendingApiRequests.add(request));
    page.on('requestfinished', (request) => pendingApiRequests.delete(request));
    page.on('requestfailed', (request) => {
      pendingApiRequests.delete(request);
      // ERR_ABORTED is the app or a page change cancelling a request. The write guard's blocks
      // (ERR_BLOCKED_BY_CLIENT, with a suffix in Chromium) are counted above.
      const failure = request.failure()?.errorText ?? 'request failed';
      if (
        isApi(new URL(request.url())) &&
        failure !== 'net::ERR_ABORTED' &&
        !failure.startsWith('net::ERR_BLOCKED_BY_CLIENT')
      ) {
        apiFailures.push(`${failure} ${apiPath(request)}`);
      }
    });
    page.on('response', (response) => {
      const status = response.status();
      if (isApi(new URL(response.url())) && (status === 401 || status === 403 || status >= 500)) {
        apiFailures.push(`${status} ${apiPath(response.request())}`);
      }
    });
  });

  test.beforeEach(() => {
    apiFailures.length = 0;
    blockedWrites.length = 0;
  });

  test.afterEach(async () => {
    // A page can render before all its requests answer. Those answers belong to this test, not the next one.
    await expect
      .poll(() => pendingApiRequests.size, { message: 'CSP API call failed to finish', timeout: 15_000 })
      .toBe(0);
    expect(apiFailures, 'CSP API call failed').toEqual([]);
    expect(blockedWrites, 'CSP API write was blocked').toEqual([]);
  });

  test.afterAll(async () => {
    await context?.close();
  });

  test('signs in with IDIR as a CSP administrator', async () => {
    const page = await signedInPage();

    await expect(pageHeading(page, 'Invoice search')).toBeVisible();
    await expect.poll(() => new URL(page.url()).pathname).toBe('/search');
    expect(await cspRolesInToken(page), 'The regression IDIR must hold CSP_ADMIN').toContain('CSP_ADMIN');
  });

  test('opens every page in the administrator menu', async () => {
    const page = await signedInPage();

    for (const entry of ADMIN_MENU) await openFromMenu(page, entry);
  });

  test('searches invoices and opens the first result', async () => {
    const page = await signedInPage();
    await openFromMenu(page, menuPage('Search'));

    const searched = waitForApi(page, 'GET', /^\/api\/search$/);
    await page
      .getByRole('search', { name: 'Invoice search' })
      .getByRole('button', { name: 'Search', exact: true })
      .click();
    expect((await searched).status()).toBe(200);

    const firstInvoice = resultRows(page, 'Invoice number').first().getByRole('link').first();
    const invoiceNumber = (await firstInvoice.innerText()).trim();
    const opened = waitForApi(page, 'GET', /^\/api\/invoices\/\d+$/);
    await firstInvoice.click();
    expect((await opened).status()).toBe(200);
    await expect(pageHeading(page, `Invoice ${invoiceNumber}`)).toBeVisible();
  });

  test('searches the inbox', async () => {
    const page = await signedInPage();
    await openFromMenu(page, menuPage('Inbox'));

    const searched = waitForApi(page, 'GET', /^\/api\/inbox$/);
    await page.getByRole('search', { name: 'Inbox' }).getByRole('button', { name: 'Search', exact: true }).click();
    expect((await searched).status()).toBe(200);
    // Rows or "No results found": the table no longer waits for a first search.
    await expect(resultsTable(page, 'Submission ID')).toBeVisible();
    await expect(page.getByText('Your search results will appear here.')).toHaveCount(0);
  });

  test('lists submission history and opens a submission', async () => {
    const page = await signedInPage();

    await openFromMenu(page, menuPage('Submission History'));
    // Manual submissions have no detail page. The largest page, 50 rows, makes an uploaded one all but certain.
    const listed = waitForApi(page, 'GET', /^\/api\/submission-history$/);
    await page.getByLabel('Submissions per page:').selectOption('50');
    expect((await listed).status()).toBe(200);

    const firstSubmission = resultRows(page, 'Submission Date').locator('a[href^="/submission-history/"]').first();
    await expect(firstSubmission, 'No uploaded submission among the 50 newest').toBeVisible();
    const submissionNumber = (await firstSubmission.getAttribute('href'))?.split('/').pop();
    const opened = waitForApi(page, 'GET', /^\/api\/submission-history\/\d+$/);
    await firstSubmission.click();
    expect((await opened).status()).toBe(200);
    // The title comes from the address, so the loaded sections and an invoice row are what prove the read.
    await expect(pageHeading(page, `Submission ${submissionNumber}`)).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Submission Details', exact: true })).toBeVisible();
    await expect(resultRows(page, 'Invoice #').first()).toBeVisible();
  });

  test('lists sort codes and searches flat price conversions', async () => {
    const page = await signedInPage();

    await openFromMenu(page, menuPage('Sort code'));
    await expect(resultRows(page, 'Description').first()).toBeVisible();

    await openFromMenu(page, menuPage('Flat price conversion'));
    const conversions = waitForApi(page, 'GET', /^\/api\/flat-price-conversions$/);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    expect((await conversions).status()).toBe(200);
    await expect(resultRows(page, 'Species').first()).toBeVisible();
  });
});
