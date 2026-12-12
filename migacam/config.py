"""Carga config.yaml + .env. Las credenciales van en .env y se referencian como ${VAR}."""

from __future__ import annotations

import os
import re
from dataclasses import dataclass
from datetime import datetime, time
from pathlib import Path
from zoneinfo import ZoneInfo

import yaml
from dotenv import load_dotenv

DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
SEND_MODES = {"collage", "individual", "none"}
_ENV_REF = re.compile(r"\$\{(\w+)\}")


class ConfigError(Exception):
    pass


def _expand(value):
    if isinstance(value, str):
        def sub(m: re.Match) -> str:
            name = m.group(1)
            if name not in os.environ:
                raise ConfigError(f"falta la variable {name} en .env")
            return os.environ[name]
        return _ENV_REF.sub(sub, value)
    if isinstance(value, dict):
        return {k: _expand(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_expand(v) for v in value]
    return value


def _parse_time(s: str) -> time:
    try:
        return time.fromisoformat(str(s))
    except ValueError:
        raise ConfigError(f"hora inválida: {s!r} (usar HH:MM)") from None


@dataclass
class Schedule:
    days: set[int]
    start: time
    end: time

    def is_active(self, now: datetime) -> bool:
        t, wd = now.time(), now.weekday()
        if self.start == self.end:  # todo el día
            return wd in self.days
        if self.start < self.end:
            return wd in self.days and self.start <= t < self.end
        # El turno cruza la medianoche: lo de después de las 00:00 es del día anterior.
        if t >= self.start:
            return wd in self.days
        if t < self.end:
            return (wd - 1) % 7 in self.days
        return False


@dataclass
class Point:
    id: str
    label: str
    source: dict


@dataclass
class Config:
    interval_minutes: int
    tz: ZoneInfo | None
    schedule: Schedule
    send_mode: str
    storage_dir: Path
    points: list[Point]
    telegram_token: str | None
    telegram_chat_id: str | None

    def now(self) -> datetime:
        return datetime.now(self.tz) if self.tz else datetime.now().astimezone()


def load(path: str | Path = "config.yaml") -> Config:
    load_dotenv()
    path = Path(path)
    if not path.exists():
        raise ConfigError(f"no existe {path}")
    raw = yaml.safe_load(path.read_text()) or {}

    interval = int(raw.get("interval_minutes", 10))
    if interval < 1:
        raise ConfigError("interval_minutes tiene que ser 1 o más")

    tz_name = raw.get("timezone") or ""
    tz = ZoneInfo(tz_name) if tz_name else None

    sch = raw.get("schedule") or {}
    days = sch.get("days", DAYS)
    bad = [d for d in days if d not in DAYS]
    if bad:
        raise ConfigError(f"días inválidos: {bad} (usar {DAYS})")
    schedule = Schedule(
        days={DAYS.index(d) for d in days},
        start=_parse_time(sch.get("start", "00:00")),
        end=_parse_time(sch.get("end", "00:00")),
    )

    send_mode = (raw.get("send") or {}).get("mode", "collage")
    if send_mode not in SEND_MODES:
        raise ConfigError(f"send.mode inválido: {send_mode} (usar {sorted(SEND_MODES)})")

    points = []
    seen = set()
    for i, p in enumerate(raw.get("points") or []):
        if "id" not in p or "source" not in p:
            raise ConfigError(f"el punto #{i + 1} necesita id y source")
        if p["id"] in seen:
            raise ConfigError(f"id repetido: {p['id']}")
        seen.add(p["id"])
        points.append(Point(id=p["id"], label=p.get("label", p["id"]), source=_expand(p["source"])))
    if not points:
        raise ConfigError("no hay puntos configurados")

    return Config(
        interval_minutes=interval,
        tz=tz,
        schedule=schedule,
        send_mode=send_mode,
        storage_dir=Path(raw.get("storage_dir", "fotos")),
        points=points,
        telegram_token=os.environ.get("TELEGRAM_BOT_TOKEN") or None,
        telegram_chat_id=os.environ.get("TELEGRAM_CHAT_ID") or None,
    )
