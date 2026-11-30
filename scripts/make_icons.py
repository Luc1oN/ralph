"""Generate RALPH's app icons (run: python3 scripts/make_icons.py).

A warm brown tile with a cream serif "R" — Apple's New York (variable) at semibold,
falling back to Georgia. Rendered at 4x and downsampled for clean edges.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = Path(__file__).resolve().parent.parent / "public" / "icons"
OUT.mkdir(parents=True, exist_ok=True)
TOP, BOTTOM = (169, 133, 99), (127, 96, 71)
CREAM = (250, 245, 237)


def font(px: int):
    for path, axes in (("/System/Library/Fonts/NewYork.ttf", True), ("/System/Library/Fonts/Supplemental/Georgia Bold.ttf", False)):
        try:
            f = ImageFont.truetype(path, px)
            if axes:
                try:
                    f.set_variation_by_axes([96, 620, 0])  # optical size, weight, grade
                except Exception:
                    try:
                        f.set_variation_by_name("Semibold")
                    except Exception:
                        pass
            return f
        except OSError:
            continue
    return ImageFont.load_default()


def tile(size: int, glyph_scale: float, radius):
    s = size * 4
    grad = Image.new("RGB", (s, s))
    d = ImageDraw.Draw(grad)
    for y in range(s):
        t = y / (s - 1)
        d.line([(0, y), (s, y)], fill=tuple(round(a + (b - a) * t) for a, b in zip(TOP, BOTTOM)))
    # soft highlight
    glow = Image.new("L", (s, s), 0)
    ImageDraw.Draw(glow).ellipse([-s * 0.35, -s * 0.5, s * 0.85, s * 0.5], fill=34)
    glow = glow.filter(ImageFilter.GaussianBlur(s * 0.12))
    grad = Image.composite(Image.new("RGB", (s, s), (255, 240, 220)), grad, glow)

    f = font(int(s * glyph_scale))
    draw = ImageDraw.Draw(grad)
    bbox = draw.textbbox((0, 0), "R", font=f)
    w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
    draw.text(((s - w) / 2 - bbox[0], (s - h) / 2 - bbox[1] + s * 0.01), "R", font=f, fill=CREAM)

    img = grad.convert("RGBA")
    if radius is not None:
        mask = Image.new("L", (s, s), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * radius), fill=255)
        img.putalpha(mask)
    return img.resize((size, size), Image.LANCZOS)


def save(img, name):
    img.save(OUT / name, optimize=True)
    print("wrote", name)


save(tile(192, 0.62, 0.22), "icon-192.png")
save(tile(512, 0.62, 0.22), "icon-512.png")
save(tile(192, 0.46, None), "icon-maskable-192.png")
save(tile(512, 0.46, None), "icon-maskable-512.png")
save(tile(180, 0.6, None).convert("RGB"), "apple-touch-icon.png")
save(tile(32, 0.7, 0.22), "favicon-32.png")
