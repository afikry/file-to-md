# Third-party notices

File to Markdown uses the open-source libraries listed below. The app bundles them, or runs them in the browser. Each licence named here is the one stated in the package's `package.json`. The full licence text for each package is in its `LICENSE` file under `node_modules/` after `npm ci`. Packages marked "not in the browser build" are installed but never sent to visitors.

This list covers the runtime dependencies in `package-lock.json`, including the packages they pull in. Build tools, test tools and linters are not listed, because they are not shipped to visitors. This list was made on 2026-12-29 from `package-lock.json` and each `node_modules/*/package.json`.

## Runtime packages

| Package | Version | Licence | Note |
|---|---|---|---|
| @e965/xlsx | 0.20.3 | Apache-2.0 | SheetJS, spreadsheets |
| @mixmark-io/domino | 2.3.0 | BSD-2-Clause AND MIT | Turndown's parser for Node.js; not in the browser build. Both licences apply |
| @napi-rs/canvas | 1.2.1 | MIT | Optional pdf.js dependency, loaded only on Node.js; not in the browser build |
| @xmldom/xmldom | 0.8.15 | MIT | Used by mammoth |
| argparse | 3.0.5 | PSF-2.0 | Used by mammoth |
| base64-js | 1.5.1 | MIT | |
| core-util-is | 1.0.3 | MIT | |
| dingbat-to-unicode | 1.0.2 | BSD-2-Clause | Used by mammoth |
| dompurify | 3.5.2 | MPL-2.0 OR Apache-2.0 | The app uses it under either licence |
| duck | 0.1.12 | BSD | Used by lop |
| immediate | 3.0.6 | MIT | Used by lie |
| inherits | 2.0.4 | ISC | |
| isarray | 1.0.0 | MIT | |
| jszip | 3.10.2 | MIT OR GPL-3.0-or-later | The app uses it under MIT |
| lie | 3.3.0 | MIT | Used by JSZip |
| lop | 0.4.2 | BSD-2-Clause | Used by mammoth |
| mammoth | 1.13.1 | BSD-2-Clause | Word (.docx) conversion |
| marked | 18.4.5 | MIT | Markdown preview |
| option | 0.2.4 | BSD-2-Clause | Used by lop |
| pako | 1.0.11 | MIT AND Zlib | Used by JSZip; both licences apply |
| pdfjs-dist | 6.5.438 | Apache-2.0 | PDF reading (pdf.js); see the data files below |
| process-nextick-args | 2.0.1 | MIT | |
| react | 19.3.1 | MIT | |
| react-dom | 19.3.1 | MIT | |
| readable-stream | 2.3.8 | MIT | Used by JSZip |
| safe-buffer | 5.1.2 | MIT | |
| scheduler | 0.28.0 | MIT | Used by react-dom |
| setimmediate | 1.0.5 | MIT | Used by JSZip |
| string_decoder | 1.1.1 | MIT | |
| turndown | 7.2.5 | MIT | HTML to Markdown |
| turndown-plugin-gfm | 1.0.2 | MIT | Tables and other GitHub Markdown rules |
| underscore | 1.13.9 | MIT | Used by mammoth and lop |
| util-deprecate | 1.0.2 | MIT | |
| xmlbuilder | 10.1.1 | MIT | Used by mammoth |

## pdf.js data files

The build copies these files from `pdfjs-dist` to `dist/pdfjs/<version>/`. Each group has a licence file, which is copied to the same folder. Where a file's own header differs from the table, the header is the authority.

| Files | Licence | Licence file |
|---|---|---|
| `cmaps/*.bcmap`, character maps for CJK and other scripts | Adobe Systems BSD-style licence | `cmaps/LICENSE` |
| `iccs/CGATS001Compat-v2-micro.icc`, colour profile | CC0 1.0 Universal (public domain dedication) | `iccs/LICENSE` |
| `standard_fonts/Foxit*.pfb`, substitute PostScript fonts | BSD-style (3-clause), PDFium project | `standard_fonts/LICENSE_FOXIT` |
| `standard_fonts/LiberationSans-*.ttf`, substitute fonts | GNU GPL v2 with a font exception, Red Hat. Unmodified copies may be used. Trademark rules apply to modified versions. | `standard_fonts/LICENSE_LIBERATION` |
| `wasm/jbig2.wasm`, `wasm/jbig2_nowasm_fallback.js`, JBIG2 decoder | BSD-style, PDFium Authors; pdf.js wrapper under Apache-2.0 | `wasm/LICENSE_JBIG2`, `wasm/LICENSE_PDFJS_JBIG2` |
| `wasm/openjpeg.wasm`, `wasm/openjpeg_nowasm_fallback.js`, JPEG 2000 decoder | BSD-2-Clause (OpenJPEG); pdf.js wrapper BSD-style (Mozilla Foundation) | `wasm/LICENSE_OPENJPEG`, `wasm/LICENSE_PDFJS_OPENJPEG` |
| `wasm/quickjs-eval.wasm`, `wasm/quickjs-eval.js`, JavaScript engine for PDF scripts | MIT (QuickJS, Fabrice Bellard and Charlie Gordon); pdf.js wrapper MIT | `wasm/LICENSE_QUICKJS`, `wasm/LICENSE_PDFJS_QUICKJS` |
| `wasm/qcms_bg.wasm`, colour management | MIT-style (qcms, Mozilla and Marti Maria); pdf.js wrapper MIT | `wasm/LICENSE_QCMS`, `wasm/LICENSE_PDFJS_QCMS` |

The pdf.js program code itself (`pdfjs-dist`, version 6.5.438) is under Apache-2.0. Its full licence is `node_modules/pdfjs-dist/LICENSE`.

The app sets `useWasm: false` when it opens a PDF, so pdf.js uses the JavaScript fallback files. The `.wasm` files are still copied to the build.
