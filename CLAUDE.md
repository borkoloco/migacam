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
  - **Groups API, según una copia de la documentación de Meta (actualizada al 14/11/2025; developers.facebook.com bloquea la lectura automática con error 500).** Requisitos: **ser Official Business Account (tilde verde) y tener un límite de 100.000 conversaciones iniciadas por la empresa cada 24 h.** Para un número nuevo de una panadería eso es prácticamente inalcanzable, así que en la práctica **la Groups API no está disponible para este cliente**, salvo que Meta haya cambiado los requisitos (confirmar en la documentación vigente). Se cobra por mensaje entregado a cada participante; los mensajes que no son plantilla son gratis dentro de la ventana de 24 h que se abre cuando un miembro escribe en el grupo.
  - **Mensajes 1 a 1 oficiales:** si el destinatario le escribió al número en las últimas 24 h, la empresa le puede mandar fotos sin plantilla y gratis. Si no, hace falta una plantilla utility paga por cada mensaje y persona.
  - **Averiguado el 2026-12-14, sin confirmar en Meta** (la documentación de Meta daba error 500). Según varios blogs, ya existe una **Groups API oficial**, con estos límites: máximo **8 participantes** contando el número de la empresa, el grupo lo crea la empresa por la API, la gente entra por link de invitación (no se puede usar un grupo existente), y se cobra por mensaje entregado. Para mandar a números sueltos hace falta una plantilla "utility" fuera de la ventana de 24 h, a unos **US$ 0,026-0,030 por mensaje y por destinatario** en Argentina (tarifa de octubre de 2026, según terceros). Confirmar las dos cosas en developers.facebook.com antes de decidir.
- ~~Alternativa simple: Telegram.~~ Descartada: el amigo necesita WhatsApp.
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

### Respuestas (2026-12-14)

- **Cámaras: las compran nuevas y las elegimos nosotros.** No se usan las que hay. Hay que recomendarle un modelo adecuado.
- **Destino: WhatsApp**, a los números o grupos que se configuren. Reemplaza a la persona que hoy saca las fotos y las manda.
- **Horario:** configurable, en principio solo durante la producción.
- **Planta:** internet estable y lugar para el equipo y una compu.
- **Destinatarios:** 8 personas o menos.
- **Alcance del MVP (aclarado por el amigo):** la cámara saca la foto cada 10 o 15 minutos (programable) y la manda al grupo de WhatsApp, igual que hoy hace la persona. Nada más. La galería web queda para más adelante (se llegó a hablar de verla desde cualquier lado, con React/Next + Supabase, pero no es parte del MVP). El análisis con IA, también más adelante.
- Siguen sin respuesta: cuántas horas producen, cuántos puntos y cuáles, cada cuánto, qué es un pan "bien" y uno "mal", y el presupuesto.

## Decisiones tomadas

- **Primero las fotos, después la IA.** El MVP es solo foto → grupo + historial.
- **Personas en las fotos:** las cámaras apuntan a la cinta y al producto, no a los operarios. Si sale gente, los trabajadores tienen que estar informados de las cámaras.
- **Credenciales** de cámaras, bots y APIs solo en `.env`, nunca en git.
- Es un cliente con nombre real: en el portfolio va con nombre genérico ("Production line photo monitoring").
- **Todo en TypeScript** (Node 24+, sin paso de compilación). Se empezó en Python y se pasó a TS el 2026-12-14 porque es el stack que maneja el dueño del proyecto y las librerías de WhatsApp no oficiales están en Node. Si más adelante la IA necesita algo que solo se hace bien en Python, se suma como un programa aparte.
- **Estructura plana:** el programa de la planta está en la raíz del repo (`src/`, `test/`, `config.yaml`, `package.json`). Se probaron `migacam/migacam/`, `migacam/src/migacam/` y `agent/`, y al usuario le gusta lo más plano posible. Si algún día se hace la web, recién ahí se decide si va en otra carpeta o en otro repo.
- **Telegram descartado: el amigo necesita WhatsApp.** Se manda **una foto por punto** (como hoy hace la persona); el collage queda como opción.
- **WhatsApp por vía no oficial (Baileys), al grupo que ya usan.** Elegido el 2026-12-14: la Groups API oficial no está disponible para este cliente (pide tilde verde y 100.000 conversaciones por día) y los mensajes 1 a 1 pagos saldrían unos US$ 700 por mes. **Condiciones:** número dedicado (chip aparte) y **el amigo tiene que saber y aceptar** que va contra los términos de WhatsApp y que el número puede ser bloqueado. Falta confirmar que lo aceptó.
- **Cámara recomendada:** IP con RTSP/ONVIF, PoE, 4 MP, IP67, lente fija, que permita apagar el IR y fijar el balance de blancos (ej. TP-Link VIGI C340/C440). Comprar una primero y probarla a la salida del horno.
- **Panel web para configurar todo** (pedido del usuario, 2026-12-14): destinos de WhatsApp (grupos o teléfonos), intervalo, horario, modo de envío, puntos y cámaras, y vincular WhatsApp con QR. Lo sirve el mismo programa (`npm start`) en el puerto 8080, con usuario `admin` y `PANEL_CLAVE`; sin clave solo escucha en localhost. React + Vite en `web/`, API con Hono en `src/server.ts`. `config.yaml` ya no va a git: el panel lo escribe; en git queda `config.example.yaml`.
- **Se guarda el original sin sello** de cada foto: es lo que va a analizar la IA. Al grupo va la versión con sello.

## Estado (2026-12-14)

**Hecho: el programa de la planta en TypeScript, con envío por WhatsApp y panel web.** 21 tests pasan y `npm run typecheck` no da errores. Probado: un ciclo con cámaras de prueba y una RTSP caída, la cola cuando WhatsApp no está vinculado, y que Baileys se conecte y genere el QR de vinculación.

**Falta probar:** vincular un número real y mandar a un grupo de verdad, y una cámara real.

### Código

- `src/config.ts`: carga y guarda `config.yaml` (`ConfigStore`, cambios en caliente). Las claves de cámaras se pueden escribir directo o como `${VAR}` de `.env`. Los destinos de WhatsApp están en `whatsapp.destinos`. Horario de producción con `Temporal` y zona horaria; puede cruzar la medianoche.
- `src/capture.ts`: saca la foto. Fuentes: `rtsp` (ffmpeg), `snapshot` (HTTP, digest o basic; `src/digest.ts`), `file` y `test` (con `fail: true` simula una cámara caída). Los errores no muestran usuario ni clave.
- `src/imaging.ts`: sello "Punto · HH:MM · fecha", imagen "SIN IMAGEN" y collage (sharp).
- `src/whatsapp.ts`: Baileys. Vinculación por QR o por código, reconexión con espera creciente, lista de grupos, envío de imagen con texto. La sesión queda en `whatsapp-sesion/` (credencial, está en `.gitignore`).
- `src/outbox.ts`: cola en disco (`fotos/_pendientes/`). Si no hay conexión, espera sin contar intentos. Si un envío falla 5 veces con conexión, va a `fallidas/` para no trabar la cola. Pausa de 1,5 a 3 s entre mensajes.
- `src/runner.ts`: el ciclo y la clase `Runner` (loop alineado al reloj, estado del último ciclo, próxima foto dentro del horario, se reprograma cuando cambia la config).
- `src/cli.ts`: `run` (loop + WhatsApp + panel), `once [--no-send]`, `vincular [--telefono N] [--nuevo]`, `grupos` y `enviar-pendientes`. Hay atajos en `npm run`.
- `src/schema.ts`: esquema zod de `config.yaml` (lo comparten el programa y el panel). `src/api-types.ts`: tipos de la API, sin imports de Node.
- `src/server.ts`: API del panel (`/api/estado`, `/api/config`, `/api/sacar-fotos`, `/api/whatsapp…`), las fotos en `/fotos/…` y la interfaz compilada (`web/dist`).
- `web/`: el panel en React (pantallas Estado, Configuración y WhatsApp). `npm run build` lo compila; `npm run dev:web` para desarrollo.

### Próximos pasos

1. Confirmar con el amigo que acepta el riesgo del WhatsApp no oficial, y conseguir un chip dedicado.
2. Vincular ese número desde el panel (pestaña WhatsApp), agregarlo al grupo, elegir el grupo en Configuración y probar "Sacar y mandar ahora".
3. Cuando llegue la primera cámara: probarla y cargarla en `config.yaml`. Completar `timezone` (no se sabe si es Santiago del Estero o Santiago de Chile) y el horario de producción (el amigo está averiguando cuántas horas producen).
4. Dejarlo corriendo como servicio en la Raspberry Pi o mini PC (systemd) y borrar fotos viejas después de N días.
5. Más adelante: galería web en `web/` y análisis con IA.
