/**
 * Static server for the production build. Serves it twice:
 *   /              with the headers of public/_headers (Netlify, Cloudflare Pages)
 *   /file-to-md/   without them, like GitHub Pages, where only the meta CSP applies
 */
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const dist = resolve(root, process.env.E2E_DIST ?? 'dist');
const port = Number(process.env.E2E_PORT ?? 4317);
const SUBPATH = '/file-to-md/';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
};

/** `_headers` format: a path pattern, then indented "Name: value" lines. */
function parseHeaders(text) {
  const rules = [];
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      const source = line.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*');
      rules.push({ pattern: new RegExp(`^${source}$`), headers: [] });
      continue;
    }
    const colon = line.indexOf(':');
    rules.at(-1)?.headers.push([line.slice(0, colon).trim(), line.slice(colon + 1).trim()]);
  }
  return rules;
}

const rules = parseHeaders(await readFile(resolve(root, 'public/_headers'), 'utf8'));

createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  const under = path.startsWith(SUBPATH);
  const relative = path.slice(under ? SUBPATH.length : 1) || 'index.html';
  const file = resolve(dist, relative);
  if (!file.startsWith(dist + sep)) return res.writeHead(403).end();
  try {
    const body = await readFile(file);
    res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
    if (!under) {
      for (const { pattern, headers } of rules) {
        if (pattern.test(path)) for (const [name, value] of headers) res.setHeader(name, value);
      }
    }
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
  }
}).listen(port, '127.0.0.1');
