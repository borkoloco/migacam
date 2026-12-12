"""Sello con punto y hora, placeholder de cámara caída y collage."""

from __future__ import annotations

import math
from datetime import datetime

from PIL import Image, ImageDraw, ImageFont, ImageOps

TILE = (960, 540)


def _font(size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.load_default(size=size)


def stamp(img: Image.Image, label: str, when: datetime) -> Image.Image:
    """Franja abajo: 'Entrada horno · 14:30 · 11/12/2026'."""
    img = img.convert("RGB")
    bar = max(28, img.height // 16)
    overlay = Image.new("RGBA", img.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    draw.rectangle([0, img.height - bar, img.width, img.height], fill=(0, 0, 0, 170))
    text = f"{label} · {when:%H:%M} · {when:%d/%m/%Y}"
    draw.text((bar // 3, img.height - bar / 2), text, font=_font(int(bar * 0.6)),
              fill="white", anchor="lm")
    return Image.alpha_composite(img.convert("RGBA"), overlay).convert("RGB")


def no_signal(error: str, size: tuple[int, int] = TILE) -> Image.Image:
    img = Image.new("RGB", size, (90, 20, 20))
    draw = ImageDraw.Draw(img)
    w, h = size
    draw.text((w / 2, h / 2 - 30), "SIN IMAGEN", font=_font(h // 8), fill="white", anchor="mm")
    draw.text((w / 2, h / 2 + 40), error[:90], font=_font(h // 24), fill=(255, 200, 200), anchor="mm")
    return img


def collage(images: list[Image.Image]) -> Image.Image:
    n = len(images)
    cols = 1 if n == 1 else 2 if n <= 4 else 3
    rows = math.ceil(n / cols)
    gap = 6
    tw, th = TILE
    out = Image.new("RGB", (cols * tw + (cols - 1) * gap, rows * th + (rows - 1) * gap), (20, 20, 20))
    for i, img in enumerate(images):
        tile = ImageOps.pad(img, TILE, color=(20, 20, 20))
        out.paste(tile, ((i % cols) * (tw + gap), (i // cols) * (th + gap)))
    return out
