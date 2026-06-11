import os
from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(__file__), "extension", "icons")
os.makedirs(OUT, exist_ok=True)


def make_icon(size, path):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    r = max(2, size // 5)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=r, fill=(13, 148, 136, 255))
    w = max(1, size // 10)
    pts = [
        (size * 0.18, size * 0.72),
        (size * 0.42, size * 0.50),
        (size * 0.56, size * 0.62),
        (size * 0.82, size * 0.28),
    ]
    d.line(pts, fill=(255, 255, 255, 255), width=w, joint="curve")
    ax, ay = size * 0.82, size * 0.28
    h = size * 0.16
    d.polygon(
        [(ax, ay - h * 0.15), (ax - h, ay + h * 0.05), (ax + h * 0.05, ay + h)],
        fill=(255, 255, 255, 255),
    )
    img.save(path)


for s in (16, 32, 48, 128):
    make_icon(s, os.path.join(OUT, f"icon{s}.png"))
print("icons done:", OUT)
