#!/usr/bin/env python3
"""Regenerate the converter regression fixtures next to this script.

All names and data are invented. Needs python-docx (unused directly, pandoc builds
the DOCX), python-pptx, openpyxl, reportlab, Pillow, plus libreoffice and pandoc.

    python3 tests/fixtures/generate.py

Office and PDF files carry timestamps, so bytes differ between runs; the content
does not. Re-capture the baseline after regenerating.
"""
import base64
import csv
import io
import json
import random
import shutil
import subprocess
import tempfile
import zipfile
from datetime import date
from email.header import Header
from email.message import EmailMessage
from pathlib import Path

from openpyxl import Workbook
from openpyxl.chart import BarChart, Reference
from PIL import Image, ImageDraw, ImageFont
from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE
from pptx.util import Inches
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

OUT = Path(__file__).resolve().parent
TMP = Path(tempfile.mkdtemp(prefix="f2md-fixtures-"))
random.seed(7)
W, H = A4
ORG = "Brindlewood Cider Cooperative"


def font(size):
    for p in ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
              "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"):
        if Path(p).exists():
            return ImageFont.truetype(p, size)
    return ImageFont.load_default(size)


def picture(path, size=(360, 220), label="Press house"):
    im = Image.new("RGB", size, (214, 232, 240))
    d = ImageDraw.Draw(im)
    w, h = size
    d.rectangle([0, h * 0.65, w, h], fill=(120, 160, 90))
    d.rectangle([w * 0.25, h * 0.35, w * 0.7, h * 0.75], fill=(160, 70, 50))
    d.polygon([(w * 0.22, h * 0.35), (w * 0.475, h * 0.12), (w * 0.73, h * 0.35)], fill=(80, 50, 40))
    d.ellipse([w * 0.8, h * 0.08, w * 0.92, h * 0.26], fill=(240, 190, 60))
    d.text((10, h - 26), label, fill=(20, 20, 20), font=font(16))
    im.save(path)
    return path


def office(src, fmt):
    """Convert with LibreOffice into TMP and return the result path."""
    profile = (TMP / "lo-profile").as_uri()
    subprocess.run(["libreoffice", f"-env:UserInstallation={profile}", "--headless",
                    "--convert-to", fmt, "--outdir", str(TMP), str(src)],
                   check=True, capture_output=True, timeout=180)
    result = TMP / f"{Path(src).stem}.{fmt.split(':')[0]}"
    if not result.exists():
        raise RuntimeError(f"LibreOffice produced no {result.name}")
    return result


# ---------- PDF ----------
def header(c):
    c.setFont("Helvetica", 8)
    c.drawString(56, H - 36, f"{ORG} - Annual Review 2025")


def footer(c, page, total):
    c.setFont("Helvetica", 8)
    c.drawString(56, 30, "Internal draft, not for circulation")
    c.drawRightString(W - 56, 30, f"Page {page} of {total}")


def chrome(c, page, total):
    header(c)
    footer(c, page, total)


def text(c, x, y, lines, size=10, lead=14, fontname="Helvetica"):
    c.setFont(fontname, size)
    for line in lines:
        c.drawString(x, y, line)
        y -= lead
    return y


def ruled_table(c, x, y, rows, widths, rh=18):
    total = sum(widths)
    c.setStrokeColor(colors.black)
    c.setLineWidth(0.6)
    for i in range(len(rows) + 1):
        c.line(x, y - i * rh, x + total, y - i * rh)
    cx = x
    for w in [0] + widths:
        cx += w
        c.line(cx, y, cx, y - len(rows) * rh)
    for i, row in enumerate(rows):
        cx = x
        c.setFont("Helvetica-Bold" if i == 0 else "Helvetica", 9)
        for cell, w in zip(row, widths):
            c.drawString(cx + 5, y - i * rh - 12, cell)
            cx += w
    return y - len(rows) * rh


def bar_chart(c, x, y):
    c.setStrokeColor(colors.black)
    c.line(x, y, x + 320, y)
    c.line(x, y, x, y + 130)
    for i, (label, val) in enumerate([("2022", 41), ("2023", 55), ("2024", 48), ("2025", 67)]):
        bx = x + 25 + i * 75
        c.setFillColor(colors.HexColor("#2e6f8e"))
        c.rect(bx, y, 40, val * 1.7, fill=1, stroke=0)
        c.setFillColor(colors.black)
        c.setFont("Helvetica", 8)
        c.drawCentredString(bx + 20, y - 11, label)
        c.drawCentredString(bx + 20, y + val * 1.7 + 4, str(val))


def pdf_report(name="report.pdf", footer_first=False):
    """footer_first writes each footer into the content stream before the body."""
    pic = picture(TMP / "press.png")
    c = canvas.Canvas(str(OUT / name), pagesize=A4)

    def start(page):
        header(c)
        if footer_first:
            footer(c, page, 2)

    def end(page):
        if not footer_first:
            footer(c, page, 2)

    start(1)
    y = text(c, 56, H - 80, ["Annual Review 2025"], 22, 34, "Helvetica-Bold")
    y = text(c, 56, y, ["Harvest summary"], 15, 22, "Helvetica-Bold")
    y = text(c, 56, y, [
        "The cooperative pressed fruit from fourteen member orchards this season. Yields",
        "recovered after the late frost of the previous spring, and the new belt press cut",
        "the time between picking and pressing by almost a full day."])
    y = text(c, 56, y - 12, ["Priorities for next year"], 15, 22, "Helvetica-Bold")
    y = text(c, 66, y, ["\u2022 Replace the cold store compressor before August",
                        "\u2022 Recruit two seasonal press operators",
                        "\u2022 Trial a lighter bottle for the still cider range"])
    y = text(c, 56, y - 12, ["Output by variety"], 15, 22, "Helvetica-Bold")
    y = ruled_table(c, 56, y + 6, [["Variety", "Tonnes", "Litres", "Grade"],
                                   ["Dabinett", "38.5", "25,400", "A"],
                                   ["Kingston Black", "12.0", "7,900", "A"],
                                   ["Yarlington Mill", "21.3", "13,800", "B"]],
                    [150, 80, 90, 60])
    c.drawImage(ImageReader(str(pic)), 56, y - 180, 260, 159)
    text(c, 56, y - 196, ["Figure 1. The press house after refurbishment."], 9)
    end(1)
    c.showPage()
    start(2)
    y = text(c, 56, H - 80, ["Sales"], 15, 22, "Helvetica-Bold")
    y = text(c, 56, y, [
        "Direct sales grew while wholesale stayed level. The chart shows cases sold, in",
        "hundreds, for the last four years."])
    bar_chart(c, 70, y - 170)
    text(c, 56, y - 200, ["Figure 2. Cases sold per year (hundreds)."], 9)
    y = text(c, 56, y - 232, ["Outlook"], 15, 22, "Helvetica-Bold")
    text(c, 56, y, ["The board expects a similar crop next autumn and will keep prices unchanged."])
    end(2)
    c.save()


def pdf_stream_order():
    pdf_report("report-footer-first.pdf", footer_first=True)


def pdf_four_pages():
    c = canvas.Canvas(str(OUT / "report-4pages.pdf"), pagesize=A4)
    topics = ["Orchard notes", "Cellar notes", "Bottling notes", "Delivery notes"]
    for i, topic in enumerate(topics, 1):
        chrome(c, i, 4)
        y = text(c, 56, H - 80, [topic], 15, 22, "Helvetica-Bold")
        text(c, 56, y, [f"These are the {topic.lower()} for the quarter. Nothing unusual was reported,",
                        "and the follow-up actions from the last meeting have all been closed."])
        c.showPage()
    c.save()


def pdf_two_column():
    c = canvas.Canvas(str(OUT / "two-column.pdf"), pagesize=A4)
    text(c, 56, H - 70, ["Members' Newsletter"], 18, 30, "Helvetica-Bold")
    left = ["LEFT-1 The spring meeting agreed to", "LEFT-2 plant a shared nursery on the",
            "LEFT-3 south field. Members will each", "LEFT-4 look after one row of young",
            "LEFT-5 trees and report on them in", "LEFT-6 October. Stakes and guards are",
            "LEFT-7 supplied by the cooperative."]
    right = ["RIGHT-1 Bottle deposits rise next", "RIGHT-2 month. Crates returned clean",
             "RIGHT-3 earn the full refund, while", "RIGHT-4 damaged ones earn half. The",
             "RIGHT-5 depot opens on Friday", "RIGHT-6 afternoons and the first",
             "RIGHT-7 Saturday of each month."]
    text(c, 56, H - 110, ["Nursery plan"], 13, 20, "Helvetica-Bold")
    text(c, 56, H - 132, left)
    text(c, 320, H - 110, ["Bottle returns"], 13, 20, "Helvetica-Bold")
    text(c, 320, H - 132, right)
    c.save()


def pdf_scanned():
    im = Image.new("L", (1000, 1414), 245)
    d = ImageDraw.Draw(im)
    d.text((90, 100), "Delivery note 0457", fill=20, font=font(46))
    for i, line in enumerate(["Received in good order:", "24 cases still cider",
                              "12 cases sparkling perry", "Signed at the depot on Friday"]):
        d.text((90, 210 + i * 52), line, fill=30, font=font(30))
    im = im.rotate(0.6, fillcolor=245)
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=80)
    buf.seek(0)
    c = canvas.Canvas(str(OUT / "scanned.pdf"), pagesize=A4)
    c.drawImage(ImageReader(buf), 0, 0, W, H)
    c.save()


def pdf_protected():
    c = canvas.Canvas(str(OUT / "protected.pdf"), pagesize=A4, encrypt="fixture-password")
    text(c, 56, H - 80, ["This text is only readable with the password."])
    c.save()


# ---------- word processor ----------
DOC_MD = """---
title: Cellar Handbook
---

# Cleaning the press

Rinse the press **immediately** after use. Read the [safety leaflet](https://example.org/safety)
before *any* maintenance.[^lock]

## Daily checklist

1. Isolate the power
    - Switch off at the wall
    - Hang the red tag
        - Initial the tag
2. Remove the cloths
3. Flush with cold water

## Cleaning agents

| Agent | Strength | Contact time |
|-------|---------:|:------------:|
| Citric acid | 2% | 10 min |
| Peracetic acid | 0.15% | 5 min |

![The press house](press.png){width=3in}

### Notes

Store chemicals apart from fruit. Use pipes | and *asterisks* with care: 2 * 3 * 4.

[^lock]: Lock-off keys are held by the duty manager.
"""


def word_files():
    picture(TMP / "press.png")
    (TMP / "handbook.md").write_text(DOC_MD, encoding="utf-8")
    run = lambda *a: subprocess.run(["pandoc", "handbook.md", *a], cwd=TMP, check=True)
    run("-o", "handbook.docx")
    run("-o", "handbook.odt")
    shutil.copy(TMP / "handbook.docx", OUT / "handbook.docx")
    shutil.copy(TMP / "handbook.odt", OUT / "handbook.odt")
    shutil.copy(office(TMP / "handbook.docx", "rtf"), OUT / "handbook.rtf")
    shutil.copy(office(TMP / "handbook.docx", "doc"), OUT / "handbook-legacy.doc")

    chapters = """---
title: A Small Orchard Year
author: A. Fictional
lang: en
---

# Winter

Prune while the trees are dormant. See [Spring](#spring) for grafting.

![A winter view](press.png)

# Spring

Graft in March.[^wax]

| Task | Month |
|------|-------|
| Grafting | March |
| Thinning | June |

[^wax]: Seal each graft with wax.
"""
    (TMP / "book.md").write_text(chapters, encoding="utf-8")
    subprocess.run(["pandoc", "book.md", "-o", str(OUT / "orchard-year.epub")], cwd=TMP, check=True)


# ---------- slides ----------
def slides():
    pic = picture(TMP / "slide.png", (180, 110), "Orchard shop")
    p = Presentation()
    p.core_properties.title = "Season Briefing"
    s = p.slides.add_slide(p.slide_layouts[0])
    s.shapes.title.text = "Season Briefing"
    s.placeholders[1].text = "Member meeting, autumn"

    s = p.slides.add_slide(p.slide_layouts[1])
    s.shapes.title.text = "Harvest plan"
    tf = s.placeholders[1].text_frame
    tf.text = "Start with early varieties"
    for t, lvl in [("Check sugar levels daily", 1), ("Record every load", 2), ("Finish by November", 0)]:
        para = tf.add_paragraph()
        para.text, para.level = t, lvl
    r = tf.add_paragraph().add_run()
    r.text = "Read the picking guide"
    r.hyperlink.address = "https://example.org/picking"
    s.notes_slide.notes_text_frame.text = "Remind members about ladder safety.\nHand out the rota."

    s = p.slides.add_slide(p.slide_layouts[5])
    s.shapes.title.text = "Prices"
    data = [["Product", "Old", "New"], ["Still 75cl", "4.50", "4.80"], ["Perry | dry", "5.00", "5.20"]]
    t = s.shapes.add_table(3, 3, Inches(1), Inches(2), Inches(8), Inches(1.5)).table
    for i, row in enumerate(data):
        for j, v in enumerate(row):
            t.cell(i, j).text = v

    s = p.slides.add_slide(p.slide_layouts[5])
    s.shapes.title.text = "The shop"
    s.shapes.add_picture(str(pic), Inches(2), Inches(2), Inches(5)) \
        ._element.nvPicPr.cNvPr.set("descr", "Front of the orchard shop")

    # The legacy .ppt is made before the chart: its rendered preview alone exceeds 200 KB.
    p.save(TMP / "briefing-legacy.pptx")
    s = p.slides.add_slide(p.slide_layouts[5])
    s.shapes.title.text = "Cases sold"
    cd = CategoryChartData()
    cd.categories = ["2023", "2024", "2025"]
    cd.add_series("Direct", (31, 36, 44))
    cd.add_series("Wholesale", (24, 22, 23))
    s.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(1), Inches(2), Inches(8), Inches(4), cd)
    p.save(TMP / "briefing.pptx")
    shutil.copy(TMP / "briefing.pptx", OUT / "briefing.pptx")
    shutil.copy(office(TMP / "briefing.pptx", "odp"), OUT / "briefing.odp")
    shutil.copy(office(TMP / "briefing-legacy.pptx", "ppt"), OUT / "briefing-legacy.ppt")


# ---------- spreadsheets ----------
def sheets():
    wb = Workbook()
    ws = wb.active
    ws.title = "Orders"
    ws.append(["Order", "Customer", "Note", "Due", "Total", "Share"])
    ws.append(["00017", "Fernhill Stores", "Deliver | rear door", date(2025, 10, 3), 1234.5, 0.25])
    ws.append(["00018", "Quay Caf\u00e9", "Line one\nLine two", date(2025, 11, 14), 88, 0.075])
    ws.append(["00019", "Moss & Daughters", "<b>not bold</b> *not italic*", date(2025, 12, 1), 402.25, 0.675])
    for row in ws.iter_rows(min_row=2):
        row[3].number_format = "yyyy-mm-dd"
        row[4].number_format = '"\u00a3"#,##0.00'
        row[5].number_format = "0.0%"
    s2 = wb.create_sheet("Monthly")
    for row in [["Month", "Bottles"], ["Sep", 1200], ["Oct", 1850], ["Nov", 990]]:
        s2.append(row)
    ch = BarChart()
    ch.title = "Bottles filled"
    ch.add_data(Reference(s2, min_col=2, min_row=1, max_row=4), titles_from_data=True)
    ch.set_categories(Reference(s2, min_col=1, min_row=2, max_row=4))
    s2.add_chart(ch, "D2")
    wb.save(TMP / "orders.xlsx")
    shutil.copy(TMP / "orders.xlsx", OUT / "orders.xlsx")
    shutil.copy(office(TMP / "orders.xlsx", "ods"), OUT / "orders.ods")

    rows = [["sku", "name", "batch_id", "bottled", "price", "remark"],
            ["007", "Cr\u00e8me de Pomme", "12345678901234567", "2025-03-04", "4.50", 'says "dry", allegedly'],
            ["042", "\u6797\u6a8e\u9152 sample", "00000000000000042", "1/2", "1,200", "two\nlines"],
            ["100", "Perry | medium", "9007199254740993", "3-4", "=1+1", "  padded  "]]
    for name, delim in [("stock.csv", ","), ("stock.tsv", "\t")]:
        with open(OUT / name, "w", newline="", encoding="utf-8") as fh:
            csv.writer(fh, delimiter=delim).writerows(rows)


# ---------- web, notebook, mail ----------
def tiny_png_b64(label):
    buf = io.BytesIO()
    picture(buf := TMP / f"{label}.png", (160, 100), label)
    return base64.b64encode(buf.read_bytes()).decode()


def web_files():
    png = tiny_png_b64("chart")
    (OUT / "hostile.html").write_text(f"""<!DOCTYPE html>
<html><head><title>Visitor guide</title><meta charset="utf-8">
<style>body{{color:#222}}</style>
<script>window.__pwned = "head-script";</script></head>
<body onload="window.__pwned='onload'">
<nav><a href="#top">Home</a> <a href="/tickets">Tickets</a></nav>
<h1>Visitor guide</h1>
<p>Open weekends from <strong>April</strong> to <em>October</em>.</p>
<script>window.__pwned = "body-script"; document.title = "changed";</script>
<img src="x-missing.png" onerror="window.__pwned='onerror'" alt="Broken map">
<img src="data:image/png;base64,{png}" alt="Site plan" onload="window.__pwned='imgload'">
<p><a href="javascript:window.__pwned='jslink'">Book now</a></p>
<p><a href="JaVaScRiPt:alert(1)">Mixed case link</a> and <a href="https://example.org/visit">Real link</a> and <a href="docs/leaflet.pdf">Relative leaflet</a></p>
<p>Literal text: &lt;script&gt;alert("x")&lt;/script&gt; and &lt;img src=x onerror=alert(1)&gt;</p>
<iframe src="https://example.org/frame"></iframe>
<svg width="120" height="60" viewBox="0 0 120 60" aria-label="Logo"><script>window.__pwned='svg'</script><rect width="120" height="60" fill="#2e6f8e" onclick="window.__pwned='svgclick'"/></svg>
<form action="https://example.org/steal"><input value="secret-field"><button>Send</button></form>
<h2>Opening times</h2>
<table><tr><th>Day</th><th>Hours</th></tr><tr><td>Saturday</td><td>10|16</td></tr><tr><td colspan="2">Closed on <br>Mondays</td></tr></table>
<pre><code class="language-bash">echo "bring boots"
</code></pre>
</body></html>
""", encoding="utf-8")

    nb = {"cells": [
        {"cell_type": "markdown", "metadata": {}, "source": ["# Sugar readings\n", "\n", "Weekly averages."]},
        {"cell_type": "code", "metadata": {}, "execution_count": 1,
         "source": ["readings = [11.2, 11.9, 12.4]\n", "print(sum(readings) / len(readings))"],
         "outputs": [{"output_type": "stream", "name": "stdout", "text": ["11.833333333333334\n"]}]},
        {"cell_type": "code", "metadata": {}, "execution_count": 2, "source": ["plot(readings)"],
         "outputs": [{"output_type": "display_data", "metadata": {},
                      "data": {"image/png": tiny_png_b64("plot"), "text/plain": ["<Figure>"]}}]},
        {"cell_type": "code", "metadata": {}, "execution_count": 3, "source": ["summary_table()"],
         "outputs": [{"output_type": "execute_result", "execution_count": 3, "metadata": {},
                      "data": {"text/html": ["<table><tr><th>week</th><th>brix</th></tr><tr><td>1</td><td>11.2</td></tr></table>"],
                               "text/plain": ["   week  brix\n0     1  11.2"]}}]},
        {"cell_type": "code", "metadata": {}, "execution_count": 4, "source": ["1/0"],
         "outputs": [{"output_type": "error", "ename": "ZeroDivisionError", "evalue": "division by zero",
                      "traceback": ["\u001b[0;31mZeroDivisionError\u001b[0m: division by zero"]}]},
    ], "metadata": {"kernelspec": {"language": "python", "name": "python3", "display_name": "Python 3"}},
        "nbformat": 4, "nbformat_minor": 5}
    (OUT / "readings.ipynb").write_text(json.dumps(nb, indent=1), encoding="utf-8")

    m = EmailMessage()
    m["Subject"] = Header("R\u00e9colte 2025 \u2013 delivery times \U0001F34F", "utf-8").encode()
    m["From"] = "Ren\u00e9e Exemple <renee@example.org>"
    m["To"] = "Depot Team <depot@example.net>"
    m["Date"] = "Tue, 14 Oct 2025 09:30:00 +0100"
    body = ("Hello all,\n\nThe cr\u00e8me batch is ready: collect it before 4 pm on Friday = no later, "
            "please. This line is deliberately long so that quoted-printable encoding has to wrap it.\n\nRen\u00e9e\n")
    m.set_content(body, cte="quoted-printable")
    m.add_alternative("<html><body><p>Hello all,</p><p>The <b>cr\u00e8me</b> batch is ready: collect it before "
                      "4 pm on Friday = no later, please.</p><p><img src=\"cid:plan1\" alt=\"Loading plan\"></p>"
                      "<p>Ren\u00e9e</p><script>window.__pwned='eml'</script></body></html>",
                      subtype="html", cte="quoted-printable")
    m.get_payload()[1].add_related(base64.b64decode(tiny_png_b64("plan")), "image", "png",
                                   cid="<plan1>", filename="plan.png", disposition="inline")
    m.add_attachment(b"item,qty\ncider,24\nperry,12\n", maintype="text", subtype="csv",
                     filename="manifest.csv", cte="base64")
    m.add_attachment(b"%PDF-1.4\n% invented placeholder\n", maintype="application", subtype="pdf",
                     filename="d\u00e9p\u00f4t-note.pdf")
    n = 0
    for part in m.walk():
        if part.is_multipart():
            n += 1
            part.set_boundary(f"=_fixture_boundary_{n}")
    (OUT / "delivery.eml").write_bytes(m.as_bytes())


# ---------- plain files ----------
def plain_files():
    im = Image.new("RGB", (2000, 1100), (235, 240, 236))
    d = ImageDraw.Draw(im)
    for i in range(12):
        d.rectangle([80 + i * 155, 900 - i * 55, 200 + i * 155, 950], fill=(40, 100 + i * 10, 120))
    noise = Image.frombytes("RGB", (200, 150), random.randbytes(200 * 150 * 3))
    im.paste(noise, (60, 60))
    im.save(OUT / "orchard-map.png")

    (OUT / "logo.svg").write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="80" viewBox="0 0 200 80">\n'
        '  <title>Cooperative logo</title>\n  <script>window.__pwned="svgfile"</script>\n'
        '  <circle cx="40" cy="40" r="30" fill="#a33"/>\n'
        '  <text x="80" y="46" font-size="18">Brindlewood</text>\n</svg>\n', encoding="utf-8")
    (OUT / "inventory_tool.py").write_text(
        '"""Tiny stock helper (invented)."""\n\n\ndef total(cases: dict[str, int]) -> int:\n'
        '    # Markdown fence inside a string: ```\n    fence = "```"\n    return sum(cases.values())\n\n\n'
        'BANNER = "**** stock ****"\n',
        encoding="utf-8")
    (OUT / "settings.json").write_text(
        '{"site":"Depot","batch_id":12345678901234567890,"ratio":1.50,"tags":["caf\u00e9","\U0001F34F"],'
        '"nested":{"empty":[],"null":null},"dup":1,"dup":2}', encoding="utf-8")
    (OUT / "notes-unicode.txt").write_text(
        "Tasting notes\n\nCr\u00e8me br\u00fbl\u00e9e, \u00e5ngstr\u00f6m, Z\u00fcrich.\n"
        "\u65e5\u672c\u8a9e\u306e\u30e1\u30e2 \u2013 \u0627\u0644\u062a\u0641\u0627\u062d \u2013 \u042f\u0431\u043b\u043e\u043a\u043e \U0001F34F\U0001F468\u200D\U0001F33E\n\n"
        "# not a heading in a text file\n<div>angle brackets</div>\n    indented line\nsnake_case_name\n",
        encoding="utf-8")
    (OUT / "empty.txt").write_bytes(b"")
    good = (OUT / "handbook.docx").read_bytes()
    (OUT / "corrupt.docx").write_bytes(good[: len(good) // 2])
    with zipfile.ZipFile(OUT / "bundle.zip", "w", zipfile.ZIP_DEFLATED) as z:
        for arc, name in [("docs/handbook.docx", "handbook.docx"), ("data/stock.csv", "stock.csv"),
                          ("data/settings.json", "settings.json"), ("notes-unicode.txt", "notes-unicode.txt"),
                          ("images/logo.svg", "logo.svg"), ("broken/corrupt.docx", "corrupt.docx"),
                          ("empty.txt", "empty.txt"), ("protected.pdf", "protected.pdf")]:
            z.write(OUT / name, arc)


def main():
    for step in (pdf_report, pdf_stream_order, pdf_four_pages, pdf_two_column, pdf_scanned, pdf_protected,
                 word_files, slides, sheets, web_files, plain_files):
        step()
    shutil.rmtree(TMP, ignore_errors=True)
    for p in sorted(OUT.iterdir()):
        if p.is_file() and p.name != "generate.py":
            flag = "  <-- over 200 KB" if p.stat().st_size > 200_000 else ""
            print(f"{p.stat().st_size:>8}  {p.name}{flag}")


if __name__ == "__main__":
    main()
