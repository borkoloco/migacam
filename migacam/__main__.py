"""python -m migacam {run,once,chats}"""

from __future__ import annotations

import argparse
import logging
import sys

from . import runner, telegram
from .config import ConfigError, load


def main() -> int:
    ap = argparse.ArgumentParser(prog="migacam")
    ap.add_argument("-c", "--config", default="config.yaml")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("run", help="sacar fotos cada X minutos en horario de producción")
    once = sub.add_parser("once", help="un ciclo ahora, sin mirar el horario")
    once.add_argument("--no-send", action="store_true", help="guardar y encolar, sin mandar")
    sub.add_parser("chats", help="listar los chats que vio el bot (para TELEGRAM_CHAT_ID)")
    args = ap.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    try:
        cfg = load(args.config)
    except ConfigError as e:
        print(f"Error de configuración: {e}", file=sys.stderr)
        return 2

    if args.cmd == "run":
        try:
            runner.run_forever(cfg)
        except KeyboardInterrupt:
            pass
    elif args.cmd == "once":
        for path in runner.cycle(cfg, send=not args.no_send):
            print(path)
    elif args.cmd == "chats":
        if not cfg.telegram_token:
            print("Falta TELEGRAM_BOT_TOKEN en .env", file=sys.stderr)
            return 2
        chats = telegram.recent_chats(cfg.telegram_token)
        if not chats:
            print("El bot no vio mensajes. Agregalo al grupo, escribí algo y volvé a correr esto.")
        for c in chats:
            print(f"{c['id']}\t{c.get('type')}\t{c.get('title') or c.get('username') or ''}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
