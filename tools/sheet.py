"""Contact sheet: film stills plus the airborne-droplet curve. usage: sheet.py film.mp4 frames.csv out.png"""
import csv, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
film, src, out = sys.argv[1:4]
W, H = 1920, 1080; BG, FG, DIM, TEAL, GOLD = (8, 18, 24), (240, 240, 236), (140, 160, 168), (128, 226, 214), (244, 178, 92)
def font(size, *names):
    for n in names:
        try: return ImageFont.truetype(n, size)
        except OSError: pass
    return ImageFont.load_default(size)
big, ital = font(52, "bahnschrift.ttf", "arialbd.ttf"), font(32, "georgiai.ttf", "timesi.ttf")
lab, mono = font(16, "bahnschrift.ttf", "arial.ttf"), font(15, "consola.ttf", "cour.ttf")
im = Image.new("RGB", (W, H), BG); d = ImageDraw.Draw(im)
d.text((36, 18), "INTERTIDAL", font=big, fill=FG); d.line((394, 26, 394, 64), fill=(60, 80, 90)); d.text((414, 28), "The Anatomy of Water", font=ital, fill=(226, 216, 190))
d.text((W - 36, 28), "CONTACT SHEET", font=lab, fill=FG, anchor="ra"); d.text((W - 36, 54), "3840 x 2160  /  30 FPS  /  450 FRAMES  /  15.000 s", font=mono, fill=DIM, anchor="ra")
frames = [0, 60, 120, 149, 150, 174, 210, 235, 254, 255, 300, 318, 360, 420, 449]
sel = "+".join(f"eq(n\\,{f})" for f in frames)
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", film, "-vf", f"select={sel},scale=360:202:flags=area", "-fps_mode", "vfr", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, check=True).stdout
th = np.frombuffer(raw, np.uint8).reshape(-1, 202, 360, 3)
for i, f in enumerate(frames):
    x, y = 36 + (i % 5) * 372, 100 + (i // 5) * 259; im.paste(Image.fromarray(th[i]), (x, y)); clay = 150 <= f < 255
    if f in (149, 150, 254, 255): d.rectangle((x, y - 3, x + 359, y - 1), fill=GOLD)
    d.text((x, y + 212), f"F{f:03d}", font=font(19, "consola.ttf"), fill=FG); d.text((x + 60, y + 215), f"00:00:{f // 30:02d}:{f % 30:02d}", font=mono, fill=DIM)
    d.text((x + 350, y + 214), "CLAY" if clay else "BEAUTY", font=lab, fill=FG if clay else TEAL, anchor="ra")
v = np.array([float(r["droplets"]) for r in csv.DictReader(open(src))]); top = v.max() * 1.1; y0, y1 = 1026, 920
X = lambda f: 36 + f / 449 * (W - 72); Y = lambda a: y0 - a / top * (y0 - y1)
d.line((36, 868, W - 36, 868), fill=(40, 62, 70)); d.text((36, 878), "AIRBORNE DROPLETS", font=lab, fill=FG); d.text((W - 36, 878), "SOLVER + SPRAY / PARTICLES PER FRAME", font=mono, fill=DIM, anchor="ra")
pts = [(X(i), Y(a)) for i, a in enumerate(v)]; d.polygon([(36, y0)] + pts + [(W - 36, y0)], fill=(22, 58, 62)); d.line(pts, fill=TEAL, width=2)
for f, s in ((150, "05.0 s  /  BEAUTY > CLAY"), (255, "08.5 s  /  CLAY > BEAUTY")): d.line((X(f), 905, X(f), y0 + 6), fill=GOLD, width=2); d.text((X(f), 1040), s, font=mono, fill=GOLD)
used = []
for f in np.argsort(-v):
    if all(abs(f - u) > 70 for u in used):
        used.append(f); a = "la" if f < 330 else "ra"; s = 10 if f < 330 else -10
        d.ellipse((X(f) - 4, Y(v[f]) - 4, X(f) + 4, Y(v[f]) + 4), outline=TEAL, width=2, fill=BG); d.text((X(f) + s, Y(v[f]) - 8), f"F{f:03d}  {int(v[f]):,}", font=mono, fill=DIM, anchor=a)
    if len(used) == 3: break
d.text((36, 1040), "00.0 s", font=mono, fill=FG); d.text((W - 36, 1040), "15.0 s", font=mono, fill=FG, anchor="ra"); im.save(out); print(out)
