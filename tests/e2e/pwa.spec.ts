/**
 * Offline use and subpath hosting. Each test gets its own server and stops it,
 * so nothing can reach the network afterwards.
 */
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, test as base } from './test';

const test = base.extend<{ stopServer: () => Promise<void> }, { server: { port: number } }>({
  // Playwright requires the destructuring pattern, even when it is empty.
  // eslint-disable-next-line no-empty-pattern
  server: [async ({}, use, info) => use({ port: 4400 + info.parallelIndex }), { scope: 'worker' }],
  baseURL: async ({ server }, use) => use(`http://127.0.0.1:${server.port}/`),
  stopServer: [
    async ({ server, baseURL }, use) => {
      const child = spawn(process.execPath, [resolve(import.meta.dirname, 'server.mjs')], {
        env: { ...process.env, E2E_PORT: String(server.port) },
        stdio: 'inherit',
      });
      const exited = new Promise<void>((done) => child.once('exit', () => done()));
      await expect.poll(async () => (await fetch(baseURL!).catch(() => null))?.status).toBe(200);
      const stop = async () => {
        child.kill();
        await exited;
      };
      await use(stop);
      await stop();
    },
    { auto: true },
  ],
});

test.use({ serviceWorkers: 'allow' });

for (const [where, path] of [['at the root', './'], ['under a subpath', 'file-to-md/']] as const) {
  test(`reloads and converts offline ${where}`, async ({ app, page, context, stopServer }) => {
    await app.open(path);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect(page.getByText('Ready to work offline.')).toBeVisible();
    await page.getByRole('button', { name: 'Dismiss' }).click();

    await stopServer();
    await context.setOffline(true);
    await page.reload();
    await app.expectDone('field-trial-notes.html');

    await app.add('report.pdf', 'handbook.docx');
    await app.expectDone('handbook.docx');
    await app.expectDone('report.pdf');
    await app.select('report.pdf');
    await expect(app.preview.getByRole('cell', { name: 'Kingston Black' })).toBeVisible();
    await expect(app.tab('Pictures')).toHaveText('Pictures (2)');
    await app.select('handbook.docx');
    await expect(app.preview.getByRole('heading', { name: 'Cellar Handbook' })).toBeVisible();
  });
}

test('works when hosted under a subpath', async ({ app, page }) => {
  const paths: string[] = [];
  page.context().on('request', (request) => {
    if (request.url().startsWith('http')) paths.push(new URL(request.url()).pathname);
  });
  await app.open('file-to-md/');
  await app.add('report.pdf', 'handbook.docx');
  await app.expectDone('handbook.docx');
  await app.expectDone('report.pdf');
  expect(paths.filter((p) => !p.startsWith('/file-to-md/'))).toEqual([]);
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  expect(new URL(scope).pathname).toBe('/file-to-md/');
});

test('the root is served with the _headers policy', async ({ request }) => {
  const response = await request.get('./');
  expect(response.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(response.headers()['x-content-type-options']).toBe('nosniff');
});
