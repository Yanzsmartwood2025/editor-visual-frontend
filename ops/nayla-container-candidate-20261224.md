# Nayla Play: candidato a escritorio en contenedor
Estado: manifiesto oficial verificado, no desplegado ni probado con GPU.
Fecha 24 diciembre 2026.

## Base reproducible
Imagen AMD64: ghcr.io/selkies-project/selkies-glx-desktop@sha256:75d85a49134cd40c72342d866ac6465637a9aa3d94cf1719b093b0c98a1bcfec
Manifiesto multi-arquitectura: sha256:964e7b024647a7c85eb0abd49fd024efc0ef3786886d39590d2faee930d454bb
Registro GHCR consultado: 40 capas, 2.688 GB comprimidos; configuración creada 2026-12-22T23:02:17Z, entrypoint /etc/container-entrypoint.sh, puerto 8080/tcp.
La imagen incluye KDE/Steam/Wine, audio y soporte de mandos según documentación oficial; no incluye juegos ni cuentas de usuario. Puede requerir descarga del driver/cliente Steam; el tamaño transferido y el tiempo dependen de caché y host.

## Requisitos para una nueva prueba
- NVIDIA Container Toolkit >= 1.20.1 y capacidades gráficas, vídeo, display, compute y utility; nunca modo privileged.
- Entrada nativa de la imagen (no reemplazarla con el script systemd de VM); 2 GB de memoria compartida. Si el proveedor no puede garantizar estas opciones en el runtime contratado, rechazar antes de alquilar.
- Preferir 16–32 GB de RAM total y >=8 GB VRAM en perfil diagnóstico; no fijar modelo de tarjeta.
- Acceso HTTPS privado con autenticación; no publicar puertos sin autenticar. Generar credenciales distintas por sesión, nunca ponerlas en la imagen. No contar la URL de 24h como 24h de alquiler.
- Iniciar con WebSocket; probar WebRTC/TURN aparte si su API está autorizada y el costo calculado.
- Confirmar NVIDIA y dispositivo GPU, EGL/GLX/Vulkan, NVENC, audio PipeWire, video decodificado cambiante y no negro; comprobar táctil y gamepad. No descarga de Steam ni ejecución de juego antes de salir de diagnóstico.
- Calcular presupuesto incluyendo hasta 2.688 GB de imagen comprimida más driver y margen, y límites de transferencia; si hay caché, no prometer costo cero.
- Mantener cierre obligado por límite de tiempo y presupuesto (proveedor + segundo control independiente). Los fallos de GPU DMA, arranque, acceso y transmisión tienen categorías distintas.

## Base primaria
https://docs.vast.ai/linux-virtual-machines
https://docs.vast.ai/guides/templates/introduction
https://github.com/selkies-project/docker-selkies-glx-desktop/blob/main/README.md
https://github.com/selkies-project/selkies/blob/main/docs/components/input-interposer.md

No se ha ejecutado un contenedor desde esta computadora (motor Docker/Podman no disponible). No promueve este candidato a producción.
