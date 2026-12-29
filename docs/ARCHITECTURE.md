# Architecture

File to Markdown is a static, fully client-side web app. Files are read, converted and exported in the browser. There is no backend, account, analytics or third-party request.

Stack: React 19, TypeScript strict, Vite, plain CSS, Vitest, Playwright, ESLint, vite-plugin-pwa, npm, Node 22. No router, state library or monorepo. "Legacy" means the single-file app this project replaces; names in parentheses are its functions.

## 1. Boundaries

1. `src/core` never imports React or `src/ui`. It may use DOMParser, canvas and Blob.
2. `src/ui` imports only `src/core/index.ts` and `src/core/types.ts`. ESLint `no-restricted-imports` enforces both rules.
3. `src/core/types.ts` is the contract.
4. Core returns Blobs, never object URLs. UI owns every object URL.
5. Heavy libraries are reached only through `core/libs.ts` (memoised dynamic imports).

## 2. Module tree

```
index.html                 Shell, meta tags, noscript, #root. No inline script or style.
vite.config.ts             base './', React, PWA, build-only CSP meta injection, pdf.js asset copy
csp.ts                     Single source of the CSP string
public/                    icons, .nojekyll, _headers
deploy/nginx.conf          Container server config
Dockerfile                 Node 22 build stage, unprivileged nginx runtime stage
vercel.json, netlify.toml  Build command, output directory, headers
.github/workflows/         ci.yml (all checks), pages.yml (manual deploy)

src/core/
  index.ts          Public API (section 3)
  types.ts          Shared contracts
  convert.ts        convertFile: read, dispatch, optimise, normalise errors (convert, processFile)
  detect.ts         Extension map and signature sniffing (T, extOf, sniff)
  formats.ts        MIME, EXT_OF, VIEW, CODE as Maps or null-prototype objects
  context.ts        createContext, createAssetStore, uniqueBaseName, rethrowIfAborted (Assets, chk)
  errors.ts         toConversionError (friendly)
  libs.ts           One memoised dynamic import per library; clears on failure (need)
  text.ts           decodeText, tdec, b64bytes, dataBlob, blobUrl, stem, slug, kb, natural, cleanAlt
  xml.ts            xml, tag, tags, lnm
  zip.ts            openZip, budgeted reads, preflight, resolvePath, zblob, rels, coreTitle
  markdown.ts       mdTable, fence, fence-aware tidy, escaping, scopeFootnotes
  html.ts           htmlToMd, prepNotes, prepMedia, tdSvc, tableMd, liRule
  ooxml.ts          chartMd, zipExtras
  images.ts         cblob, optimize, canvas size cap, SVG cleaning
  export.ts         exportMd, stripPics, embedded, outSize, word count, ZIP building
  preview.ts        marked + DOMPurify
  converters/       docx, pptx, sheet, epub, odf, rtf, ipynb, eml, zip, legacy, simple
  pdf/
    index.ts        convPDF: orchestration, cleanup, page loop, paragraph joining
    adapter.ts      The only file that touches pdf.js operator lists and objects
    geometry.ts     bbox, area, overlap, inBox, regions
    lines.ts        toLines, finishLine
    layout.ts       bodySize, headerFooter, isHead, headLevels, buildBlocks
    tables.ts       pdfTable, gridOf, detectTables
    figures.ts      addFig, placement of figures and tables among blocks

src/ui/
  main.tsx, App.tsx, styles.css, sample.ts
  state/            filesReducer, useConverter, useSettings, useAssetUrls, useToast
  components/       TopBar, DropZone, SettingsPanel, FileQueue, OutputPanel, StatsBar, NotesList,
                    Preview, SourceEditor, Gallery, FormatsTable, Footer, Toast, UpdateBanner
  lib/download.ts   Anchor download, clipboard copy with fallback

tests/fixtures/     Small generated files and the script that builds them
tests/baseline/     What the legacy app produced for them, with a list of known defects
tests/e2e/          Playwright specs
```

Unit tests sit beside their source as `*.test.ts(x)`. All claude.ai-only features of the legacy app are removed.

## 3. Public core API

`src/core/index.ts` re-exports `types.ts` and exactly these functions:

```ts
convertFile(file: File, options: ConvertOptions, request: ConvertRequest): Promise<ConversionResult>
exportMarkdown(markdown: string, assets: readonly Asset[], mode: PictureMode): Promise<string>
buildZip(entries: readonly ExportEntry[], mode: PictureMode): Promise<Blob>
renderPreview(markdown: string, urls: ReadonlyMap<string, string>, mode: PictureMode): Promise<SanitizedHtml>
measureOutput(markdown: string, assets: readonly Asset[], mode: PictureMode): OutputSize
countWords(markdown: string): number
uniqueBaseName(fileName: string, taken: ReadonlySet<string>): string
formatBytes(bytes: number): string
isViewable(ext: string): boolean
toConversionError(error: unknown, ext: string): ConversionError
```

- `convertFile` rejects only with `ConversionError`. A stop has code `aborted`.
- `exportMarkdown`: `files` returns the text unchanged, `embed` inlines data URIs, `none` strips pictures.
- `buildZip`: `none` writes only `.md` files; `files` and `embed` write `.md` plus `images/`.
- `renderPreview` takes a map from `Asset.name` to object URL. If it rejects, the UI shows plain text.
- `uniqueBaseName` is the legacy `slug` plus a `-2`, `-3` suffix.
- The UI names ZIPs `<base>-markdown.zip` for one file and `markdown-files.zip` for several.

## 4. Data flow

```
drop / paste / pick
  -> useConverter.add: FileRecord 'queued', unique base name
  -> runner takes the first queued record, snapshots settings
  -> convertFile: read -> detect -> converter(source, ctx) -> tidy -> optimise pictures -> result
  -> reducer: 'done' | 'error' | 'stopped'
  -> selected file: useAssetUrls -> renderPreview -> Preview
  -> copy / exportMarkdown / buildZip -> download
```

- One file converts at a time, to bound memory.
- A converter owns `source.buffer`; pdf.js may transfer it. The UI keeps the `File`, so retry re-reads it.
- ZIP entries go through `ctx.convertNested`, which applies depth, tidy and footnote scoping.
- `tidy` skips fenced code. `.md` and `.txt` input gets newline normalisation only.
- Page, slide, sheet, chapter and picture loops yield to the event loop between units.

## 5. State model

```
queued -> working -> done | error | stopped
queued -> stopped                    (Stop)
done | error | stopped -> queued     (Convert again / Try again)
```

- `FileRecord` is a union on `status`. `useConverter` holds a reducer and one runner ref; `App` passes props down.
- `markdown` on a done record is the editable text. "Convert again" discards edits, so ask first if it differs.
- Progress dispatches are limited to one per animation frame.
- A working file cannot be removed.
- The sample loads first and is removed when the first real file is added.
- Settings use the legacy key `f2md-opt2`. Each field is validated and unknown ones ignored.
- Changing `pics` updates preview, sizes and exports at once. Other settings apply to the next conversion.

## 6. Errors, cancellation, object URLs

**Errors.** Converters throw `ConversionError` where they know the cause. `convertFile` maps the rest. `message` is safe to show; the original is in `cause`. Optional extras may fail with a note, but any catch block first calls `rethrowIfAborted`.

**Cancellation.** Each run has its own AbortController. Stop aborts it, marks queued files stopped and installs a new controller at once, so files added afterwards run normally. The runner waits for `convertFile` to settle before the next file. Converters check the signal between units; PDF also cancels rendering. mammoth and SheetJS cannot be interrupted mid-call, so the label shows "Stopping".

**Object URLs.** `useAssetUrls` creates URLs for the selected record and revokes them in effect cleanup. Download URLs are revoked after a short delay.

**PDF cleanup.** `pdf/index.ts` cleans up every page and destroys the loading task in `finally`.

## 7. Security

```
default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:;
font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self';
object-src 'none'; base-uri 'none'; form-action 'none'
```

- The CSP ships as a meta tag (GitHub Pages has no custom headers), injected only at build, and as a header elsewhere, with `frame-ancestors 'none'` added. A test asserts every deployment file matches `csp.ts`.
- Other headers: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, a restrictive `Permissions-Policy`.
- Input HTML is parsed with DOMParser only and never attached to the live document.
- `renderPreview` is the only producer of `SanitizedHtml`; `Preview` is the only user of `dangerouslySetInnerHTML`.
- DOMPurify forbids `style`, `form`, `iframe` and similar tags plus the `style` attribute, and prefixes `id` and `name`. Links get `target=_blank` and `rel="noopener noreferrer"`; `data:` and `blob:` are allowed on images only.
- Remote pictures stay in the Markdown, but the preview shows a labelled placeholder, which stops tracking pixels.
- Text taken from documents is escaped so `<`, `*` and similar characters cannot become live HTML or formatting. Extracted SVGs lose scripts and event handlers.
- Numbers read from files are capped before use as lengths (chart index, repeat counts, colspan, sheet range).

Archive limits (constants in `zip.ts`), counted while streaming because declared sizes can lie. DOCX, XLSX and ODS get a streaming preflight because mammoth and SheetJS unzip internally.

| Limit | Value |
|---|---|
| Inflated bytes per top-level file, nested included | 1 GiB |
| Inflated bytes per entry | 512 MiB |
| Entries per archive | 10,000 |
| Nested archive depth | 3 |
| Files converted per archive | 80 |

## 8. PWA

- `registerType: 'prompt'`: an automatic reload would destroy results held in memory. `UpdateBanner` offers "Reload" and "Later".
- All JS chunks are precached, including the pdf.js worker, so every format works offline.
- pdf.js CMaps, fonts and decoder fallbacks are cached on first use, under a versioned path.
- The legacy cache `f2md-v3` is deleted at startup.

## 9. Testing and deployment

| Layer | Tool | Covers |
|---|---|---|
| Unit | Vitest, jsdom | Markdown, text, detection, errors, reducer, converters that need no canvas |
| Component | Vitest, Testing Library | Queue, settings, tabs, keyboard use, error states |
| End to end | Playwright on the production build | Every fixture, canvas, pdf.js worker, downloads, CSP, offline, subpath, axe |

E2E fails on any script CSP violation or off-origin request. `base: './'` makes one `dist/` work at any path.

| Target | Headers | Notes |
|---|---|---|
| GitHub Pages | Meta CSP only | `.nojekyll`; no `frame-ancestors` |
| Netlify, Cloudflare Pages | `_headers` | |
| Vercel | `vercel.json` | |
| nginx container | `nginx.conf` | Unprivileged, port 8080, correct MIME for `.mjs` and `.wasm` |

Hashed assets are immutable for one year; `index.html`, `sw.js` and the manifest are `no-cache`. In nginx, an `add_header` inside a `location` drops inherited headers, so each location includes them.

## 10. Legacy bugs not ported

Observed defects are in `tests/baseline/FINDINGS.md`. Found by reading the code:

- `tidy` edits code: `[^a-z]` becomes `<sup>`, lone `#` lines vanish. It strips U+200C and U+200D, breaking Persian, Indic text and emoji.
- PDF pages under 25 characters lose their text. Keep the text; add the page image only when there is paint.
- PDF footnotes are de-duplicated by number, so restarted numbering loses notes. Footnote ids collide between files in a ZIP.
- PDF picture de-duplication samples about 64 values, so different pictures can be dropped. Hash all pixels.
- EPUB XHTML is parsed as HTML, where `<title/>` or `<script/>` swallows the chapter.
- `rowspan` and ODF `number-columns-repeated` are ignored, so columns shift.
- RTF ignores `\ansicpg`.
- EML: adjacent encoded words keep a stray space; RFC 2231 file names are not decoded.
- `.doc` or `.ppt` files that are really RTF or HTML go to the binary scraper.
- Very long sheets overflow `Math.max(...rows)`. An empty table crashes `mdTable`. A malformed `%` in an EPUB href fails the book.
- Any password error says "This PDF".
- `Dockerfile` inside a ZIP folder is not recognised; extension lookup hits `Object.prototype` names.
- A file added after Stop is stopped too. A stop inside the last ZIP entry is reported as done.
- A failed PDF never destroys its document. One file can mix two settings.
- Page-wide drag handlers block dragging text into the editor.

Kept on purpose: relative links reduced to their text, first occurrence only for repeated PDF pictures, the 2,000-row and 80-file limits, ZIP export ignoring `embed`.

## 11. Key decisions

| Decision | Gain | Cost |
|---|---|---|
| Converters on the main thread | DOMParser and canvas work; simple | Long mammoth or SheetJS calls freeze the UI |
| Reducer and one hook | Small and testable | Some prop passing |
| Core returns Blobs | No URL leaks; easy tests | UI needs a URL hook |
| Relative base | One build for every host | No nested routes |
| Prompted updates | Never loses work | Users may lag a version |
| Precache all chunks | Full offline; no stale chunks | A few MB after first load |
| `@e965/xlsx` 0.20.3 | Installs from npm; fixes known advisories | Third-party republish; pinned |
| pdf.js legacy build | Wider browser support | Larger chunk |

## 12. Risks

- **pdf.js 3 to 6**: `constructPath` arguments and bounds order changed, images may arrive as `ImageBitmap`, and `render` takes `canvas`. Isolated in `pdf/adapter.ts`. CMaps, fonts and decoder files must be copied to `dist`.
- **pdf.js and CSP**: some image decoders use WebAssembly. `useWasm: false` with the shipped JS fallback avoids `'wasm-unsafe-eval'`.
- **Memory**: large files can exhaust a tab, especially on phones. Keep the 300 MB warning, cap canvas area, convert one file at a time.
