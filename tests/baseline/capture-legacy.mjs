#!/usr/bin/env node
// Run every fixture through the legacy single-file converter in Chromium and
// record what it produced: <fixture>.md plus baseline.json next to this script.
//
// Playwright is installed outside the repo:
//   mkdir -p /tmp/f2md-capture && cd /tmp/f2md-capture
//   npm init -y && PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm i playwright
//   node <repo>/tests/baseline/capture-legacy.mjs
//
// Env: PLAYWRIGHT_DIR, LEGACY_DIR, CHROMIUM_PATH, ASSET_DUMP_DIR (optional,
// writes the extracted pictures there for manual inspection).
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.resolve(HERE, '../fixtures');
const LEGACY = path.resolve(process.env.LEGACY_DIR ?? '/home/user/old/file-to-md');
const DUMP = process.env.ASSET_DUMP_DIR;
const require = createRequire(path.join(process.env.PLAYWRIGHT_DIR ?? '/tmp/f2md-capture', 'package.json'));
const { chromium } = require('playwright');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };

function serve() {
  const server = createServer(async (req, res) => {
    try {
      const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/$/, '/index.html');
      const file = path.join(LEGACY, rel);
      if (!file.startsWith(LEGACY + path.sep)) throw new Error('outside root');
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

async function capture(browser, origin, name) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const externalRequests = [];
  const dialogs = [];
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text().split('\n')[0]));
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
  page.on('request', (r) => {
    const url = r.url();
    if (!url.startsWith(origin) && !/^(data|blob):/.test(url)) externalRequests.push(url);
  });
  try {
    await page.goto(origin + '/', { waitUntil: 'load' });
    // Let the built-in sample finish first so it cannot race with the fixture.
    await page.waitForFunction(() => window.mdApp?.files[0]?.status === 'done');
    await page.setInputFiles('#pick', path.join(FIXTURES, name));
    await page.waitForFunction((n) => {
      const f = window.mdApp.files.find((x) => x.name === n && !x.sample);
      return f && !['queued', 'working'].includes(f.status) && !window.mdApp.busy;
    }, name, { timeout: 120000 });
    await page.waitForTimeout(500); // preview render and any stray script effects
    const result = await page.evaluate(async (n) => {
      const f = window.mdApp.files.find((x) => x.name === n && !x.sample);
      const assets = [];
      for (const a of f.assets.list) {
        const data = await new Promise((ok) => {
          const r = new FileReader();
          r.onload = () => ok(r.result);
          r.readAsDataURL(a.blob);
        });
        let dims = null;
        try {
          const b = await createImageBitmap(a.blob);
          dims = `${b.width}x${b.height}`;
        } catch { /* not decodable as a bitmap (svg, emf) */ }
        assets.push({ name: a.name, ext: a.ext, type: a.blob.type, size: a.blob.size, dims, alt: a.alt, data });
      }
      const preview = document.querySelector('#prev');
      const unsafe = [...preview.querySelectorAll('*')].filter((el) =>
        /^(SCRIPT|IFRAME|OBJECT|EMBED)$/.test(el.tagName) ||
        [...el.attributes].some((at) => /^on/i.test(at.name) || /^\s*javascript:/i.test(at.value)));
      return {
        status: f.status, error: f.err ?? null, notes: f.notes, md: f.md, assets,
        ms: Math.round(f.ms), pwned: window.__pwned ?? null,
        unsafePreviewElements: unsafe.map((el) => el.outerHTML.slice(0, 200)),
      };
    }, name);
    return { ...result, consoleErrors, pageErrors, externalRequests, dialogs };
  } finally {
    await context.close();
  }
}

const server = await serve();
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium' });
const names = (await readdir(FIXTURES)).filter((n) => n !== 'generate.py' && !n.startsWith('.')).sort();
const baseline = {};
const failures = [];
try {
  for (const name of names) {
    try {
      const r = await capture(browser, origin, name);
      await writeFile(path.join(HERE, `${name}.md`), r.md);
      if (DUMP) {
        await mkdir(DUMP, { recursive: true });
        for (const a of r.assets) await writeFile(path.join(DUMP, a.name), Buffer.from(a.data.split(',')[1] ?? '', 'base64'));
      }
      baseline[name] = {
        status: r.status,
        error: r.error,
        notes: r.notes,
        assets: r.assets.map((a) => ({ ...a, data: undefined })),
        mdLength: r.md.length,
        sourceBytes: (await stat(path.join(FIXTURES, name))).size,
        pwned: r.pwned,
        unsafePreviewElements: r.unsafePreviewElements,
        externalRequests: r.externalRequests,
        pageErrors: r.pageErrors,
        consoleErrors: r.consoleErrors,
        dialogs: r.dialogs,
      };
      console.log(`${r.status.padEnd(6)} ${String(r.md.length).padStart(6)} chars ${r.assets.length} assets ${r.ms} ms  ${name}`);
    } catch (e) {
      failures.push(`${name}: ${e.message}`);
      console.error(`CAPTURE FAILED ${name}: ${e.message}`);
    }
  }
} finally {
  await browser.close();
  server.close();
}
await writeFile(path.join(HERE, 'baseline.json'), JSON.stringify(baseline, null, 2) + '\n');
console.log(`captured ${Object.keys(baseline).length}/${names.length} fixtures`);
if (failures.length) process.exit(1);
