# Ensayo privado: escritorio Vast de vida corta

La API nueva no cambia los trabajos del editor ni el concierto. No transmite ni acepta claves TikTok. El selector admite RTX 2070, RTX 3060 Ti y T4; no cambia de oferta automáticamente. El disco de 32 GB es local y temporal. No selecciones volúmenes adicionales. El escritorio, los resultados de prueba y cualquier sesión iniciada se pierden al destruirlo; conserva solo la grabación aprobada fuera de Vast antes de terminar.

## Activación controlada

1. Aplica `supabase_concert_gpu.sql` en el proyecto autorizado. Las dos tablas quedan cerradas a clientes y el índice impide dos alquileres abiertos, incluso en solicitudes concurrentes.
2. Para Vast, crea/revisa una plantilla **privada**, partiendo de Linux Desktop Container auténtico y con versión fijada. Usa el portal autenticado, no abras VNC, depuración ni OBS WebSocket. Sin almacenamiento adicional ni secretos de proveedor. Configura el provisionamiento según [la guía del escritorio](../gpu-workers/concert-desktop/README.md). Usa su hash de plantilla en `VAST_CONCERT_DESKTOP_TEMPLATE_HASH`. Confirma el acceso desde el Tecno. No uses credenciales de producción o claves de transmisión en un host comunitario.
3. Fija el UID Firebase del operador y un secreto aleatorio de 32+ caracteres en el servidor. Usa la misma clave del programador en el Worker, no en el navegador ni en el escritorio. Despliega el Worker programado en Cloudflare solo cuando se apruebe habilitar este flujo. Su único destino es la URL del editor; para una prueba aislada cambia el destino en esa rama y usa un entorno/base/llave separados. No configures el Worker contra producción antes de que el endpoint exista.
4. Con `NAYLA_CONCERT_GPU_ENABLED=false`, confirma que el cron renueva la marca de salud y la ruta rechaza usuarios que no son el operador. Simula indisponibilidad y verifica que una solicitud pagada se rechaza. Confirma por separado el funcionamiento de DELETE/GET Vast y que la plantilla no crea volúmenes. Solo entonces habilita el modo y autoriza la primera prueba real. No hay reserva automática ni arranque por visitar la página.

## Pantalla privada

Entra a **Editor → PC → PC para el concierto**. El panel cotiza al abrir y prioriza América. Solo **Encender PC GPU**, con precio visible, solicita el alquiler. **Apagar y destruir** no cambia tu PC habitual. Cerrar el panel no detiene una sesión; al reabrirlo se recupera su estado. `/ensayo-gpu` muestra el mismo panel como acceso alternativo.

## API

Todas las peticiones de operador usan `Authorization: Bearer <Firebase ID token>`, nunca el token de Vast:
- `GET /api/gpu/concert?offerId=<id>` verifica una oferta exacta y devuelve horas, tráfico y costo estimado.
- `POST /api/gpu/concert`: JSON `{"id":"<UUID nuevo>","offerId":123,"hourlyCeilingUsd":0.08,"confirmRental":true}`. Reutiliza el mismo UUID al consultar o ante una respuesta incierta, nunca comiences otra reserva. Solo puede arrancar tras una ejecución exitosa reciente del watchdog.
- `GET /api/gpu/concert?id=<UUID>` consulta la sesión; si está activa, el escritorio autorizado se abre desde Vast Instances.
- `DELETE /api/gpu/concert?id=<UUID>` solicita cerrar y **destruir**, no suspender. Un HTTP 202 no significa borrado. Confírmalo con `status=deleted`, `deletedAt` y el inventario de Vast.
- El POST del watchdog se ejecuta cada minuto. El borrado se solicita tras 45 minutos desde el registro o antes si se pide. Si la creación queda incierta, la fila vence en dos minutos y se busca únicamente su etiqueta; la comprobación continúa aunque se deshabilite crear sesiones. Solo se marca destruida tras confirmar ausencia en Vast. Si la etiqueta no aparece o se duplica tras un fallo ambiguo, conserva el bloqueo, revisa la cuenta y la facturación; no borres el registro para reintentar a ciegas. Si el watchdog se cae, abre Instances, detén el ensayo y elimina manualmente **solo** la instancia identificada; después comprueba la eliminación en la API y facturación.

## Costos y prueba

Máximo de cotización de US$0,20/h o el límite más bajo confirmado, una hora de colchón y 25 GB de entrada + 25 GB de salida como **estimación**, no límite contractual del proveedor. Por eso la cifra de US$1 no se presenta como garantía de facturación. Confirma condiciones de saldo, recarga automática, tarifa y controles de salida antes del primer alquiler. No inicies una transmisión para comprobarlo.

Pruebas locales: `node --test tests/concert-gpu.test.mjs`; `bash -n gpu-workers/concert-desktop/bootstrap.sh`; `unshare -Ur -- bash gpu-workers/concert-desktop/test-bootstrap.sh`. Luego comprueba WebGL acelerado, OBS, pistas y voces, 720 × 1280 a 30 FPS y una grabación privada. Sin esa prueba en el Tecno no se garantiza fluidez.


## Captura desde el Windows de Juan

Al encender se solicita la plantilla autenticada de Vast (navegador preinstalado; no es necesario instalar TikTok en Linux). Desde Windows abre el escritorio remoto en Chrome/Edge, activa su sonido y abre el ensayo dentro de Vast. En el editor desde ese mismo Windows, **Grabar prueba privada** abre el selector de pestaña; elige solo la del escritorio remoto y habilita su audio. **Terminar y descargar** solicita guardar el WebM local antes de tocar **Apagar y destruir**. La grabación de prueba termina sola tras cinco minutos o si se deja de compartir. Si el navegador bloquea la descarga inicial, el enlace de respaldo dura hasta cerrar el panel. Comprueba que el archivo local reproduce imagen y sonido antes de apagar. Ningún video sube a Internet desde ese panel. No cierres el editor mientras grabas.

No es un transmisor de TikTok: cuando el operador tenga permiso en LIVE Studio, captura la ventana remota desde LIVE Studio; para una emisión real no ejecutes dos grabadores a la vez. Comprueba 720×1280/30 en la captura real; las opciones del navegador son preferencias y no garantizan el tamaño de la pestaña compartida. Cierra cualquier transmisión desde TikTok por separado. Si la GPU vence, las copias ya guardadas en Windows no se eliminan.


### Pilotos privados en Vast, 20 de diciembre de 2026

- Dos RTX 3060 Ti en Quebec, USD 0,076/h más tráfico, iniciadas y destruidas una a la vez. Inventario final de Vast en cero y saldo visible USD 4,63. No hubo volúmenes, grabación útil ni transmisión pública.
- “Open” usó acceso directo con error de certificado. Tras desactivar Jupyter directo en la plantilla, “Open” siguió abriendo la ruta directa y “Open Jupyter” pasó por jupyter.vast.ai, pero devolvió 502 también tras un reintento. No se instalaron autoridades ni se deshabilitó TLS.
- El alquiler integrado sigue deshabilitado. Probar una ruta autenticada aparte, con el [túnel del portal](https://docs.vast.ai/guides/templates/introduction) o [SSH por clave](https://docs.vast.ai/guides/reference/faq/jupyter-ssh), y confirmar primero el borrado automático. No alquilar de nuevo solo para repetir el mismo bloqueo.

### Private stable desktop (disabled configuration)
- Authorized operator only: authenticated `GET /api/gpu/concert?doctor=1` returns process configuration booleans and checks the real database heartbeat (no secrets or desktop hostname). Status 503 means not ready to rent; the production rent guard remains in place even if every environment variable is set. Do not synthesize a heartbeat or run a separate manual endpoint to make this check green.
- Keep `NAYLA_CONCERT_PRIVATE_DESKTOP_ENABLED` unset/off until there is a managed HTTPS hostname and an owner-only access policy. Configure `NAYLA_CONCERT_PRIVATE_DESKTOP_ORIGIN` as the exact HTTPS origin, with `NAYLA_CONCERT_DESKTOP_ACCESS_CLIENT_ID` and `NAYLA_CONCERT_DESKTOP_ACCESS_CLIENT_SECRET` server-side only. Never use a public anonymous or temporary origin; existing pilot scripts are not the managed gateway.
- Before allowing rental, the future gateway must return uncached 204 on protected `HEAD /desktop/healthz` with `X-AJN-Desktop-Gateway: ready`. It must then route `/desktop/{leaseUuid}/` to the matching private desktop (including its WebSocket path). Only after the target is running and authenticated should it return uncached 204 on `HEAD /desktop/{leaseUuid}/healthz`, with `X-AJN-Lease-Id` and `X-AJN-Instance-Id` matching that target. Gateway and API must keep service credentials out of browser requests; browser access uses the owner's separate login. The API will not follow redirects or link a stale/mismatched lease.
- Wiring here does not install that gateway, configure DNS/Access, or prove live OBS/graphics/watchdog execution. Verify with a protected, healthy gateway plus a real scheduled cleanup event before enabling preview rental.


### Validación antes de cobrar

El editor consulta en Vast la versión exacta de la plantilla antes de cotizar como habilitada y vuelve a comprobarla antes de solicitar el alquiler. El modo tiene que ser ENTRYPOINT nativo, con imagen fijada, configuración privada, sin mapeos de puertos y sin comandos que sustituyan el arranque. Si Vast no puede demostrarlo, no se llama a la operación de pago. Una respuesta perdida *después* de llamar a Vast conserva la reconciliación existente; no dispara un segundo alquiler.

La instancia asignada no equivale a un escritorio verificado. El panel oculta su enlace cuando falla el chequeo y lo vuelve a mostrar al recuperar una confirmación de la misma sesión. Producción sigue sin poder alquilar.
