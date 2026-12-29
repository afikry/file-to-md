/** The CSP blanks el.style in parsed documents, which jsdom doesn't reproduce. */
import { expect, test } from './test';

test('text hidden by inline styles is left out under the production policy', async ({ page }) => {
  await page.goto('./');
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'newsletter.html',
    mimeType: 'text/html',
    buffer: Buffer.from(
      '<p style="display:none">PREHEADER</p><h1>Orchard news</h1><p>Shown<span style="color:red; DISPLAY: none">tracking</span></p>',
    ),
  });
  const preview = page.getByRole('tabpanel');
  await expect(preview).toContainText('Orchard news');
  await expect(preview).toContainText('Shown');
  await expect(preview).not.toContainText(/PREHEADER|tracking/);
});
