# MigaCam

Saca una foto de cada punto de la línea cada X minutos, le pone punto y hora, la guarda y la manda a un grupo de Telegram.

## Uso

```sh
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
cp .env.example .env            # completar token del bot y credenciales de cámaras
.venv/bin/python -m migacam once --no-send   # un ciclo de prueba, sin mandar nada
.venv/bin/python -m migacam chats            # encontrar el ID del grupo
.venv/bin/python -m migacam run              # en marcha, respetando el horario
```

Los puntos, el intervalo y el horario se configuran en `config.yaml`.

## Dónde queda cada cosa

- `fotos/AAAA-MM-DD/HH-MM-SS_<punto>.jpg`: original sin sello. Esto es lo que va a analizar la IA más adelante.
- `fotos/AAAA-MM-DD/HH-MM-SS_collage.jpg`: lo que se mandó al grupo.
- `fotos/_pendientes/`: envíos en cola si se corta internet. Salen solos cuando vuelve la conexión.
