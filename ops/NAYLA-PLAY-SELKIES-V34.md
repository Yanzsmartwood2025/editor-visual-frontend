# Nayla Play V3.4 — video Selkies y mando separado

**Estado: prototipo local, no producción ni despliegue en la RTX.** La sesión del 24 de diciembre confirmó por el usuario que el video del concierto llega al teléfono mediante Selkies, desde la misma RTX 3060 ubicada en Corea. No escuchó audio. El navegador cloud no recibió frames y no logró controlar la escena. No se confirmó una partida de RE2 a través de Selkies. La partida anterior con audio fue por la otra vía (VNC/MP4). No confundir conexión del servidor con reproducción WebRTC.

## Componentes
- `ops/nayla-touch-pilot-v34.sh`: opcionalmente recibe `NAYLA_SELKIES_URL` (HTTPS únicamente en el hostname privado del piloto), y `NAYLA_VIEW_MODE=game|concert`. El marco de Selkies lleva el video; los botones AJN conservan el endpoint autenticado de acciones y el mando Xbox estándar. El botón VNC de respaldo cambia de backend con una recarga, sin abrir dos streams en el mismo cliente. No guarda tokens en Git.
- Modo concierto oculta controles AJN y rechaza peticiones /control en el servidor. El iframe de Selkies sigue siendo una aplicación de escritorio del proveedor; no es una garantía de visor solo lectura en sentido de seguridad. La vista pública final requerirá transporte solo lectura.
- No se reutiliza HTML de una sesión anterior: PIN, token y vencimiento se generan juntos al inicio. Si la página carga Selkies, el indicador explica que la imagen requiere comprobación; cargar un iframe no verifica paquetes, audio ni FPS.
- El mismo control autenticado conserva watchdog, release en pérdida de foco, TTL, origen fijo, credenciales de sesión y validación de pulsos. Aislar esta pantalla de producción y mantener ambos hostnames detrás de Access del propietario. No publicar URLs con credenciales.

## Pruebas locales verificadas
`bash -n ops/nayla-touch-pilot-v34.sh`, `node ops/test-nayla-selkies-v34.mjs`, `python3 ops/test-nayla-selkies-controller-v34.py` (la última prueba genera un controlador temporal del script). Casos: iframe sin duplicar RFB, petición autenticada y liberación de teclas, alternancia de backend, caducidad, concierto sin entrada AJN, token/origen inválidos denegados y modo juego permitido. No se simuló ni aseguró el transporte de medios, latencia o compatibilidad del iframe con las cabeceras del proveedor.

## Próxima prueba E2E con autorización
1. Registrar llave SSH limitada antes de alquilar una VM; no intentar añadirla en caliente si el proveedor no lo admite. Usar esta vía para cambiar aplicación y recuperar control, independiente de Selkies. No pedir al usuario navegar con mouse en la interfaz del servidor.
2. Arrancar la aplicación elegida por la orden de sesión: Steam con AppID autorizado (licencia y descarga legal verificadas) o el concierto desde la URL del sistema. Realizar una inhibición temporal del salvapantallas comprobada; mantener el ingreso privado y retomar bloqueo al terminar. No confiar en llevar un comando de otra sesión.
3. Habilitar la V3.4 con las dos URLs privadas reales. Verificar que el iframe funciona detrás de Access; si el proveedor bloquea embedding, integrar su cliente oficial en una única aplicación siguiendo licencia/documentación, sin quitar protecciones. Verificar 720p/30, audio real de juego, mando y palancas/configuración táctil, RTT medido en Quito, latencia de entrada, bitrate y cierres. Ajustar CPU y codificador, no solo el modelo de GPU, y comparar con una región más cercana solo después de medir en la misma máquina.
4. Que el cierre automático destruya exactamente la instancia alquilada y retire rutas temporales. No gastar en otra prueba sin haber validado arranque y control.

Referencias: https://docs.selkies.io/latest/settings/ y https://developers.cloudflare.com/realtime/turn/. Utilizar TURN de Cloudflare con credenciales efímeras solo después de verificar compatibilidad, no confundir señalización HTTPS con relé de media.
