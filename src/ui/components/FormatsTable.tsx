const ROWS: ReadonlyArray<[string, string, string]> = [
  ['PDF', 'Headings, paragraphs, lists, tables, footnotes; headers, footers and page numbers removed', 'Pictures extracted; drawn charts saved as images; scanned pages kept as page images'],
  ['Word', 'Headings, lists, tables, links, footnotes; table of contents dropped', 'Pictures extracted; charts become data tables'],
  ['PowerPoint', 'One section per slide, bullets, tables, speaker notes', 'Pictures extracted; charts become data tables'],
  ['Excel, CSV, ODS', 'One table per sheet (first 2,000 rows)', 'Pictures extracted; charts become data tables'],
  ['EPUB, HTML', 'Chapters or page structure, tables, links', 'Embedded and inline SVG pictures extracted'],
  ['Images', 'Linked from the Markdown', 'Kept as picture files, compressed if large'],
  ['Notebooks, e-mail', 'Cells and outputs; headers, body and attachment list', 'Plot outputs and inline pictures extracted'],
  ['ODT, ODP, RTF', 'Headings, paragraphs, lists, tables', 'Pictures extracted'],
  ['Text and code', 'Kept as text; code in fenced blocks', 'None'],
  ['ZIP', 'Supported files inside (first 80)', 'As for each file'],
  ['Old .doc and .ppt', 'Text only', 'Save as .docx or .pptx to keep pictures'],
];

export function FormatsTable() {
  return (
    <table className="formats">
      <thead>
        <tr>
          <th scope="col">Format</th>
          <th scope="col">Text</th>
          <th scope="col">Pictures and figures</th>
        </tr>
      </thead>
      <tbody>
        {ROWS.map(([format, text, pictures]) => (
          <tr key={format}>
            <th scope="row">{format}</th>
            <td data-label="Text">{text}</td>
            <td data-label="Pictures">{pictures}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
