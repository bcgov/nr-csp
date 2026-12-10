import path from 'node:path';

import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
  TestCase,
  TestError,
  TestResult,
} from '@playwright/test/reporter';

const failureCategory = (error: TestError): string => {
  const message = error.message ?? '';
  const transport = message.match(
    /\b(?:ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|EAI_AGAIN|ERR_CONNECTION_REFUSED|ERR_CONNECTION_RESET|ERR_CONNECTION_CLOSED|ERR_ABORTED|ERR_FAILED|ERR_TIMED_OUT|ERR_NAME_NOT_RESOLVED)\b/,
  );
  if (transport) return `Transport failure: ${transport[0]}`;
  if (/No tests found/.test(message)) return 'No matching regression tests';
  if (/browserType\.launch/.test(message)) return 'Browser launch failed';
  if (/has no CSP access/.test(message)) return 'Signed in without CSP access';
  if (/IDIR login/.test(message)) return 'Login did not complete';
  if (/CSP_ADMIN/.test(message)) return 'Account does not hold CSP_ADMIN';
  if (/CSP API call failed/.test(message)) return 'CSP API call failed';
  if (/CSP API write was blocked/.test(message)) return 'Blocked a write to TEST';
  if (/toBeVisible|toHaveURL|locator\.waitFor/.test(message)) return 'Expected page content did not render';
  if (/Timeout|timed out/.test(message)) return 'Operation timed out';
  return 'Assertion or application error';
};

// Credentialed runs are public. Playwright's normal error renderer includes request headers, page snippets and
// assertion values, so print static test metadata and failure categories only. Test stdout/stderr is dropped.
export default class SafeRegressionReporter implements Reporter {
  private suite?: Suite;
  private completed = 0;

  onBegin(_config: FullConfig, suite: Suite) {
    this.suite = suite;
    console.log(`Running ${suite.allTests().length} regression tests`);
  }

  private printError(error: TestError) {
    console.log(`  ${failureCategory(error)}`);
    // Source locations only, never the source excerpt or the raw error text.
    const locations = (error.stack ?? '')
      .split('\n')
      .filter((line) => /^\s+at /.test(line))
      .map((line) => line.match(/\b(e2e\/[A-Za-z0-9_./-]+\.ts:\d+:\d+)\)?$/)?.[1])
      .filter((location): location is string => Boolean(location));
    for (const location of [...new Set(locations)].slice(0, 4)) console.log(`    at ${location}`);
  }

  onTestEnd(test: TestCase, result: TestResult) {
    this.completed += 1;
    console.log(
      `[${this.completed}/${this.suite?.allTests().length ?? '?'}] ${result.status}: ${path.basename(test.location.file)}:${test.location.line} ${test.title}`,
    );
    for (const error of result.errors) this.printError(error);
  }

  onError(error: TestError) {
    this.printError(error);
  }

  async onEnd(result: FullResult): Promise<{ status: FullResult['status'] } | undefined> {
    const outcomes = new Map<string, number>();
    for (const test of this.suite?.allTests() ?? []) {
      const status = test.results.at(-1)?.status ?? 'not run';
      outcomes.set(status, (outcomes.get(status) ?? 0) + 1);
    }
    // In CI a run in which nothing passed, for example every test skipped, proves nothing, so it fails.
    const status = process.env.CI && result.status === 'passed' && !outcomes.get('passed') ? 'failed' : result.status;
    console.log(`Regression ${status}: ${[...outcomes].map(([outcome, count]) => `${count} ${outcome}`).join(', ')}`);
    return status === result.status ? undefined : { status };
  }
}
