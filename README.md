# MigaCam

Saca una foto de cada punto de la línea de producción cada X minutos, le pone el punto y la hora, la guarda y la manda a un grupo de WhatsApp.

Es un programa en Node + TypeScript que corre en un equipo dentro de la planta, con un **panel web** para configurarlo: a qué grupos o teléfonos mandar, cada cuánto, el horario de producción, las cámaras, y vincular WhatsApp con un QR.

## Requisitos

- Node 24 o más nuevo (corre TypeScript directo, sin compilar).
- ffmpeg, para las cámaras RTSP.
- Un número de WhatsApp **dedicado** (un chip aparte) que esté en el grupo.

## Uso

```sh
npm install
npm run build                       # compila el panel web
cp .env.example .env                # poner PANEL_CLAVE para abrir el panel desde la red
npm start                           # programa + panel en http://localhost:8080 (usuario: admin)
```

Desde el panel: **WhatsApp** para vincular el número (QR), **Configuración** para elegir grupos o teléfonos, intervalo, horario y cámaras, y **Estado** para ver las últimas fotos y probar las cámaras. Los cambios se guardan en `config.yaml` (se crea solo a partir de `config.example.yaml` y no se sube a git) y se aplican sin reiniciar.

Sin `PANEL_CLAVE`, el panel solo se abre desde el mismo equipo.

Desarrollo:

```sh
npm start                           # terminal 1: el programa y la API
npm run dev:web                     # terminal 2: el panel con recarga en vivo (http://localhost:5173)
npm test
npm run typecheck
```

También hay comandos de terminal: `npm run once -- --no-send` (un ciclo de prueba), `npm run vincular` y `npm run grupos`.

## Dónde queda cada cosa

- `fotos/AAAA-MM-DD/HH-MM-SS_<punto>.jpg`: original de la cámara, sin sello. Es lo que va a analizar la IA más adelante.
- `fotos/AAAA-MM-DD/HH-MM-SS_<punto>_enviada.jpg`: la versión con sello que se mandó al grupo.
- `fotos/_pendientes/`: envíos en cola si se corta internet o WhatsApp. Salen solos cuando vuelve la conexión.
- `whatsapp-sesion/`: la sesión del número vinculado. **Es una credencial**: no compartirla ni subirla a git.

## Sobre WhatsApp

El envío usa [Baileys](https://github.com/WhiskeySockets/Baileys), que se conecta como un dispositivo vinculado (igual que WhatsApp Web). **No es la API oficial**: va contra los términos de WhatsApp y el número puede ser bloqueado. Por eso se usa un número dedicado. La API oficial de grupos exige ser cuenta oficial verificada y un volumen de mensajes muy alto, y no aplica a este caso.
