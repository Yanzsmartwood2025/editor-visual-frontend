# Nayla Play · WebRTC staging (24 Dic 2026)
## Estado
- Piloto anterior Resident Evil 2: Selkies 2.3.1 WebSocket vía Cloudflare Tunnel; mando Xbox y sonido confirmados por Juan. Conservar controles.
- Nueva plantilla candidata: WebRTC UDP con puerto único 59000; ICE policy all (prefiere ruta viable, STUN directo y TURN cuando lo requiera ICE), modo dual habilitado (WebSocket como alternativa). La selección automática de WebSocket tras fallo ICE **no está comprobada**: verificar UI o implementar fallback controlado.
- Cloudflare TURN staging: clave creada en el account y JSON de keyId/secret guardado en Secrets Store AJN_NAYLA_PLAY_TURN_STAGING, scope workers. Nunca exponer token maestro a GPU/cliente. No hay Worker público nuevo, no se emitieron credenciales reales ni alquiló GPU.
- Backend: integrar prepareRtc solo después de verificar identidad/orden vigente y reservar tráfico agregado en registro duradero; bind Secrets Store, entregar únicamente ICE de vida limitada al guest por canal privado. Revocar credenciales al finalizar. No usar lógica no autenticada ni confiar en campos del cliente.
- Vast: reservar UDP 59000 con -p 59000:59000/udp. Verificar mapeo real; no fijar IP externa ni asumir mismo puerto si proveedor remapea. STUN y TURN son alternativas. HTTP Selkies queda 127.0.0.1 + Basic Auth + Access. Sin claves en repositorio.
- El hard deadline ahora es explícito, recuperado incluso de /etc/environment; no se usa timeout 1800 por defecto. Aún falta integrar extensión dinámica autorizada con un reloj autoritativo y revocación. No ampliar alquiler ni prometer que la sesión se prolonga sin el control-plane. Mantener cierre de proveedor, límites de bytes y fallo seguro.
- Perfil inicial 1280x720, 30 fps, H264 3 Mbps adaptativo; comparar 60 fps a misma ruta. 1080p/4K deben ser perfiles independientes validados, no prometerlos en esta prueba.
## Aceptación próxima prueba real
1. Rentar únicamente con presupuesto y confirmación válidos. Verificar coste/puerto/Steam; misma cuenta del usuario, sin compartir contraseña. Mando físico y táctil, audio.
2. Capturar estadísticas Selkies: ruta (host/srflx/relay), RTT, FPS render vs cliente, bitrate/pérdida; primero WebRTC directo, luego TURN si no queda otra, y WebSocket de respaldo. Comparar 3 min con el mismo juego, GPU y región. No presentar conexión local como prueba Quito.
3. Comprobar reconexión, pérdida del túnel, extensión con mismo contrato sin caída y cierre; verificar ausencia de alquiler. Guardado de partidas antes de destrucción (Steam Cloud o copia R2 privada, aún pendiente).
4. Mantener enlace estable 24 h mediante portal/control-plane, GPU solo durante sesión pagada. No publicar staging ni vender sesiones hasta comprobar licencias y E2E.
## Pruebas
`node ops/test-nayla-webrtc-lease.mjs` pasó 15 grupos simulados (incluye bloqueo por presupuesto, autenticación, listas de hosts, TTL, no exposición del secreto maestro). Bash y scripts embebidos: sintaxis válida; cuatro fixtures de entrada de guest exitosos incluidas negativas. No hay prueba de WebRTC real con GPU ni TURN de red.
Referencias: https://github.com/selkies-project/selkies/blob/2.3.1/docs/firewall.md · https://developers.cloudflare.com/realtime/turn/generate-credentials/ · https://docs.vast.ai/linux-virtual-machines
