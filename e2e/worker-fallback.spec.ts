import { expect, test } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';

const INDEX = readFileSync('dist/index.html', 'utf8');

test('production bundle has no external worker script', () => {
  const assets = readdirSync('dist');
  expect(assets.filter((name) => name.includes('solver.worker'))).toEqual([]);
  expect(INDEX).toContain('data:text/javascript');
});

async function runWedgeAndAssertResult(page: import('@playwright/test').Page, expectFallback = false) {
  await page.goto('/');
  await page.getByRole('navigation').getByRole('button', { name: /Wedge Verification/ }).click();
  await expect(page.getByTestId('panel-provenance')).toContainText('MIXED SOURCES');
  await page.getByRole('button', { name: 'Run verification' }).click();
  if (!expectFallback) {
    await expect(page.getByText(/running in a Web Worker/)).toBeVisible({ timeout: 10_000 });
  }
  await expect(page.getByText('Exit criterion met: within 2 % of exact theory'))
    .toBeVisible({ timeout: 180_000 });
  await expect(page.getByText(/Shock angle β/)).toBeVisible();
  if (expectFallback) await expect(page.getByText(/Worker fallback:/)).toBeVisible();
}

test('production worker runs the wedge verification', async ({ page }) => {
  test.setTimeout(210_000);
  await runWedgeAndAssertResult(page);
});

test('asynchronous worker load/runtime failure falls back and completes inline', async ({ page }) => {
  test.setTimeout(210_000);
  await page.addInitScript(() => {
    class FailingWorker {
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: ErrorEvent) => void) | null = null;
      addEventListener() {}
      postMessage() {
        setTimeout(() => {
          this.onerror?.({
            message: 'intentional Playwright worker failure',
            preventDefault() {},
          } as ErrorEvent);
        }, 0);
      }
      terminate() {}
    }
    Object.defineProperty(window, 'Worker', {
      configurable: true,
      value: FailingWorker,
    });
  });

  await runWedgeAndAssertResult(page, true);
});
