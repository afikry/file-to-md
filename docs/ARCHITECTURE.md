# Architecture

File to Markdown is a static, client-side web app. Files are read, converted and exported in the browser. The app has no backend, no account, no analytics and no third-party request.

Stack: React 19, TypeScript (strict), Vite 8, plain CSS, Vitest, Playwright, ESLint, vite-plugin-pwa, npm, Node.js 22. There is no router, state library or monorepo.

## 1. Boundaries

1. `src/core` never imports React or `src/ui`. ESLint rule `no-restricted-imports` enforces this. Core code may use DOMParser, canvas and Blob.
2. `src/ui` imports only `src/core/index.ts` and `src/core/types.ts`. ESLint enforces this too. `src/ui/lib/core.ts` is the one place that re-exports core functions for the UI.
3. `src/core/types.ts` is the contract between the two halves.
4. Core returns Blobs, never object URLs. The UI creates and revokes every object URL.
5. Heavy libraries are reached only through `src/core/libs.ts`. Each is a memoised dynamic import, loaded on first use.

## 2. Module tree

```
index.html                 Shell: meta tags, JSON-LD data block, noscript text, #root
vite.config.ts             base './', React plugin, build-only CSP meta tag, pdf.js data copy, PWA
csp.ts                     Single source of the Content-Security-Policy strings
public/                    icons/, _headers (copied to dist), .nojekyll
deploy/                    nginx.conf and security-headers.conf for the container
Dockerfile                 Node 22 build stage, unprivileged nginx runtime stage
netlify.toml, vercel.json  Build command, output folder, Node version, headers
.github/workflows/         ci.yml (checks, e2e, container), pages.yml (manual GitHub Pages deploy)
tests/                     deploy.test.ts, e2e/, fixtures/, baseline/

src/core/
  index.ts          Public API (section 3)
  types.ts          Shared contracts: Settings, Asset, ConversionError, FileRecord, ...
  convert.ts        convertFile: read, detect, convert, tidy, compress pictures, normalise errors
  detect.ts         Extension map and signature sniffing; extOf
  formats.ts        MIME, EXT_OF, VIEW (viewable pictures), CODE (code languages)
  context.ts        Per-run state: assets, notes, progress, cancellation, nested ZIP entries
  errors.ts         toConversionError: any thrown value to a message that is safe to show
  libs.ts           One memoised loader per heavy library; a failed load can be retried
  text.ts           Decoding, byte and name helpers, formatBytes, natural sort
  xml.ts            Namespace-agnostic XML access by local name
  zip.ts            openZip, byte budgets, preflight of raw ZIP structure
  markdown.ts       Tables, fences, escaping, tidy (skips fenced code), footnote scoping
  html.ts           HTML documents to Markdown, through Turndown
  ooxml.ts          Charts and embedded data of Office and OpenDocument packages
  images.ts         Canvas helpers, picture compression, SVG cleaning
  export.ts         Picture modes, output size, word count, ZIP building
  preview.ts        Markdown to sanitised HTML (marked + DOMPurify)
  converters/
    docx.ts, docx-prepare.ts    Word (mammoth); pptx.ts for PowerPoint
    sheet.ts                    Excel and ODS (SheetJS); CSV and TSV as text
    odf.ts, odf-styles.ts, rtf.ts, rtf-document.ts, epub.ts, ipynb.ts, eml.ts
    zip.ts                      ZIP: converts each supported file inside
    legacy.ts, ole.ts, binary-office.ts   .doc and .ppt (OLE2): text only
    math-latex.ts               OMML and MathML equations to LaTeX
    simple.ts                   Text, JSON, code, HTML, pictures, media, unknown
  pdf/
    index.ts        convertPdf: read every page, measure, write; cleanup in finally
    adapter.ts      The only file that reads pdf.js objects and operator lists
    page.ts, model.ts, geometry.ts, lines.ts, order.ts (reading order by column gutters),
    layout.ts (body size, running headers, heading levels), blocks.ts, tables.ts,
    figures.ts, canvas.ts (page and picture rendering), text.ts (joins and writes Markdown)

src/ui/
  main.tsx, App.tsx, sample.ts       Entry, root component, first-visit sample document
  state/
    filesReducer.ts    Pure reducer for the file queue (actions: add, start, progress, done, ...)
    useConverter.ts    Owns the reducer and runs one conversion at a time
    useFileIntake.ts   Drop, paste and file picker input
    useFileActions.ts  Remove, retry, edit, clear, with confirmation where needed
    useAssetUrls.ts    Object URLs for the shown pictures
    useSettings.ts     Settings in localStorage, validated on read
    useTheme.ts        Light, dark or system theme, in localStorage
    useToast.ts, useFocusRescue.ts
  components/       About 30 components: queue, drop zone, output tabs, preview, editor,
                    gallery, settings, dialogs, toast, update banner, error boundary
  lib/              core.ts (the one core door), download.ts, pwa.ts, legacyCache.ts
  styles.css, styles/ Split by area: base, controls, layout, output, overlays, queue
```

Unit tests sit beside their source as `*.test.ts(x)`. Shared helpers: `src/core/test-utils.ts`, `src/core/pdf/testkit.test-helpers.ts`, `src/ui/test/coreMock.ts`.

## 3. Public core API

`src/core/index.ts` re-exports `types.ts` and these functions:

| Function | Purpose |
|---|---|
| `convertFile(file, options, request)` | Converts one `File`. Rejects only with `ConversionError`. A stop has code `aborted`. |
| `exportMarkdown(markdown, assets, mode)` | Returns the Markdown for one picture mode. |
| `buildZip(entries, mode)` | Builds a ZIP Blob of several files. |
| `renderPreview(markdown, urls, mode)` | Returns `SanitizedHtml`. `urls` maps asset names to object URLs. |
| `measureOutput(markdown, assets, mode)` | Sizes of the output for the status bar. |
| `countWords(markdown)` | Word count, ignoring picture syntax. |
| `uniqueBaseName(fileName, taken)` | Makes a base name unique: `name`, `name-2`, `name-3`. |
| `formatBytes(bytes)` | Human-readable size. |
| `isViewable(ext)` | True for pictures a browser can draw. |
| `toConversionError(error, ext)` | Maps any error to a `ConversionError`. |

Picture modes (`PictureMode`): `files` writes pictures as separate files, `embed` inlines them as data URIs, `none` removes them. `buildZip` with `none` writes only `.md` files. The UI names ZIPs `<base>-markdown.zip` (one file) or `markdown-files.zip` (several).

## 4. Data flow

```
drop / paste / pick
  -> useFileIntake -> useConverter.add: record 'queued' with a unique base name
  -> runner takes the first queued record and snapshots the settings
  -> convertFile: read -> detect -> converter(source, ctx) -> finishMarkdown -> compress pictures
  -> reducer: 'done' | 'error' | 'stopped'
  -> selected file: useAssetUrls -> renderPreview -> Preview
  -> copy / exportMarkdown / buildZip -> download
```

- One file converts at a time. A converter owns `source.buffer`, so the UI keeps the `File` for retries.
- ZIP entries go through `ctx.convertNested`, which applies depth limits, tidying and footnote scoping.
- `tidy` skips fenced code. Page, slide, sheet, chapter and picture loops yield to the event loop.
- Detection uses the extension, then the first bytes: `%PDF`, ZIP (the parts tell DOCX, PPTX, XLSX, EPUB and ODF apart), OLE2, RTF, image signatures, and HTML. A password-protected OOXML file is an OLE2 container with an `EncryptedPackage` stream and gets a `password` error.

## 5. State model

```
queued -> working -> done | error | stopped
queued -> stopped                    (Stop)
done | error | stopped -> queued     (Convert again / Try again)
```

- `FileRecord` is a union on `status`. The reducer (`filesReducer.ts`) is pure and unit-tested. `useConverter` holds the reducer and one runner ref.
- `markdown` on a done record is the editable text. "Convert again" discards edits, so the UI asks first when they differ.
- Progress updates run at most once per animation frame. A working file cannot be removed.
- The sample document loads on first visit and is removed when the first real file is added.
- Settings live in `f2md-opt2` (JSON, validated on read). The theme lives in `f2md-theme`. A picture-setting change updates the preview and exports at once; other settings apply to the next conversion.

## 6. Errors, cancellation, object URLs

**Errors.** Converters throw `ConversionError` with a code (`aborted`, `empty`, `password`, `damaged`, `unreadable`, `too-large`, `archive-limit`, `library-load`, `invalid-json`, `unknown`). The `message` is safe to show; the original is in `cause`. Catch blocks call `rethrowIfAborted` first, so a stop is never hidden.

**Cancellation.** Stop aborts the run's `AbortController`, marks queued files as stopped and creates a new controller, so later files run normally. The runner waits for `convertFile` to settle. mammoth and SheetJS cannot be interrupted mid-call, so the UI shows "Stopping" until they return.

**Object URLs.** `useAssetUrls` creates URLs for the selected record and revokes them in effect cleanup. Download URLs are revoked after five seconds (`lib/download.ts`).

**Library load failures.** `libs.ts` clears a failed load, so "Try again" can retry. PDF destroys its loading task on abort, in `pdf/index.ts`.

## 7. Security

### Content-Security-Policy

`csp.ts` holds the policy. Two strings come from it:

```
default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:;
font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self';
object-src 'none'; base-uri 'none'; form-action 'none'
```

- `CSP` is the meta-tag form. The build injects it into `index.html` as a `<meta http-equiv>` tag, and only at build time. The dev server needs inline scripts.
- `CSP_HEADER` adds `frame-ancestors 'none'`, which a meta tag ignores. Header files use it.
- The policy has no `unsafe-inline`, no `unsafe-eval` and no `wasm-unsafe-eval`. pdf.js therefore runs with `useWasm: false` and its JavaScript decoders. `enableXfa` is off.
- `tests/deploy.test.ts` checks that `public/_headers`, `vercel.json` and `deploy/security-headers.conf` contain `CSP_HEADER`, and that `CSP` never contains `unsafe`.
- Other headers: `nosniff`, `Referrer-Policy: no-referrer`, a `Permissions-Policy` that turns off camera, microphone, geolocation, payment and USB, and `Cross-Origin-Opener-Policy: same-origin`.

### Document content

- Input HTML is parsed with DOMParser only. It is never attached to the live document.
- `renderPreview` is the only producer of `SanitizedHtml`. `Preview` is the only user of `dangerouslySetInnerHTML`.
- DOMPurify runs with `USE_PROFILES: { html: true }`, and forbids tags such as `style`, `form`, `iframe`, `object`, `embed`, `svg`, `math` and `template`. It also forbids attributes such as `class`, `style`, `srcset`, `action`, `formaction` and `usemap`. It prefixes `id` and `name` (`SANITIZE_NAMED_PROPS`).
- Links keep their `href` only if it starts with `http:`, `https:`, `mailto:` or `#`. Every link opens in a new tab with `rel="noopener noreferrer"`.
- Document pictures are shown from object URLs. Remote pictures become a placeholder (`[Remote picture: alt]`), so the preview never loads them.
- Document text is escaped, so `<` and `*` cannot become HTML or formatting. Extracted SVGs go through `cleanSvg`, which removes script elements and attributes. An SVG that fails to parse becomes an empty SVG.
- Numbers read from files are capped before they size anything: 10,000 chart points, 10,000 table rows, 1,000 columns, 500,000 table cells, 4,000 vector paths per page.

### Archive limits and preflight

Limits are constants in `zip.ts` and `context.ts`. They count bytes actually produced by inflation, not the sizes declared in the archive, because declared sizes can lie.

| Limit | Value |
|---|---|
| Inflated bytes per top-level file, nested archives included | 1 GiB |
| Inflated bytes per entry | 512 MiB |
| Entries per archive | 10,000 |
| Nested archive depth | 3 |
| Files converted from one ZIP | 80 |

DOCX, XLSX and ODS are unzipped by mammoth and SheetJS, which do not apply these limits. So `openZip(...).preflight()` runs first. It reads the raw ZIP structure and rejects an archive with any of these faults:

- The end-of-central-directory record is missing, or its counts disagree, or the central directory does not end exactly where the end record starts. This also rejects ZIP64 layouts and data placed before the archive.
- A central entry has no matching local header at its offset, or the local header's name or compression method differs from the central record.
- A compression method other than stored (0) or deflate (8).
- Two entries with the same name (compared byte for byte).
- Entry data that overlaps another entry, or extends into the central directory. Entries that share bytes could be inflated many times over.
- A stored entry whose sizes disagree, or that carries a ZIP64 extra field.
- A directory entry that carries data.
- A deflated entry whose stream is corrupt. It is inflated in full with a strict decoder, and its output counts against the limits.
- A file count that differs from the count JSZip sees. Names that JSZip would merge are rejected.

Nested archives (an `index.zip` inside a Numbers file) are checked the same way, recursively.

Each failure is a `damaged` error, or `archive-limit` when a size or count limit is passed.

## 8. Preview

- `renderPreview` renders with marked (GFM), sanitises with DOMPurify, then fixes pictures and links (section 7). With picture mode `none`, pictures are stripped first. If rendering fails, the UI shows plain Markdown.
- Above 200,000 characters the preview is shortened. Picture data URIs do not count. The cut falls at a line break, or a space in one long line, and an open code fence is closed. A notice says the download is complete.

## 9. PWA

- `registerType: 'prompt'`. An automatic reload would discard results in memory, so `UpdateBanner` offers "Reload" and "Later". Only the tab that asked reloads itself.
- JS, CSS, HTML, SVG, PNG and manifest files are precached (26 entries, about 3 MB at build). pdf.js data under `pdfjs/<version>/` is cached on first use (CacheFirst, up to 80 entries), so a PDF that needs a new CMap needs a connection once.
- The old cache `f2md-v3` from the single-file version is deleted at start-up.

## 10. Build configuration

- `base: './'`, so one `dist/` works at the root or under `/file-to-md/`.
- The build copies `cmaps`, `standard_fonts`, `wasm` and `iccs` from `pdfjs-dist` to `dist/pdfjs/<version>/`. `__PDFJS_VERSION__` holds that version.
- `public/_headers` and `.nojekyll` are copied to `dist/`. `.nojekyll` stops GitHub Pages from ignoring files that start with an underscore.

## 11. Testing and deployment

| Layer | Tool | Covers |
|---|---|---|
| Unit and component | Vitest (jsdom), Testing Library | Markdown, detection, errors, reducer, preflight, queue, settings, deployment files vs `csp.ts` |
| End to end | Playwright, Chromium, production build | Every fixture, downloads, keyboard, axe, offline, sub-path hosting, CSP |

- Unit tests run in jsdom (`vitest.config.ts`). Coverage counts `src/**`.
- `tests/e2e/server.mjs` serves `dist/` (or `E2E_DIST`) twice: at `/` with the `public/_headers` headers, and at `/file-to-md/` without them, as GitHub Pages does.
- Every end-to-end test fails on an off-origin request, a CSP violation, a page error, an unexpected dialog, or a payload from a hostile document. A guard spec checks that the guard catches a violation.
- Fixtures in `tests/fixtures/` come from `tests/fixtures/generate.py`. `tests/baseline/` holds the legacy app's output.

CI (`.github/workflows/ci.yml`) runs on pushes to `main` and on pull requests:

- `check`: `npm ci`, `npm audit --omit=dev`, typecheck, lint, unit tests, build.
- `e2e`: installs Chromium, builds, runs Playwright; uploads the report on failure.
- `container`: builds the Docker image, checks `/healthz` and the CSP header.

`pages.yml` runs only when started by hand. It runs `npm run check`, then deploys `dist` to GitHub Pages.

| Target | Headers | Notes |
|---|---|---|
| GitHub Pages | Meta CSP only | No `frame-ancestors`. Needs a manual run. |
| Netlify, Cloudflare Pages | `public/_headers` | Netlify also reads `netlify.toml` |
| Vercel | `vercel.json` | |
| nginx container | `deploy/nginx.conf` | Unprivileged, port 8080, `/healthz`, correct MIME types for `.mjs` and `.wasm` |

nginx drops inherited `add_header` lines in any location that sets its own, so each location includes `security-headers.conf`. Hashed assets are cached for one year; `index.html`, `sw.js` and the manifest are `no-cache`.

## 12. Key decisions

| Decision | Gain | Cost |
|---|---|---|
| Converters on the main thread (pdf.js has a worker) | DOMParser and canvas work directly | A long mammoth or SheetJS call freezes the tab |
| Core returns Blobs | No object URL leaks | The UI needs a URL hook |
| Relative base path | One build for every host | No absolute links |
| Prompted updates | Work in memory is never lost | Visitors may lag a version |
| Precache all app chunks | Full offline use | Several MB stored by the browser |
| `@e965/xlsx`, locked to 0.20.3 | An npm build of SheetJS | Third-party republish |
| pdf.js legacy build, no WebAssembly | Wider support; strict CSP holds | Larger bundle; slower image decoding |

## 13. Limits and risks

- **Memory.** Large files can exhaust a tab, especially on phones. The app warns above 300 MB. Canvas size is capped, and PDF pictures over 40 million pixels are skipped.
- **pdf.js upgrades.** All calls into pdf.js are in `pdf/adapter.ts`. After an upgrade, check that the data folders still reach `dist/pdfjs/<version>/`.
- **Legacy defects.** `tests/baseline/FINDINGS.md` lists defects found in the output of the legacy single-file app, with the outputs it produced. It describes the legacy app, not this one. Limits for users are in the README.
