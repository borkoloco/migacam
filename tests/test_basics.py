from datetime import datetime, time
from pathlib import Path

import pytest
from PIL import Image

from migacam import imaging
from migacam.capture import mask_secrets
from migacam.config import Schedule
from migacam.outbox import Outbox
from migacam.runner import next_tick
from migacam.telegram import TelegramError


def test_schedule_same_day():
    s = Schedule(days={0}, start=time(6), end=time(22))  # lunes
    assert s.is_active(datetime(2026, 12, 7, 6, 0))
    assert not s.is_active(datetime(2026, 12, 7, 22, 0))
    assert not s.is_active(datetime(2026, 12, 8, 12, 0))  # martes


def test_schedule_crosses_midnight():
    s = Schedule(days={0}, start=time(22), end=time(6))  # turno noche del lunes
    assert s.is_active(datetime(2026, 12, 7, 23, 0))
    assert s.is_active(datetime(2026, 12, 8, 3, 0))  # madrugada del martes = turno del lunes
    assert not s.is_active(datetime(2026, 12, 7, 3, 0))  # madrugada del lunes = turno del domingo


def test_next_tick_aligns_to_clock():
    assert next_tick(datetime(2026, 12, 7, 14, 3, 20), 10) == datetime(2026, 12, 7, 14, 10)
    assert next_tick(datetime(2026, 12, 7, 14, 10), 10) == datetime(2026, 12, 7, 14, 20)
    assert next_tick(datetime(2026, 12, 7, 23, 55), 10) == datetime(2026, 12, 8, 0, 0)


def test_mask_secrets():
    assert mask_secrets("rtsp://admin:clave@10.0.0.5/x") == "rtsp://***@10.0.0.5/x"


def test_collage_grid():
    imgs = [Image.new("RGB", (1920, 1080)) for _ in range(3)]
    assert imaging.collage(imgs).size == (2 * 960 + 6, 2 * 540 + 6)


def test_outbox_keeps_order_and_stops_on_network_error(tmp_path: Path):
    photos = []
    for i in range(3):
        p = tmp_path / f"{i}.jpg"
        p.write_bytes(b"x")
        photos.append(p)
    box = Outbox(tmp_path / "cola")
    for p in photos:
        box.add(p, p.name)

    sent = []

    def flaky(photo, caption):
        if len(sent) == 1:
            raise TelegramError("sin conexión")
        sent.append(caption)

    assert box.flush(flaky) == 1
    assert len(box.pending()) == 2
    assert box.flush(lambda p, c: sent.append(c)) == 2
    assert sent == ["0.jpg", "1.jpg", "2.jpg"]


def test_outbox_moves_rejected_photo_aside(tmp_path: Path):
    p = tmp_path / "mala.jpg"
    p.write_bytes(b"x")
    box = Outbox(tmp_path / "cola")
    box.add(p, "mala")

    def reject(photo, caption):
        raise TelegramError("IMAGE_PROCESS_FAILED", permanent=True)

    assert box.flush(reject) == 0
    assert box.pending() == []
    assert len(list(box.failed_dir.glob("*.json"))) == 1


@pytest.mark.parametrize("n", [1, 4, 5])
def test_collage_any_count(n):
    imaging.collage([Image.new("RGB", (640, 480)) for _ in range(n)])
