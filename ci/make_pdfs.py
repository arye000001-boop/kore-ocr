"""Test documents: a big scanned-style PDF (memory / speed), and a small PDF with links, an outline, and searchable text."""
import os, random, io
from PIL import Image, ImageDraw, ImageFont, ImageFilter
os.makedirs("ci/docs", exist_ok=True)
ft = None
for f in ("david.ttf", "arial.ttf", "times.ttf"):
    try: ft = ImageFont.truetype("C:/Windows/Fonts/" + f, 46); break
    except Exception: pass
corpus = open("ci/corpus.txt", encoding="utf8").read().split("\n"); rnd = random.Random(5)
def page(n):
    im = Image.new("L", (1240, 1754), 250); d = ImageDraw.Draw(im)
    for i in range(24):
        l = rnd.choice(corpus)[::-1]; w = d.textlength(l, font=ft); d.text((1160 - w, 110 + i * 62), l, font=ft, fill=25)
    d.text((600, 1690), str(n), font=ft, fill=40)
    px = im.load()
    for _ in range(40000): x, y = rnd.randrange(1240), rnd.randrange(1754); px[x, y] = max(0, px[x, y] - rnd.randint(0, 60))
    return im
N = 240; pages = [page(i + 1) for i in range(N)]
pages[0].save("ci/docs/big.pdf", save_all=True, append_images=pages[1:], resolution=150.0, quality=72)
print("big.pdf", os.path.getsize("ci/docs/big.pdf") // 1024, "KB,", N, "pages")
from reportlab.pdfgen import canvas
c = canvas.Canvas("ci/docs/links.pdf", pagesize=(595, 842))
for i in range(1, 9):
    c.bookmarkPage(f"p{i}"); c.addOutlineEntry(f"Chapter {i}", f"p{i}", level=0 if i % 2 else 1)
    c.setFont("Helvetica", 28); c.drawString(60, 760, f"Page {i}")
    c.setFont("Helvetica", 14); c.drawString(60, 700, "needleword appears here" if i == 4 else "ordinary filler text on this page")
    if i == 1:
        c.drawString(60, 640, "Go to page 6"); c.linkRect("", "p6", (55, 632, 200, 656), relative=0)
        c.drawString(60, 600, "External link"); c.linkURL("https://example.com", (55, 592, 200, 616), relative=0)
    c.showPage()
c.save(); print("links.pdf ok")

# second producer: explicit destinations written by pypdf (a different encoding than reportlab's named destinations)
import io
from pypdf import PdfReader, PdfWriter
from pypdf.annotations import Link
from pypdf.generic import Fit
base = PdfReader("ci/docs/links.pdf"); w = PdfWriter()
for pg in base.pages: w.add_page(pg)
for pg in range(8): w._root_object.pop("/Outlines", None)
w.add_annotation(page_number=0, annotation=Link(rect=(55, 560, 220, 584), target_page_index=6, fit=Fit.xyz(left=0, top=700, zoom=0)))
w.add_annotation(page_number=0, annotation=Link(rect=(55, 520, 220, 544), target_page_index=2, fit=Fit.fit()))
for i in range(8): w.add_outline_item(f"Section {i + 1}", i)
w.write("ci/docs/links2.pdf"); print("links2.pdf ok")
