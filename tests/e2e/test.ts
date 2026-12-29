/**
 * Shared fixtures. Every test fails on an off-origin request, a script CSP
 * violation, a page error, a dialog or a payload from a hostile document.
 */
import { expect, test as base } from '@playwright/test';
import { App } from './app';

export { expect };

export const test = base.extend<{ guard: void; app: App }>({
  guard: [
    async ({ context, baseURL }, use) => {
      const origin = new URL(baseURL!).origin;
      const problems: string[] = [];
      const local = (url: string) => /^(blob|data|about):/.test(url) || new URL(url).origin === origin;

      context.on('request', (request) => {
        if (!local(request.url())) problems.push(`off-origin request: ${request.url()}`);
      });
      await context.exposeBinding('reportViolation', (_, directive: string, uri: string) => {
        // A blocked remote URL is still an attempt to leave the origin.
        const remote = /^(https?|wss?):/.test(uri) && !local(uri);
        if (remote || /^(script|worker)-src/.test(directive)) {
          problems.push(`CSP ${directive}: ${uri}`);
        }
      });
      await context.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (event) => {
          const report = (window as unknown as Record<string, (...a: string[]) => void>)
            .reportViolation;
          report?.(event.effectiveDirective, event.blockedURI);
        });
      });
      context.on('console', (message) => {
        // Covers workers, which get no securitypolicyviolation listener.
        const text = message.text();
        if (/Content.Security.Policy/i.test(text) && /script|worker|eval/i.test(text)) {
          problems.push(`console: ${text}`);
        }
      });
      context.on('weberror', (error) => problems.push(`page error: ${error.error().message}`));
      context.on('dialog', (dialog) => {
        problems.push(`dialog: ${dialog.message()}`);
        void dialog.dismiss();
      });

      await use();

      for (const page of context.pages()) {
        const pwned = await page.evaluate(() => (window as { __pwned?: unknown }).__pwned);
        if (pwned !== undefined) problems.push(`hostile code ran: ${String(pwned)}`);
      }
      expect(problems, 'security guard').toEqual([]);
    },
    { auto: true },
  ],
  app: async ({ page }, use) => use(new App(page)),
});
