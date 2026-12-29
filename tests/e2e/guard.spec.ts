/** Proves the shared guard is live: each of these must be failed by it. */
import { expect, test } from './test';

test.fail('guard catches an injected inline script', async ({ app, page }) => {
  await app.open();
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        document.addEventListener('securitypolicyviolation', () => done(), { once: true });
        const script = document.createElement('script');
        script.textContent = 'window.__pwned = "inline"';
        document.body.append(script);
      }),
  );
  expect(await page.title()).toContain('File to Markdown');
});

test.fail('guard catches an off-origin request', async ({ app, page }) => {
  await app.open();
  // Answered locally: the guard sees the request, nothing leaves the machine.
  await page.context().route('https://example.invalid/**', (route) => route.fulfill({ body: '' }));
  await page.goto('https://example.invalid/');
});
