# Legacy converter baseline: findings

Captured with `capture-legacy.mjs` against `/home/user/old/file-to-md` in Chromium, with default
settings (pictures as separate files, compress on, PDF vector charts on, page markers off). The
Claude options need `window.claude`, so OCR, picture description and "read every page" are **not**
covered. Neither are the other picture modes, page markers, or the copy and download buttons.

`<fixture>.md` and `baseline.json` record what the legacy app does, defects included. A rewrite that
fixes a defect should update that expected file deliberately, not match it.

## Defects to fix

### Security

| # | Fixture | Wrong output |
|---|---------|--------------|
| S1 | `hostile.html` | Escaped source text `&lt;script&gt;alert("x")&lt;/script&gt; ... &lt;img src=x onerror=...&gt;` comes out as live raw HTML in the `.md`. Any renderer without a sanitiser would run it. In the app's own preview (DOMPurify) the sentence renders as just "Literal text:" plus a broken image. |
| S2 | `hostile.html`, `logo.svg` | Extracted `hostile-01.svg` still contains `<script>` and `onclick=`; `logo-01.svg` still contains `<script>`. Both go into the .zip unchanged. |
| S3 | `orders.xlsx`, `orders.ods` | Cell text `<b>not bold</b> *not italic*` is emitted unescaped, so it renders as formatting. Same cause as S1 (no inline or HTML escaping). |

### Data loss or corruption

| # | Fixture | Wrong output |
|---|---------|--------------|
| D1 | `stock.csv`, `stock.tsv` | `2025-03-04` -> `3/4/25`; `1/2` -> `1/2/01`; `3-4` -> `3/4/01`; literal `=1+1` -> empty cell. Leading spaces of `  padded` trimmed. |
| D2 | `settings.json`, `bundle.zip` | `12345678901234567890` -> `12345678901234567000`; `1.50` -> `1.5`; duplicate key `"dup":1` dropped. |
| D3 | `inventory_tool.py` | Code inside the fence is altered: `"**** stock ****"` -> `" stock "`, and two blank lines collapse to one (the global `tidy()` pass). |
| D4 | `notes-unicode.txt` | Zero-width joiner stripped, so the farmer emoji splits into two emoji. |
| D5 | `bundle.zip` | `docs/handbook.docx` loses its title line "Cellar Handbook": the ZIP converter deletes any leading `# ` heading of each entry. |
| D6 | `handbook-legacy.doc` | Every table cell is missing (only "Agent" survives) and "safety leaflet" is gone. Field code `HYPERLINK "https://example.org/safety"` and style name "Default Paragraph Font" leak into the text. All the missing text is in the file. |
| D7 | `briefing-legacy.ppt` | Dozens of lines of master placeholder text ("Click to edit Master title style"). Slide titles "Harvest plan", "Prices", "The shop" and the whole price table are missing; no slide boundaries. |
| D8 | `handbook.odt` | Footnote and its text dropped; bold, italic and the link URL lost; numbered list becomes bullets; picture alt text "The press house" -> "Image 1". |
| D9 | `handbook.rtf` | Footnote text dropped (`{\*\footnote}` is skipped); link URL, headings, bold and italic lost; table has no `---` row so it is not a Markdown table; nested list is flattened into separate paragraphs. |
| D10 | `handbook.rtf` | `handbook-01.png` is **corrupt**: 4 stray bytes (hex letters taken from the `{\*\picprop}` alt-text group) precede the PNG signature, so `dims` is null and it cannot be decoded. |
| D11 | `orders.ods` | The "Bottles filled" chart is silently dropped (the `.xlsx` twin gets a data table). |
| D12 | `briefing.odp` | Chart is saved as `briefing-02.bin` (a LibreOffice metafile, no MIME type) and linked as an image, so it is a broken picture with no data. |

### Structure and fidelity

| # | Fixture | Wrong output |
|---|---------|--------------|
| F1 | `report.pdf` | On a 2-page PDF the running header "Brindlewood Cider Cooperative - Annual Review 2025" and footer "Internal draft, not for circulation" stay in the body twice (removal needs 3 or more pages). Page numbers are removed. |
| F2 | `report-footer-first.pdf` | Same visual page as `report.pdf`, footer written earlier in the content stream: the picture and table jump above the title, the page 2 chart lands before "## Sales", and the figure captions are orphaned. Order follows the stream, not the layout. |
| F3 | `briefing.odp` | Each title appears twice (`## Slide 2: Harvest plan` then `Harvest plan`); speaker notes are plain body text; `<number>` placeholder leaks; blank lines split the nested list; picture alt text lost. |
| F4 | `orchard-year.epub` | `# A Small Orchard Year` twice (metadata title plus title page). Footnote becomes `Graft in March.1` with an unlinked `1. Seal each graft with wax.` in its own section. |
| F5 | `delivery.eml` | RFC 2231 attachment name not decoded: `utf-8''d%C3%A9p%C3%B4t-note.pdf` instead of `dépôt-note.pdf`. |
| F6 | `bundle.zip` | `protected.pdf` entry says `Could not convert this file: No password given`, and `broken/corrupt.docx` shows the raw zip error, not the friendly messages used for single files. `empty.txt` is a bare heading with no explanation. |
| F7 | `readings.ipynb` | A `text/html` table output is replaced by its `text/plain` dump. |

### Minor (decide, do not assume)

- `handbook.docx`: footnote id is `[^21]` rather than `[^1]`; table column alignment is lost; the caption repeats as a plain paragraph under the image.
- `bundle.zip`: an entry's own headings sit at the same level as the `# path` heading that names it.
- `hostile.html`: nav links "Home Tickets" are kept; the relative link "Relative leaflet" becomes plain text.
- `orchard-year.epub`: the internal link to "Spring" becomes plain text.

## Behaviour to preserve

- Friendly errors with `status: "error"` and empty `md` for `empty.txt`, `corrupt.docx` and `protected.pdf`. A bad file inside a ZIP does not fail the archive.
- Hostile HTML: no script, event handler, `javascript:` URL (any case), iframe or form control reaches the Markdown **text**. No fixture set `window.__pwned`, opened a dialog, or made an external request, and the preview DOM had no script, handler or `javascript:` attribute. (S1 and S2 are the gaps.)
- Missing image becomes `[Image: Broken map]`; data-URI and `cid:` pictures are extracted and linked.
- Pictures named `<slug>-NN.ext` under `images/`, with source alt text where the format supplies it. Large `orchard-map.png` (2000x1100) is resized to 1600x880 and re-encoded as JPEG.
- `report.pdf` (natural stream order): heading levels, joined paragraph lines, bullets, ruled table as a Markdown table, embedded picture extracted, vector chart rasterised with its value and axis labels, page numbers removed.
- `report-4pages.pdf`: running header, footer and page numbers all removed.
- `two-column.pdf`: left column read fully before the right.
- `scanned.pdf`: page kept as an image with an explanatory note.
- DOCX: headings, nested ordered and bullet lists, table, link, bold and italic, footnote, picture.
- PPTX: `## Slide N: Title`, bullet levels, speaker notes as a block quote, table with `\|` escaping, picture alt text, chart as a data table.
- XLSX: one `##` section per sheet, displayed number and date formats (`£1,234.50`, `25.0%`, `00017`), `|` escaped, newline as `<br>`, chart as a data table.
- CSV and TSV: leading zeros, 17-digit ids, `1,200`, quotes and non-ASCII survive.
- `.py`: fence grows to four backticks when the content contains three.
- EML: encoded-word subject, quoted-printable UTF-8, HTML part preferred over plain text, attachments listed with type and size.
- IPYNB: markdown cells as is, fenced code and outputs, ANSI codes stripped, image output extracted.
- Legacy `.doc` and `.ppt` carry a note saying only text is extracted.
