import { expect, test } from '@playwright/test';

test.describe('anonymous smoke', () => {
  test('serves the SPA with the expected title', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle('NR CSP');
  });

  test('renders the public welcome screen', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'CSP', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Log in with IDIR' })).toBeVisible();
  });

  for (const path of ['/home', '/inbox', '/submission-history/9001?tab=invoices']) {
    test(`offers both sign-in providers on the welcome page when opening ${path} signed out`, async ({
      page,
      baseURL,
    }) => {
      await page.goto(path);
      await expect(page).toHaveURL(new URL('/', baseURL).href);
      await expect(page.getByRole('button', { name: 'Log in with IDIR' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Log in with Business BCeID' })).toBeVisible();
    });
  }

  test('redirects the post-sign-out landing to the welcome screen', async ({ page }) => {
    await page.goto('/logout');
    await expect(page.getByRole('heading', { name: 'CSP', exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
  });
});

/**
 * Security response headers — the automated check for the two fixable findings from the
 * 2026-09-30 ZAP scan of the test environment.
 *
 * ---------------------------------------------------------------------------
 * WHY THESE LIVE IN THE **DEPLOYED** PROJECT AND NOT THE LOCAL SUITE
 * ---------------------------------------------------------------------------
 * Both findings are properties of the response as it leaves the real edge, and neither reproduces
 * locally. The duplicate-header finding in particular could not be reproduced against a local
 * Caddy + backend at all — every local measurement returned exactly one of each header, with
 * Caddy's value, while the scan saw two of each in the deployed environment. Only the deployed
 * route exercises the actual chain (OpenShift edge router terminating TLS -> Caddy -> Spring), so
 * this is the only place an assertion about it means anything.
 *
 * Anonymous by design, so no credentials are needed: `/api/health` is `permitAll` in
 * SecurityConfig, and `/` is the public welcome document.
 *
 * `headersArray()` is used rather than `headers()` because the whole point is counting DUPLICATES —
 * `headers()` merges repeated headers into one comma-joined value and would silently hide the very
 * defect being tested.
 */
test.describe('security response headers', () => {
  const countHeader = (headers: { name: string; value: string }[], name: string) =>
    headers.filter((h) => h.name.toLowerCase() === name.toLowerCase());

  // ZAP finding 1: "Strict-Transport-Security Multiple Header Entries". RFC 6797 requires exactly
  // one. Two layers were emitting it — Caddy (frontend/Caddyfile) and Spring Security, the latter
  // because `forward-headers-strategy: framework` makes a forwarded request look secure to it.
  //
  // Fixed in BOTH layers, deliberately. The backend no longer sets it (SecurityConfig disables it:
  // that service terminates no TLS and has no Route, so it has no business asserting a transport
  // policy), and the Caddyfile also strips the upstream copy on /api/*. Either alone would do; both
  // means a scanner finding nobody re-checks cannot quietly come back through one of them.
  //
  // ⚠ Do NOT "simplify" by removing the Caddyfile's `header_down` lines on the strength of a
  // measurement showing them deleting everything. That measurement is what a 502 looks like: with
  // the backend unreachable Caddy answers the error itself, the strips apply to its own response,
  // and you see zero security headers. An earlier revision of this branch removed them for exactly
  // that reason and left the duplicates unfixed. See the measured matrix in frontend/Caddyfile.
  for (const path of ['/api/health', '/']) {
    test(`sends exactly one Strict-Transport-Security header on ${path}`, async ({ request }) => {
      const res = await request.get(path);
      expect(res.ok()).toBeTruthy();

      const hsts = countHeader(res.headersArray(), 'strict-transport-security');
      // The received array is in the failure output, so a regression shows both values and makes
      // it obvious which layer started emitting one again (Spring's renders with a space before
      // the semicolon: `max-age=31536000 ; includeSubDomains`).
      expect(hsts.map((h) => h.value)).toHaveLength(1);
    });
  }

  // ZAP finding 2: "CSP: Failure to Define Directive with No Fallback". form-action does NOT fall
  // back to default-src, so without it the policy places no restriction on where a form may submit.
  for (const path of ['/api/health', '/']) {
    test(`CSP defines form-action on ${path}`, async ({ request }) => {
      const res = await request.get(path);
      expect(res.ok()).toBeTruthy();

      const csp = countHeader(res.headersArray(), 'content-security-policy');
      // Exactly one, and it is the policy that carries form-action — i.e. Caddy's, not the
      // backend's shorter one. Asserting the count here too is what proves the surviving policy is
      // the complete one rather than whichever copy happened to win.
      expect(csp).toHaveLength(1);
      expect(csp[0].value).toContain("form-action 'self'");
    });
  }

  // ZAP finding 1 covered only HSTS, but the same scan output showed CSP, X-Frame-Options and
  // X-Content-Type-Options doubled too, from the same cause. All four are now stripped from the
  // upstream copy in the Caddyfile's /api/* proxy, so all four are pinned here.
  //
  // Reproduced locally before fixing (Caddy -> the real backend, status 200): CSP:2, XFO:2, XCTO:2.
  // If this regresses, check the Caddyfile's `header_down` lines first.
  for (const header of ['content-security-policy', 'x-frame-options', 'x-content-type-options']) {
    test(`sends exactly one ${header} header on /api/health`, async ({ request }) => {
      const res = await request.get('/api/health');
      expect(res.ok()).toBeTruthy();
      expect(countHeader(res.headersArray(), header).map((h) => h.value)).toHaveLength(1);
    });
  }
});

// A missing hashed asset is a 404 carrying the security headers, not the app shell. During a rollout old and
// new pods serve together, and a service worker installing then would otherwise precache index.html under a
// JavaScript URL (frontend/Caddyfile).
test.describe('static assets', () => {
  test('answers a missing hashed asset with 404 and the security headers', async ({ request }) => {
    const res = await request.get('/assets/missing-00000000.js');
    expect(res.status()).toBe(404);
    expect(res.headers()['content-type'] ?? '').not.toContain('text/html');
    expect(res.headers()['x-content-type-options']).toBe('nosniff');
    expect(res.headers()['content-security-policy']).toBeTruthy();
  });

  test('serves an asset the build has', async ({ request }) => {
    const shell = await (await request.get('/')).text();
    const entry = /\/assets\/index-[\w-]+\.js/.exec(shell)?.[0];
    expect(entry, 'the shell names its entry script').toBeTruthy();

    const res = await request.get(entry as string);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('javascript');
  });

  test('still answers an app route with the app shell', async ({ request }) => {
    const res = await request.get('/invoice/1');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('text/html');
  });

  // Without this, a browser can keep showing the old version after a release.
  for (const path of ['/', '/invoice/1', '/sw.js']) {
    test(`makes browsers check ${path} with the server on every load`, async ({ request }) => {
      const res = await request.get(path);
      expect(res.status()).toBe(200);
      expect(res.headers()['cache-control']).toBe('no-cache');
    });
  }

  test('never lets browsers store the runtime config', async ({ request }) => {
    const res = await request.get('/config.js');
    expect(res.headers()['cache-control']).toBe('no-store');
  });
});
