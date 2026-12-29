/** What visitors and crawlers without JavaScript get, and the structured data. */
import { expect, test } from './test';

test.describe('without JavaScript', () => {
  // The shared guard evaluates in the page, which works with scripting off.
  test.use({ javaScriptEnabled: false });

  test('shows what the app does', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText('File to Markdown');
    await expect(page.getByRole('main')).toContainText('never uploaded');
  });
});

test('structured data is valid and breaks no policy', async ({ app, page }) => {
  const violations: string[] = [];
  page.on('console', (m) => {
    if (/Content.Security.Policy/i.test(m.text())) violations.push(m.text());
  });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => console.log(`Content Security Policy ${e.violatedDirective}`));
  });
  // Both deployments: header policy at the root, meta policy under the subpath.
  for (const path of ['./', 'file-to-md/']) {
    await app.open(path);
    const data = await page.locator('script[type="application/ld+json"]').textContent();
    expect(JSON.parse(data!)).toMatchObject({
      '@type': 'WebApplication',
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Any',
      offers: { price: '0', priceCurrency: 'USD' },
    });
  }
  expect(violations).toEqual([]);
});
