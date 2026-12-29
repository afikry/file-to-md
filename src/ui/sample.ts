/** The document shown on first visit, converted like any other file. */
const SAMPLE = `<!DOCTYPE html>
<html>
<head>
<title>Field trial notes</title>
</head>
<body>
<h1>Field trial notes</h1>
<p>This sample shows how a document with <strong>headings</strong>, a list, a table and a <em>figure</em> comes out as Markdown. Drop your own file to replace it.</p>
<h2>What we tested</h2>
<ul>
<li>Three pump settings over four weeks</li>
<li>Daily readings at 06:00 and 18:00</li>
<li>One unplanned stop in week 3</li>
</ul>
<h2>Results</h2>
<table>
<tr>
<th>Week</th>
<th>Setting</th>
<th>Output (m³/h)</th>
</tr>
<tr>
<td>1</td>
<td>Low</td>
<td>42</td>
</tr>
<tr>
<td>2</td>
<td>Medium</td>
<td>57</td>
</tr>
<tr>
<td>3</td>
<td>Medium</td>
<td>49</td>
</tr>
<tr>
<td>4</td>
<td>High</td>
<td>66</td>
</tr>
</table>
<figure>
<svg xmlns="http://www.w3.org/2000/svg" width="420" height="200" viewBox="0 0 420 200" aria-label="Bar chart of weekly output">
<rect width="420" height="200" fill="#fff"/>
<g fill="#2e6f8e">
<rect x="40" y="96" width="60" height="84"/>
<rect x="130" y="66" width="60" height="114"/>
<rect x="220" y="82" width="60" height="98"/>
</g>
<rect x="310" y="48" width="60" height="132" fill="#e3120b"/>
<g font-family="sans-serif" font-size="13" fill="#121212" text-anchor="middle">
<text x="70" y="196">Week 1</text>
<text x="160" y="196">Week 2</text>
<text x="250" y="196">Week 3</text>
<text x="340" y="196">Week 4</text>
<text x="70" y="90">42</text>
<text x="160" y="60">57</text>
<text x="250" y="76">49</text>
<text x="340" y="42">66</text>
</g>
<line x1="30" y1="180" x2="400" y2="180" stroke="#121212"/>
</svg>
<figcaption>Figure 1. Weekly output by setting.</figcaption>
</figure>
<h2>Next step</h2>
<p>Repeat week 4 at the high setting before choosing it. See <a href="https://commonmark.org/help/">Markdown basics</a> for the syntax used here.</p>
</body>
</html>`;

export function makeSampleFile(): File {
  return new File([SAMPLE], 'field-trial-notes.html', { type: 'text/html' });
}
