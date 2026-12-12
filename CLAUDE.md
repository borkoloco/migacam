# MigaCam · Fotos automáticas y control de calidad para la línea de producción de pan

**Nombre:** MigaCam ("miga" + cámara). Al 2026-12-11 figuraban libres migacam.app, migacam.com y migacam.com.ar (confirmar al comprar). Se descartaron Fotocontrol (no le gustó), Panóptico (tomado) y PanCam (ya existe la MarCum PanCam, otra cámara, y en inglés "pan cam" es una cámara giratoria).

## La idea

Un amigo de Santiago tiene una planta que **produce pan**, con masa y horno, todo sobre una cinta. Hoy **una persona de calidad recorre la planta y saca fotos con el celular** en cada punto: cuando entra la masa, cuando entra al horno y cuando sale. Las manda a un grupo de WhatsApp. Pero no siempre tiene criterio ni constancia.

**Lo que quiere:** una **cámara fija en cada punto** que saque una foto cada X minutos (10, 15, configurable) y la **mande sola a un grupo**.

**Después**, la idea es usarlo para el **control de calidad de los panes**, con **análisis de las fotos con IA**: color de cocción, tamaño, forma, piezas defectuosas. Él ya había pedido ayuda con un análisis fotográfico.

Ya tiene cámaras en la planta. Falta saber cuáles y si sirven.

## Flujo

1. Un equipo chico dentro de la planta (Raspberry Pi o mini PC en la red local) toma la foto de cada cámara cada X minutos.
2. Le agrega la fecha, la hora y el punto de la línea ("Entrada horno · 14:30").
3. La manda al grupo y la guarda en un historial.
4. **Más adelante:** un modelo con visión revisa la foto y avisa solo cuando algo se ve mal.

## Puntos técnicos a resolver

- **WhatsApp y grupos.** La API oficial de WhatsApp (Cloud API) está pensada para mensajes uno a uno con plantillas aprobadas. Mandar a grupos desde la API tiene restricciones: **verificar el estado actual en la documentación de Meta antes de prometerlo.** Las librerías no oficiales (whatsapp-web.js, Baileys) sí mandan a grupos, pero van contra los términos de WhatsApp y el número puede ser bloqueado. No usarlas para algo de lo que dependa la operación de la planta sin que el cliente lo sepa.
- **Alternativa simple: Telegram.** Su API de bots manda a grupos de forma oficial, gratis y sin aprobaciones. Ofrecérsela al amigo como plan A o B.
- **No inundar el grupo.** 3 o 4 cámaras cada 10 minutos son más de 20 fotos por hora. Conviene mandar **un collage con todos los puntos** por envío, o mandar solo algunas, y tener una **galería web** con todo el historial.
- **Cámaras.** Si son cámaras IP con RTSP u ONVIF, una foto se saca con `ffmpeg` o con la URL de snapshot. Si son de un DVR analógico, hay que ver si el DVR expone RTSP. Si no sirven, hay cámaras IP baratas, o una Raspberry Pi con cámara por punto.
- **Ambiente de planta.** Calor cerca del horno, vapor, harina en el aire: carcasa y ubicación de las cámaras.
- **Red e internet** en la planta: si se corta, guardar las fotos localmente y mandarlas cuando vuelva.

## Preguntas para el amigo, antes de codear

1. ¿Qué cámaras tiene? Marca, modelo, si son IP o van a un DVR, y si sabe la IP y el usuario.
2. ¿Cuántos puntos y cuáles? ¿Cada cuánto, y solo en horario de producción?
3. ¿Tiene que ser WhatsApp, o le sirve Telegram?
4. ¿Quiénes están en el grupo? ¿Qué hacen con las fotos (revisarlas en el momento, guardarlas para auditoría)?
5. ¿Hay internet estable en la planta y una compu o un lugar para un equipo chico?
6. Para el análisis futuro: ¿qué es un producto "bien" y qué es un producto "mal"? ¿Tiene fotos de ejemplo de los dos casos?
7. Presupuesto, y si lo quiere como servicio mensual.

## Decisiones tomadas

- **Primero las fotos, después la IA.** El MVP es solo foto → grupo + historial.
- **Personas en las fotos:** las cámaras apuntan a la cinta y al producto, no a los operarios. Si sale gente, los trabajadores tienen que estar informados de las cámaras.
- **Credenciales** de cámaras, bots y APIs solo en `.env`, nunca en git.
- Es un cliente con nombre real: en el portfolio va con nombre genérico ("Production line photo monitoring").
- **Python** (Pillow, requests, PyYAML, python-dotenv). Corre bien en una Raspberry Pi y sirve para la parte de IA.
- **Estructura: el código va en `migacam/migacam/`**, con `requirements.txt` y `python -m migacam`. Se probó la estructura `src/` con `pyproject.toml` y se descartó porque quedaba más rara. No volver a proponerla.
- **Telegram primero.** WhatsApp queda para cuando el amigo diga si le sirve Telegram.
- **Se guarda el original sin sello** de cada foto: es lo que va a analizar la IA. Al grupo va la versión con sello (collage por defecto).

## Estado (2026-12-11)

**Hecho: el MVP sin cámaras reales.** Anda con cámaras de prueba (`type: test`). 10 tests pasan.

Falta probarlo con una cámara real y con un bot de Telegram real.

### Código

- `migacam/config.py`: carga `config.yaml` y `.env`. Las credenciales se escriben en el yaml como `${VAR}` y se toman de `.env`. También tiene el horario de producción, que puede cruzar la medianoche.
- `migacam/capture.py`: saca la foto. Tipos de fuente: `rtsp` (ffmpeg), `snapshot` (URL HTTP, auth digest o basic), `file` y `test` (genera una imagen; con `fail: true` simula una cámara caída). Los errores no muestran usuario ni clave de las URLs.
- `migacam/imaging.py`: sello "Punto · HH:MM · fecha", placeholder "SIN IMAGEN" y collage.
- `migacam/telegram.py`: `sendPhoto` y `getUpdates`, por la API oficial. Los errores nunca incluyen la URL, porque lleva el token.
- `migacam/outbox.py`: cola en disco (`fotos/_pendientes/`). Si se corta internet, manda en orden cuando vuelve. Si Telegram rechaza una foto (HTTP 400), la mueve a `fallidas/`.
- `migacam/runner.py`: el ciclo de captura, guardado, collage, cola y envío, y el loop alineado al reloj.
- `migacam/__main__.py`: comandos `run`, `once [--no-send]` y `chats`.
- `config.yaml`: puntos, intervalo, horario y modo de envío (`collage`, `individual` o `none`). `.env.example`: variables necesarias.

### Próximos pasos

1. Crear un bot con @BotFather, completar `.env` y probar `once` contra un grupo de prueba.
2. Cuando conteste el amigo: cargar las cámaras reales en `config.yaml` y completar `timezone` (no se sabe si es Santiago del Estero o Santiago de Chile).
3. Galería web con el historial de `fotos/`.
4. Dejarlo corriendo como servicio en la Raspberry Pi o mini PC (systemd) y borrar fotos viejas después de N días.
5. Después: análisis con IA.
