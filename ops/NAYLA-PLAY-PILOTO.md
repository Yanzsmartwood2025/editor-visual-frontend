# Nayla Play · piloto privado (24 dic. 2026)

## Hechos verificados
- Una VM Ubuntu Desktop de Vast, RTX 3060 12 GB, 4 vCPU, 32 GB RAM, disco 75 GB, $0.102/h. Sin Oracle.
- Steam se autenticó por su interfaz oficial con la cuenta del propietario; Resident Evil 2 R.P.D. Demo se descargó (7.8 GB; pico de red 387.8 Mbps), junto con Proton Experimental, Linux Runtime y redistribuibles. La descarga terminó a 00:01 Quito; juego en ejecución a 00:11, nivel de comisaría.
- El enlace privado del piloto presentó la imagen real de la VM en noVNC. Se comprobó que los controles **PAUSA**, **INV.**, palanca izquierda y palanca derecha hacen cambios reales dentro del juego y que la cámara se detiene al soltar.
- La primera versión de la entrada WebSocket no llegó a conectarse. V2 usa POST al mismo origen y una ruta independiente en Cloudflare Tunnel; noVNC mantiene el vídeo. No es aún un benchmark de FPS, latencia desde móvil, audio o streaming WebRTC.

## Dependencias y arranque
Ubuntu X11 con `x11vnc novnc websockify xdotool python3`; instalar desde el repositorio oficial de la distribución. Ejecutar como el usuario que posee la sesión gráfica, con DISPLAY y XAUTHORITY válidos. El script `ops/nayla-touch-pilot.sh` recibe hostname y duración en segundos (60–7200). Antes de exponerlo:
1. Crear una sesión de acceso **solo para el jugador autorizado**, no un enlace público al escritorio. No reutilizar credenciales de Steam de otra persona.
2. Una ruta de túnel HTTPS con política Access que cubra todos los paths del hostname; `^/control$` al puerto local 6081 y el resto al 6080. Ambos servicios y VNC 5901 se enlazan a loopback. No abrir esos puertos a Internet.
3. Iniciar el juego en la pantalla que se usará. El servidor genera credenciales efímeras y las mantiene dentro de la página protegida, sin guardarlas en Git.
4. Verificar obligatoriamente vídeo, movimiento, cámara, pausa, inventario y liberación de teclas; no declarar producción lista con solo ver el menú.
5. Caducidad del servidor y límite de alquiler son **independientes**: destruir la VM mediante el proveedor al finalizar la duración aprobada, verificar que ya no existe y retirar rutas temporales. No dejar una GPU cobrando por la caducidad de la pantalla solamente.

## Próxima integración en producción
- `NaylaPlay.tsx` actualmente solo cotiza ofertas; `PlayCatalog.tsx` aún protege las acciones de juego. Conservar esa protección hasta un flujo completo de alquiler, preparación y cierre por API.
- Separar juego, jugador, oferta, arranque, sesión y cancelación. Usar niveles de precio y compatibilidad dinámica, no RTX 3060 fija.
- Crear una autorización de sesión privada con vencimiento de una o dos horas; una invitación distinta por jugador, autenticación individual de Steam, una única entrada de mando activa, revocación y cierre automático. No entregar este escritorio de propietario a terceros. La demo acepta licencia de uso personal; antes de un servicio comercial hace falta revisar licencias de Steam/juegos y los derechos para ofrecer juego en la nube.
- Una futura imagen reutilizable debe precargar sistema, drivers, Steam, Proton y los motores comprobados, pero no datos privados de cuenta. Descargas de juegos por las vías autorizadas del cliente. El juego puede retenerse en almacenamiento privado y verificado conforme a las condiciones de su licencia; no copiar las credenciales.
- Mejorar transporte a un flujo de video/audio de baja latencia (WebRTC con TURN o transporte equivalente), comparar FPS, bitrate, audio, pérdida de paquetes y latencia. Validar móvil real en horizontal; no confundir resolución con FPS.
- Para soporte: capturar inglés de los proveedores y traducir al español en interfaz; observar coste de cómputo, disco e ingreso/egreso sin esconder cargos.
