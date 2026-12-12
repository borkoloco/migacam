"""Envío al grupo por la API oficial de bots de Telegram.

Los errores nunca incluyen la URL: lleva el token adentro.
"""

from __future__ import annotations

from pathlib import Path

import requests

API = "https://api.telegram.org/bot{token}/{method}"


class TelegramError(Exception):
    def __init__(self, msg: str, permanent: bool = False):
        super().__init__(msg)
        # permanent: el problema es la foto en sí (reintentar no sirve).
        self.permanent = permanent


def _call(token: str, method: str, timeout: float = 60, **kwargs) -> dict:
    try:
        r = requests.post(API.format(token=token, method=method), timeout=timeout, **kwargs)
    except requests.RequestException as e:
        raise TelegramError(f"sin conexión con Telegram ({type(e).__name__})") from None
    try:
        body = r.json()
    except ValueError:
        raise TelegramError(f"Telegram respondió HTTP {r.status_code}") from None
    if not body.get("ok"):
        desc = body.get("description", f"HTTP {r.status_code}")
        # 400 suele ser la foto (muy grande, corrupta). 401/403/404 son de configuración:
        # se reintentan para que, una vez corregido, salga lo pendiente.
        raise TelegramError(desc, permanent=r.status_code == 400 and "chat not found" not in desc)
    return body["result"]


def send_photo(token: str, chat_id: str, photo: Path, caption: str) -> None:
    with open(photo, "rb") as f:
        _call(token, "sendPhoto", data={"chat_id": chat_id, "caption": caption[:1024]},
              files={"photo": (photo.name, f, "image/jpeg")})


def recent_chats(token: str) -> list[dict]:
    """Chats donde el bot recibió mensajes. Sirve para encontrar TELEGRAM_CHAT_ID."""
    chats = {}
    for upd in _call(token, "getUpdates", timeout=30):
        for key in ("message", "my_chat_member", "channel_post", "edited_message"):
            chat = (upd.get(key) or {}).get("chat")
            if chat:
                chats[chat["id"]] = chat
    return list(chats.values())
