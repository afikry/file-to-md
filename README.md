# File to Markdown

File to Markdown turns documents into clean Markdown. Open the app, add files, read the result, then copy or download it as a `.md` file or a `.zip` with pictures.

Conversion runs in your browser. Your files are never uploaded.

## Formats

Detection uses the file extension, then checks the first bytes. A file with a wrong extension is still read when its contents are clear.

| Format | Extensions | Text | Pictures |
|---|---|---|---|
| PDF | `.pdf` | Headings, paragraphs, lists, tables, footnotes; headers, footers and page numbers removed | Pictures extracted; drawn charts saved as images; scanned pages kept as page images |
| Word | `.docx` `.docm` `.dotx` `.dotm` | Headings, lists, tables, links, footnotes; table of contents dropped | Pictures extracted; charts become data tables |
| PowerPoint | `.pptx` `.pptm` `.ppsx` `.potx` | One section per slide, bullets, tables, speaker notes | Pictures extracted; charts become data tables |
| Excel, CSV, OpenDocument sheets | `.xlsx` `.xlsm` `.xls` `.xlsb` `.ods` `.fods` `.numbers` `.csv` `.tsv` | One table per sheet (first 2,000 rows) | Pictures extracted; charts become data tables |
| EPUB, HTML | `.epub` `.html` `.htm` `.xhtml` | Chapters or page structure, tables, links | Embedded and inline SVG pictures extracted |
| OpenDocument text and slides, RTF | `.odt` `.ott` `.odp` `.otp` `.rtf` | Headings, paragraphs, lists, tables | Pictures extracted |
| Notebooks, e-mail | `.ipynb` `.eml` | Cells and outputs; headers, body and attachment list | Plot outputs and inline pictures extracted |
| Images | `.png` `.jpg` `.gif` `.webp` `.bmp` `.svg` `.tif` `.heic` and more | Linked from the Markdown | Kept as picture files, compressed if large |
| ZIP | `.zip` | Supported files inside (first 80) | As for each file |
| Old Word and PowerPoint | `.doc` `.ppt` `.wps` | Text only | Save as `.docx` or `.pptx` to keep pictures |
| Text, Markdown, JSON, code | `.txt` `.md` `.json` and about 60 code extensions | Kept as text; code in fenced blocks | None |

Audio and video files are recognised but have no text to convert. Other unknown types produce a short note.

## Privacy

- Files are read, converted and exported in the browser. The app has no server that receives them.
- The app makes no analytics calls and no third-party requests. Every request goes to the site that serves the app.
- Two settings are saved in the browser's local storage: your options (`f2md-opt2`) and your theme (`f2md-theme`). Nothing else is stored.
- Pictures that link to a remote address are not loaded in the preview. The preview shows a labelled placeholder instead.
- The host that serves the app can still see ordinary web requests, such as the IP address that loads the page. It never receives your files.

## Quick start

You need Node.js 22 or newer.

```bash
npm ci
npm run dev
```

Open the address that Vite prints (http://localhost:5173/ by default).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server with hot reload |
| `npm run build` | Production build into `dist/`, with the service worker |
| `npm run preview` | Serves `dist/` locally to check the production build |
| `npm run typecheck` | TypeScript check, no output files |
| `npm run lint` | ESLint, including the import rules between `src/core` and `src/ui` |
| `npm test` | Unit and component tests (Vitest) |
| `npm run test:watch` | Unit tests, rerun on change |
| `npm run test:coverage` | Unit tests with a coverage report |
| `npm run test:e2e` | Browser tests (Playwright) against `dist/`; run `npm run build` first |
| `npm run check` | Typecheck, lint, unit tests and build, in that order |

## Tests

- Unit and component tests sit beside the code as `*.test.ts(x)`, plus `tests/deploy.test.ts`, which checks that every deployment file carries the same Content-Security-Policy as `csp.ts`.
- End-to-end tests are in `tests/e2e/`. They run on Chromium, covering every fixture in `tests/fixtures/`, downloads, keyboard use, accessibility (axe), offline use and both hosting paths. Every test fails on an off-origin request, a Content-Security-Policy violation or a page error.
- The end-to-end server reads `dist/`. Set `E2E_DIST` to test another build folder, and `E2E_PORT` to change the port (default 4317).
- Playwright needs a Chromium browser. Either run `npx playwright install chromium`, or set `PW_CHROMIUM` to the path of an installed Chrome or Chromium:

```bash
PW_CHROMIUM=/usr/bin/google-chrome npm run test:e2e
```

## Project layout

```
src/core/        Conversion, with no React. Converters, PDF, export, preview
src/ui/          React interface. Imports only src/core/index.ts and types.ts
tests/           e2e specs, fixtures (generate.py builds them), baseline outputs
deploy/          nginx configuration for the container
public/          Icons, _headers (security headers), .nojekyll
docs/            ARCHITECTURE.md, DEPLOY.md
.github/workflows/  ci.yml (checks on every push and pull request), pages.yml (manual)
```

## Known limits

- Conversion runs on the page's main thread (only the PDF parser has its own worker). Very large or scanned PDFs can take a long time, freeze the tab while they run, and use much memory, especially on phones. Files over 300 MB show a warning.
- Files are converted one at a time.
- Password-protected files must be unlocked first.
- There is no text recognition (OCR). Scanned pages become page pictures.
- Spreadsheets stop at 2,000 rows per sheet. ZIP files stop at 80 files.
- Old `.doc` and `.ppt` files keep text only.
- The preview shows the first 200,000 characters. The downloads are complete.
- Formats the browser cannot draw (for example TIFF or HEIC) are included in the ZIP, but the preview shows them blank.

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the code is organised and why.
- [docs/DEPLOY.md](docs/DEPLOY.md): how to publish the app on a hosting service, with a custom domain and rollback.
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md): licences of the libraries the app ships.

## Licence

No licence has been chosen yet.
