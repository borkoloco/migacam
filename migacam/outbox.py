"""Cola de envíos en disco. Si se corta internet, las fotos esperan acá y salen cuando vuelve."""

from __future__ import annotations

import json
import logging
import time
from pathlib import Path
from typing import Callable

from .telegram import TelegramError

log = logging.getLogger(__name__)

LATE_AFTER_S = 5 * 60


class Outbox:
    def __init__(self, directory: Path):
        self.dir = directory
        self.failed_dir = directory / "fallidas"
        self.dir.mkdir(parents=True, exist_ok=True)

    def add(self, photo: Path, caption: str) -> None:
        now = time.time()
        name = f"{now:.6f}".replace(".", "_") + ".json"
        (self.dir / name).write_text(json.dumps(
            {"photo": str(photo), "caption": caption, "created": now}, ensure_ascii=False))

    def pending(self) -> list[Path]:
        return sorted(self.dir.glob("*.json"))

    def flush(self, send: Callable[[Path, str], None], limit: int = 10) -> int:
        """Manda en orden, del más viejo al más nuevo. Corta al primer error de red."""
        sent = 0
        for item in self.pending()[:limit]:
            data = json.loads(item.read_text())
            photo = Path(data["photo"])
            if not photo.exists():
                log.warning("la foto %s ya no existe; se saca de la cola", photo)
                item.unlink()
                continue
            caption = data["caption"]
            if time.time() - data["created"] > LATE_AFTER_S:
                caption += "\n(enviada con demora)"
            try:
                send(photo, caption)
            except TelegramError as e:
                if e.permanent:
                    log.error("Telegram rechazó %s: %s. Se mueve a fallidas/", photo.name, e)
                    self.failed_dir.mkdir(exist_ok=True)
                    item.rename(self.failed_dir / item.name)
                    continue
                log.warning("no se pudo enviar (%s). Quedan %d en cola", e, len(self.pending()))
                break
            item.unlink()
            sent += 1
        return sent
