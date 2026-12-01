from PIL import Image, ImageDraw, ImageFont
lines = ["בראשית ברא אלהים את השמים ואת הארץ", "והארץ היתה תהו ובהו וחשך על פני תהום", "ורוח אלהים מרחפת על פני המים", "ויאמר אלהים יהי אור ויהי אור"]
ft = None
for f in ("david.ttf", "arial.ttf", "times.ttf"):
    try: ft = ImageFont.truetype("C:/Windows/Fonts/" + f, 64); break
    except Exception: pass
pages = []
for n in range(3):
    im = Image.new("RGB", (1240, 1754), "white"); d = ImageDraw.Draw(im)
    for i, l in enumerate(lines):
        r = l[::-1]; w = d.textlength(r, font=ft)
        d.text((1140 - w, 180 + i * 110), r, font=ft, fill="black")
    d.text((600, 1650), str(n + 1), font=ft, fill="black"); pages.append(im)
pages[0].save("ui/sample.pdf", save_all=True, append_images=pages[1:], resolution=150.0)
print("sample ok")
