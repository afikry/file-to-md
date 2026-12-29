import { cp, mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { CSP } from './csp.ts';

const root = import.meta.dirname;

/** Adds the CSP to built HTML only; the dev server needs inline scripts. */
function cspMeta(): Plugin {
  return {
    name: 'csp-meta',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP },
        injectTo: 'head-prepend',
      },
    ],
  };
}

const PDF_DATA = ['cmaps', 'standard_fonts', 'wasm', 'iccs'] as const;

/**
 * pdf.js loads character maps, fonts and image decoders by URL at run time.
 * They are served from pdfjs/<version>/ in both development and production.
 */
function pdfjsData(version: string): Plugin {
  const source = resolve(root, 'node_modules/pdfjs-dist');
  let outDir = '';
  return {
    name: 'pdfjs-data',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use(`/pdfjs/${version}`, (req, res, next) => {
        const path = decodeURIComponent((req.url ?? '').split('?')[0] ?? '').replace(/^\//, '');
        const allowed = PDF_DATA.some((dir) => path.startsWith(`${dir}/`)) && !path.includes('..');
        if (!allowed) return next();
        readFile(resolve(source, path)).then(
          (data) => {
            if (path.endsWith('.js')) res.setHeader('Content-Type', 'text/javascript');
            res.end(data);
          },
          () => next(),
        );
      });
    },
    async writeBundle() {
      const target = resolve(outDir, 'pdfjs', version);
      await mkdir(target, { recursive: true });
      await Promise.all(
        PDF_DATA.map((dir) => cp(resolve(source, dir), resolve(target, dir), { recursive: true })),
      );
    },
  };
}

export default defineConfig(async () => {
  const pkg = JSON.parse(
    await readFile(resolve(root, 'node_modules/pdfjs-dist/package.json'), 'utf8'),
  ) as { version: string };
  return {
    base: './',
    define: { __PDFJS_VERSION__: JSON.stringify(pkg.version) },
    build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
    plugins: [
      react(),
      cspMeta(),
      pdfjsData(pkg.version),
      VitePWA({
        registerType: 'prompt',
        injectRegister: false,
        includeAssets: ['icons/*'],
        manifest: {
          name: 'File to Markdown',
          short_name: 'File to MD',
          description: 'Convert documents to clean Markdown in your browser.',
          start_url: './',
          scope: './',
          display: 'standalone',
          background_color: '#f3f5f7',
          theme_color: '#0b6e86',
          icons: [
            { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,mjs,css,html,svg,png,webmanifest}'],
          globIgnores: ['pdfjs/**'],
          maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          runtimeCaching: [
            {
              urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.includes('/pdfjs/'),
              handler: 'CacheFirst',
              options: { cacheName: 'pdfjs-data', expiration: { maxEntries: 80 } },
            },
          ],
        },
      }),
    ],
  };
});
