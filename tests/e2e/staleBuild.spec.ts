import { test, expect } from '@playwright/test';
import { U, seed } from './helpers';

// The service worker would serve the file from its cache, out of reach
// of page.route.
test.use({ serviceWorkers: 'block' });

// A phone on the previous release asks for a screen's code file that the
// new release replaced; the server answers with index.html. The app must
// reload into the new release, not crash with "Cannot read properties of
// undefined (reading 'AdminPortal')".
test('a missing screen file reloads into the new release without a crash', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one browser is enough');
  const logged: string[] = [];
  page.on('pageerror', (e) => logged.push(e.message));
  // The page reloads mid-test, so keep every console error in
  // localStorage (synchronously, before the page goes away).
  await page.addInitScript(() => {
    const orig = console.error.bind(console);
    console.error = (...args: unknown[]) => {
      const text = args.map(a => (a instanceof Error ? `${a.name}: ${a.message}` : String(a))).join(' ');
      localStorage.setItem('e2e_console_errors', JSON.stringify([...JSON.parse(localStorage.getItem('e2e_console_errors') || '[]'), text]));
      orig(...args);
    };
  });
  let served = 0;
  await page.route(/\/assets\/AdminPortal-[^/]+\.js$/, async (route) => {
    served += 1;
    if (served === 1) return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html></html>' });
    return route.continue();
  });
  // On a phone the reload takes a moment; anything that goes wrong on the
  // old page in that time gets reported. Slow the reload down to match.
  await page.route(/localhost:\d+\/(\?.*)?$/, async (route) => {
    if (served >= 1 && route.request().resourceType() === 'document') await new Promise(r => setTimeout(r, 2000));
    return route.continue();
  });
  const admin = U('adm', 'Ada', 'Admin', 'ADMIN', 'site-townsite', { assignedSites: 'ALL' });
  await seed(page, { users: [admin], as: admin });
  await expect(page.locator('nav button[title="Import"]').first()).toBeVisible({ timeout: 15_000 });
  expect(served).toBeGreaterThanOrEqual(2); // failed once, then loaded after the reload
  const consoleErrors: string[] = await page.evaluate(() => JSON.parse(localStorage.getItem('e2e_console_errors') || '[]'));
  expect([...logged, ...consoleErrors].filter(m => /reading 'AdminPortal'/.test(m))).toEqual([]);
});
