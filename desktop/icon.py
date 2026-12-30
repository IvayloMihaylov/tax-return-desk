# Draws the app icon: a deep-green rounded square with a paper-coloured pound sign and a small tick.
from PIL import Image, ImageDraw, ImageFont, ImageFilter
S = 1024; SS = 4  # supersample for smooth edges
W = S * SS
img = Image.new("RGBA", (W, W), (0, 0, 0, 0))
pad, r = 100 * SS, 184 * SS
box = (pad, pad, W - pad, W - pad)

# soft shadow
sh = Image.new("RGBA", (W, W), (0, 0, 0, 0))
ImageDraw.Draw(sh).rounded_rectangle((pad, pad + 12 * SS, W - pad, W - pad + 12 * SS), r, fill=(0, 0, 0, 90))
img.alpha_composite(sh.filter(ImageFilter.GaussianBlur(14 * SS)))

# vertical gradient body
top, bot = (40, 104, 88), (22, 66, 56)
grad = Image.new("RGBA", (W, W))
gd = ImageDraw.Draw(grad)
for y in range(W):
    t = min(1, max(0, (y - pad) / (W - 2 * pad)))
    gd.line([(0, y), (W, y)], fill=tuple(int(top[i] + (bot[i] - top[i]) * t) for i in range(3)) + (255,))
mask = Image.new("L", (W, W), 0)
ImageDraw.Draw(mask).rounded_rectangle(box, r, fill=255)
img.paste(grad, (0, 0), mask)

d = ImageDraw.Draw(img)
paper = (247, 244, 236, 255)
font = ImageFont.truetype("/usr/share/fonts/truetype/lato/Lato-Black.ttf", 600 * SS)
bb = d.textbbox((0, 0), "£", font=font)
x = (W - (bb[2] - bb[0])) / 2 - bb[0] - 30 * SS
y = (W - (bb[3] - bb[1])) / 2 - bb[1] - 6 * SS
d.text((x, y), "£", font=font, fill=paper)

# tick badge, bottom right
cx, cy, cr = 716 * SS, 716 * SS, 118 * SS
d.ellipse((cx - cr - 14 * SS, cy - cr - 14 * SS, cx + cr + 14 * SS, cy + cr + 14 * SS), fill=(24, 70, 60, 255))
d.ellipse((cx - cr, cy - cr, cx + cr, cy + cr), fill=(118, 208, 170, 255))
pts = [(cx - 56 * SS, cy + 2 * SS), (cx - 14 * SS, cy + 44 * SS), (cx + 60 * SS, cy - 40 * SS)]
d.line(pts, fill=(18, 60, 50, 255), width=34 * SS, joint="curve")
for p in pts:
    d.ellipse((p[0] - 17 * SS, p[1] - 17 * SS, p[0] + 17 * SS, p[1] + 17 * SS), fill=(18, 60, 50, 255))

out = img.resize((S, S), Image.LANCZOS)
out.save("icon.png")
out.save("icon.icns", sizes=[(16, 16), (32, 32), (64, 64), (128, 128), (256, 256), (512, 512), (1024, 1024)])
print("icon written")
