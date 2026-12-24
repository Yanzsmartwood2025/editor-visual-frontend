# Nayla Play — piloto audiovisual del 24 de diciembre de 2026

## Resultado comprobado
- Resident Evil 2 R.P.D. Demo, AppID 1168280; instalación legal en Steam/Proton Experimental.
- RTX 3060 12 GB: `nvidia-smi` mostró `re2.exe` (2.341 MiB de VRAM). No confundir el indicador 0 GB del menú del juego con la medición del controlador.
- El host tenía 3 vCPU disponibles; una actualización automática atascada consumía ~97% de un núcleo. Se terminó únicamente ese proceso en la instancia temporal tras comprobar que no tenía procesos hijos de instalación; `dpkg --audit` no informó anomalías. No se desactivaron actualizaciones permanentemente.
- Escritorio verificado 1280×720; juego en ventana sin bordes 16:9. La resolución interna inicial 1024×768 provocaba el formato cuadrado; revisar la resolución interna antes de certificar nitidez.
- FFmpeg 4.4.2 de Ubuntu instalado. V3.2 transmitió efectivamente H.264/NVENC y AAC estéreo a través del dominio protegido: navegador mostró 1280×720, readyState 4, reproducción activa y muted=false. V3.3 añade el z-index correcto del HUD, verificado in situ. El registro AAC mostró una corrección de DTS; probar sincronía/percepción del audio en el teléfono.
- Botón Pausa y desplazamiento táctil comprobados. El flujo audiovisual aún mostró retraso considerable; no presentar como streaming comercial de baja latencia. Prueba física Xbox One pendiente del usuario.

## Configuración
`ops/nayla-touch-pilot-v33.sh`: servidor HTTP local 6081, noVNC local 6080 y x11vnc local 5901. El túnel de acceso privado encamina ^/(control|media)$ a 6081 y el resto del host de escritorio a 6080. Nunca publicar esos puertos directamente. El POST /media valida Origin y el mismo token efímero del POST /control. GET /media no sirve video. Sin secretos en Git. El TTL del enlace se aplica en el servidor, la máquina de alquiler tiene un cierre independiente.

La primera versión GET con encabezado personalizado devolvió 403; la aplicación recibió la solicitud pero no autenticó el encabezado. Se reemplazó por POST JSON con la misma autenticación de los mandos, manteniendo Cloudflare Access.

### Mando estándar Xbox / Gamepad API
- Izquierda y cruceta = WASD; derecha = cámara ratón relativo.
- A = interactuar, B = volver, X = recargar, Y = inventario.
- LT = apuntar; RT = disparar; RB o pulsar palanca izq. = correr.
- Start = pausa; Back = mapa.
- Pulsaciones discretas se encolan y numeran. Watchdog libera botones tras inactividad. Requiere que Chrome reconozca el mando con mapping standard (algunos Xbox One originales no tienen Bluetooth, usar USB/OTG si corresponde). No probado físicamente.

## Siguiente fase, sin anunciar producción
1. Medir tiempo de entrada a fotograma, jitter, FPS, carga GPU/CPU, tráfico y sonido audible en teléfono. Elegir host más próximo a Ecuador y con al menos 4 vCPU útiles; evitar sobrecarga durante partida.
2. H.264 fragmentado permite comprobar audio/video, pero puede acumular latencia. Sustituir flujo definitivo por WebRTC hardware + puerta de enlace autenticada, ICE/TURN autorizados, adaptación de bitrate, audio sincronizado y canal de input persistente.
3. Dar un enlace firmado por sesión (duración elegida 30/60/120 min), autenticación propia, sesión aislada y sin compartir la sesión Steam del administrador. El cliente debe usar sus propios derechos/credenciales; revisar licencias de oferta comercial.
4. Preparar imagen reutilizable con Steam/Proton y dependencias antes del alquiler; caché de juegos con permisos, sin credenciales ni datos personales. Selección de tarjetas por precio, compatibilidad, CPU, ubicación, encoder y disponibilidad.
5. Cierre automático y comprobación de facturación; no abrir alquiler adicional por reintentos sin límite.
