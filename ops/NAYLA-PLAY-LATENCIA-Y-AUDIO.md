# Nayla Play — diagnóstico de latencia y sonido (24/12/2026)

## Evidencia de la prueba
- Resident Evil 2 demo arrancó por Steam/Proton y su proceso utilizó memoria de la RTX 3060; la GPU no fue el cuello de botella observado durante el diagnóstico (20% de utilización, 2720 MiB de VRAM total).
- Host con 3 vCPU efectivos; top mostró 75% usuario, 18.3% sistema, 5% ociosidad. Juego, Xorg, VNC y Guacamole compiten por esos núcleos. La carga de 1 minuto fue 8.78.
- Escritorio y captura 1280×720; el juego enumeraba resolución interna 960×540, en ventana sin bordes al 100%. Configurar 1280×720 antes de iniciar Steam/juego y volver a verificar las resoluciones nativas.
- La señal del monitor PipeWire realmente contenía audio; apps del juego no silenciadas, salida a 100%. Muestra de 5 s: media -49.9 dBFS, pico -29.1 dBFS. Usuario confirmó ausencia audible en móvil. No considerar la pista AAC como prueba de entrega audible.
- Se confirmó in-game: rango dinámico Small, binaural Off, 30 FPS en lugar de Variable. Falta nueva validación física.
- V3.3: fragmentos MP4 por HTTPS y entradas HTTP, adecuado para diagnóstico, no como transporte final de gaming. Buffer de captura y cola de reproducción introducen retraso; VNC y Guacamole son herramientas de administración, no el modo de juego de producción.

## Reglas de la siguiente prueba (antes de alquilar)
1. Mantener la selección dinámica de GPU: no fijar modelo. Compatibilidad de encoder NVENC/AMF/VAAPI, memoria y juego; precio total y alternativa económica.
2. Filtrar también CPU efectiva (mínimo inicial 4 vCPU dedicados, preferir 6 si encaja en presupuesto), ancho de banda y región con latencia medida desde el cliente. No seleccionar por precio de GPU solamente.
3. Configurar resolución nativa 1280×720, 16:9 antes de iniciar Steam. Objetivo 30 FPS estables y escalar a 60 solo si hay margen.
4. Usar transporte WebRTC interactivo (H.264/Opus, canal de datos de entrada con secuencias, STUN/TURN autenticado). Cloudflare para HTTPS, autenticación/señalización y relé si necesario; el GPU remoto aún añade tiempo de propagación. Sin vídeo por fragmentos HTTP como modalidad final.
5. No mantener Guacamole/VNC enviando cuadros mientras juega un cliente. Cualquier fallback debe marcarse y no aprobarse para producción.
6. Control táctil y mando Xbox: verificar detección, ambas palancas, gatillos, teclas discretas, desconexión y liberación automática, sin asignar credenciales del jugador a otros usuarios. Para producción usar un mando virtual real por sesión, no solo emular teclas.
7. Preflight: encoder hardware funcional, audio estéreo no silenciado y captura con señal, CPU sin saturación, prueba de entrada, caducidad y corte automático. Medir RTT, pérdida/jitter, FPS, tiempo entrada→imagen y sincronía audio/imagen en móvil. Criterios iniciales: objetivo <150 ms entrada→imagen, 30 FPS estable, audio audible, sesión aislada. Si no cumple, no ofrecer al cliente como juego listo.
8. No prolongar alquileres para programar y probar cambios que se puedan validar localmente; cerrar instancia al final autorizado y dejar documentación sin secretos.

Este informe registra hallazgos y criterios técnicos, no una afirmación de que WebRTC o el mando físico estén ya verificados.

## Actualización: comparación con el concierto
- El propietario confirmó que ya recibió audio del juego tras ajustar 30 FPS, rango dinámico Small y binaural Off. Persistió retraso; no se confirmó mando físico.
- Steam y Resident Evil se cerraron y se abrió el concierto original de producción desde Chrome en la misma GPU. Se observaron cambios de cámara, focos, logos e instrumentos; no se inició una emisión externa. El navegador remoto mostró 34% GPU y 675 MiB VRAM, CPU 0% ociosa. Un proceso de actualización del sistema consume ~90% de un núcleo y procesos de escritorio/vista simultáneos compiten por CPU. El propietario confirmó que el concierto también es lento. Esto refuerza que el problema no se limita al motor del juego.
- Vista de concierto separada visualmente: ocultar .controls, .middle y .portrait solo en modo concierto, conservar botones de pantalla completa y video/audio. Se verificó visualmente y se mantuvo el piloto de juego intacto.
- La imagen del proveedor contiene /opt/selkies-gstreamer. Verificar versión/procesos/configuración concreta; no asumir que el módulo instalado ya funciona. Referencias oficiales: https://docs.selkies.io/ y https://developers.cloudflare.com/realtime/turn/ . Selkies es autohospedable; el relé TURN de Cloudflare solo cuando se necesita, revisar tarifa/consumo antes de habilitar. Usar credenciales TURN temporales por sesión y autenticar señalización; no exponer escritorios ni introducir credenciales en frontend. En la siguiente prueba, aprovechar este motor en vez de desarrollar una emisión HTTP improvisada. No afirmar compatibilidad del modelo instalado con el upstream actual hasta verificarla.

## Prueba Selkies nativo (antes del cierre)
- El portal de la GPU identificó Selkies Low Latency Desktop en el puerto interno 6100. Se conectó temporalmente a uno de los dos nombres de prueba ya protegidos con Access, sin tocar producción ni cambiar las reglas de propietario. La ruta HTTPS de diagnóstico respondió 200 y el cliente Selkies abrió.
- Señalización WebSocket de vídeo y audio se registró por separado; se negociaron pistas entrantes y completaron candidatos ICE. Resultado en navegador de prueba: conexión peer failed, 0 paquetes recibidos, 0 FPS. No es fallo de autenticación ni prueba de que la GPU carezca de encoder. El proveedor anuncia un TURN UDP propio; comprobar conectividad real TCP/TLS y UDP, credenciales efímeras, candidato seleccionado y pruebas desde red del cliente. No registrar direcciones, tokens ni claves de la sesión.
- No usar un túnel HTTP como sustituto de TURN. Mantener control de sesión y protección, usar conexión directa cuando sea viable, relé autorizado si falla. Comparar con el mismo escenario y repetir requisitos de CPU y RTT antes de alquilar más. Verificar 720p/30 FPS y sonido con estadísticas reales; 8 Mbps/60 fps es el valor inicial del cliente y no el perfil económico objetivo.
