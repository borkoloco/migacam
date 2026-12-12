"""Un ciclo: sacar todas las fotos, guardar, armar lo que se manda, encolar y enviar."""

from __future__ import annotations

import logging
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path

from . import imaging, telegram
from .capture import CaptureError, capture, mask_secrets
from .config import Config, Point
from .outbox import Outbox

log = logging.getLogger(__name__)


def _grab(point: Point):
    try:
        return capture(point.source), None
    except CaptureError as e:
        return None, str(e)
    except Exception as e:  # una cámara rota no tiene que tirar abajo el ciclo
        return None, mask_secrets(f"{type(e).__name__}: {e}")


def outbox_for(cfg: Config) -> Outbox:
    return Outbox(cfg.storage_dir / "_pendientes")


def sender_for(cfg: Config):
    if not (cfg.telegram_token and cfg.telegram_chat_id):
        return None
    return lambda photo, caption: telegram.send_photo(
        cfg.telegram_token, cfg.telegram_chat_id, photo, caption)


def cycle(cfg: Config, send: bool = True) -> list[Path]:
    now = cfg.now()
    day_dir = cfg.storage_dir / f"{now:%Y-%m-%d}"
    day_dir.mkdir(parents=True, exist_ok=True)
    prefix = f"{now:%H-%M-%S}"

    with ThreadPoolExecutor(max_workers=len(cfg.points)) as pool:
        results = list(pool.map(_grab, cfg.points))

    stamped, failed, outputs = [], [], []
    for point, (img, err) in zip(cfg.points, results):
        if img is None:
            log.warning("%s: %s", point.label, err)
            failed.append(point.label)
            img_for_send = imaging.no_signal(err)
        else:
            # Original sin sello: es lo que va a analizar la IA más adelante.
            raw = day_dir / f"{prefix}_{point.id}.jpg"
            img.save(raw, quality=92)
            outputs.append(raw)
            img_for_send = img
        stamped.append((point, imaging.stamp(img_for_send, point.label, now)))

    ok = len(cfg.points) - len(failed)
    caption = f"MigaCam · {now:%H:%M} · {now:%d/%m}"
    if failed:
        caption += f"\n⚠️ Sin imagen: {', '.join(failed)}"

    outbox = outbox_for(cfg)
    if cfg.send_mode == "collage":
        path = day_dir / f"{prefix}_collage.jpg"
        imaging.collage([s for _, s in stamped]).save(path, quality=85)
        outputs.append(path)
        outbox.add(path, caption)
    elif cfg.send_mode == "individual":
        for point, img in stamped:
            path = day_dir / f"{prefix}_{point.id}_marcada.jpg"
            img.save(path, quality=85)
            outputs.append(path)
            outbox.add(path, f"{point.label} · {now:%H:%M}")

    log.info("ciclo %s: %d/%d cámaras OK", f"{now:%H:%M}", ok, len(cfg.points))
    if send and cfg.send_mode != "none":
        flush(cfg)
    return outputs


def flush(cfg: Config) -> None:
    sender = sender_for(cfg)
    outbox = outbox_for(cfg)
    if sender is None:
        if outbox.pending():
            log.info("Telegram sin configurar: %d envíos esperando en cola", len(outbox.pending()))
        return
    n = outbox.flush(sender)
    if n:
        log.info("enviadas %d", n)


def next_tick(now: datetime, interval_min: int) -> datetime:
    """Próximo múltiplo de `interval_min` contado desde la medianoche (14:00, 14:10, ...)."""
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
    elapsed = (now - midnight).total_seconds()
    step = interval_min * 60
    n = int(elapsed // step) + 1
    tick = midnight + timedelta(seconds=n * step)
    next_midnight = midnight + timedelta(days=1)
    return min(tick, next_midnight)


def run_forever(cfg: Config) -> None:
    log.info("MigaCam: %d puntos, cada %d min, modo %s",
             len(cfg.points), cfg.interval_minutes, cfg.send_mode)
    while True:
        tick = next_tick(cfg.now(), cfg.interval_minutes)
        time.sleep(max(0, (tick - cfg.now()).total_seconds()))
        try:
            if cfg.schedule.is_active(tick):
                cycle(cfg)
            elif cfg.send_mode != "none":
                flush(cfg)  # fuera de horario no se sacan fotos, pero sale lo pendiente
        except Exception:
            log.exception("error en el ciclo; sigo con el próximo")
