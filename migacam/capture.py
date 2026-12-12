"""Sacar una foto de una cámara. Cada tipo de fuente es una función chica.

Tipos de fuente (en config.yaml, campo `source`):
  rtsp      cámara IP o DVR con RTSP. Usa ffmpeg.          {type: rtsp, url: ...}
  snapshot  URL HTTP que devuelve un JPG.                  {type: snapshot, url: ..., user, password, auth: digest|basic}
  file      una imagen del disco (para probar con fotos reales). {type: file, path: ...}
  test      genera una imagen de prueba, sin cámara.       {type: test, fail: false}
"""

from __future__ import annotations

import hashlib
import io
import re
import subprocess

import requests
from PIL import Image, ImageDraw, ImageFont
from requests.auth import HTTPBasicAuth, HTTPDigestAuth


class CaptureError(Exception):
    pass


def mask_secrets(text: str) -> str:
    """Saca usuario:clave de las URLs para que no queden en los logs."""
    return re.sub(r"//[^/@\s]+@", "//***@", text)


def capture(source: dict, timeout: float = 20) -> Image.Image:
    kind = source.get("type")
    if kind == "rtsp":
        return _rtsp(source, timeout)
    if kind == "snapshot":
        return _snapshot(source, timeout)
    if kind == "file":
        return _open(open(source["path"], "rb").read())
    if kind == "test":
        return _test_image(source)
    raise CaptureError(f"tipo de fuente desconocido: {kind!r}")


def _open(data: bytes) -> Image.Image:
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
    except Exception as e:
        raise CaptureError(f"la imagen no se pudo leer ({type(e).__name__})") from None
    return img.convert("RGB")


def _rtsp(source: dict, timeout: float) -> Image.Image:
    cmd = [
        "ffmpeg", "-hide_banner", "-loglevel", "error",
        "-rtsp_transport", source.get("transport", "tcp"),
        "-i", source["url"],
        "-frames:v", "1", "-f", "image2pipe", "-vcodec", "mjpeg", "-q:v", "2", "-",
    ]
    try:
        r = subprocess.run(cmd, capture_output=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        raise CaptureError(f"la cámara no respondió en {timeout:.0f} s") from None
    except FileNotFoundError:
        raise CaptureError("ffmpeg no está instalado") from None
    if r.returncode != 0 or not r.stdout:
        msg = r.stderr.decode(errors="replace").strip().splitlines()
        raise CaptureError(mask_secrets(msg[-1] if msg else "ffmpeg no devolvió imagen"))
    return _open(r.stdout)


def _snapshot(source: dict, timeout: float) -> Image.Image:
    auth = None
    if source.get("user"):
        cls = HTTPBasicAuth if source.get("auth") == "basic" else HTTPDigestAuth
        auth = cls(source["user"], source.get("password", ""))
    try:
        r = requests.get(source["url"], auth=auth, timeout=timeout)
    except requests.RequestException as e:
        # No usar str(e): incluye la URL.
        raise CaptureError(f"no se pudo conectar ({type(e).__name__})") from None
    if r.status_code != 200:
        raise CaptureError(f"la cámara respondió HTTP {r.status_code}")
    return _open(r.content)


def _test_image(source: dict) -> Image.Image:
    if source.get("fail"):
        raise CaptureError("falla simulada (fuente de prueba)")
    seed = hashlib.sha1(str(source.get("seed", id(source))).encode()).digest()
    w, h = 1280, 720
    img = Image.new("RGB", (w, h))
    draw = ImageDraw.Draw(img)
    top, bottom = seed[:3], seed[3:6]
    for y in range(h):
        k = y / h
        draw.line([(0, y), (w, y)], fill=tuple(int(a * (1 - k) + b * k) for a, b in zip(top, bottom)))
    draw.text((w / 2, h / 2), "IMAGEN DE PRUEBA", font=ImageFont.load_default(size=64),
              fill="white", anchor="mm", stroke_width=3, stroke_fill="black")
    return img
