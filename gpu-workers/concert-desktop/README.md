# Escritorio temporal para el ensayo del concierto

Conserva la imagen oficial de **Vast Linux Desktop Container**, el portal autenticado y su configuración original de audio y escritorio. Verifica la etiqueta/digest contra la plantilla publicada antes de habilitar un arranque real. La imagen oficial amd64 incluye Chrome y Firefox; `bootstrap.sh` instala OBS Studio si falta. Usa APT de Ubuntu (no PPAs ni descargas de binarios de OBS). No inicia transmisión, no abre puertos, no guarda claves, no toca el editor ni el concierto, no monta volúmenes persistentes.

## Integración / límites

- Ejecutar el script como root en el provisionamiento y abrir navegador y OBS como el usuario del escritorio, nunca como root. No usar `--no-sandbox`, ni abrir VNC, OBS WebSocket o depuración remota a Internet.
- Mantener `ENABLE_AUTH=true` y la configuración autenticada del portal. No sobreescribir `AUTH_EXCLUDE` para exponer el escritorio. No enviar claves Vast/TikTok/R2 al contenedor. La API de control debe registrar la instancia y verificar su eliminación incluso si falla la instalación. El script solo controla el entorno local y sus tiempos de instalación, no el contrato Vast.
- La máquina y el almacenamiento son temporales; no guardar tokens de cuenta o activos originales en el entorno. Si hace falta sonido de la aplicación con sesión, usar solo sesión autorizada; no pegar credenciales en el script.

## Prueba de aceptación (no transmitir)

1. Entrar al portal autorizado desde el Tecno, abrir Chrome e inspeccionar `chrome://gpu`: comprobar que WebGL usa NVIDIA y no SwiftShader/llvmpipe. El listado `nvidia-smi` no demuestra que Chrome renderice con la GPU. Si la aceleración no funciona, no ocultar el fallo cambiando el navegador a modo inseguro.
2. Abrir únicamente el ensayo normal: https://aria-llm.vercel.app/studio/ensayo-80s. Ver animación, botones, música y dos voces (el material privado necesita sesión autorizada); el modo normal del concierto no cambia. OBS: Ajustes → Vídeo → lienzo y salida **720 × 1280**, **30 FPS**. Usar captura de ventana/pantalla y audio del escritorio, no la fuente «Navegador» como sustituto del Chrome acelerado. Configurar el encoder H.264 NVENC solo si aparece y pasa una grabación.
3. Grabar 5 min en local, preferentemente MKV. Mantener «Iniciar transmisión» intacto. Probar controles desde Android, cambios de luces, voz/música, cuadros perdidos en OBS y sincronización. Calificar el resultado solo por lo comprobado. Si no hay NVIDIA en Chrome, no aparece un encoder utilizable, falta audio, o la latencia molesta, registrar qué faltó y cerrar la máquina sin abrir un vivo.
4. Conservar únicamente el resultado acordado si procede; al terminar, la API destruye la instancia (no simplemente la detiene) y verifica que no quedan instancia ni discos de prueba.

Fuente: [Vast Linux Desktop](https://github.com/vast-ai/base-image/tree/main/derivatives/linux-desktop), [Vast Base Image](https://github.com/vast-ai/base-image), [OBS codificación por hardware](https://obsproject.com/kb/hardware-encoding).

## Perfil OBS del concierto

Después del chequeo del bootstrap, ejecuta `bash open-obs-concert.sh` como usuario del escritorio. El perfil parte en **720 × 1280 / 30 fps**, AAC estéreo y grabación local MKV, sin configurar destino LIVE ni clave. Conserva cambios del operador al reabrir. La plantilla revisada debe empaquetar el launcher junto al bootstrap antes de la primera prueba de Vast. Comprueba qué fuente de ventana y audio presenta la sesión real, y habilita NVENC solo si lo detecta y supera una grabación. Si se usa LIVE Studio en Windows, el OBS de Linux queda como herramienta de prueba, no como segundo codificador del directo.

### Abrir ensayo en 9:16

El acceso `bash open-stage-portrait.sh` solicita una ventana Chrome de **720 × 1280** sin barra de direcciones, solo para el ensayo normal. No modifica el escritorio general ni lanza un directo. Ejecútalo desde la sesión gráfica sin privilegios. Si el escritorio remoto no tiene 1280 píxeles de alto o el gestor recorta la ventana, usa una resolución que le deje espacio; no estires la señal en OBS para corregirla. Verifica con el borde completo de la carta de prueba y comprueba pantalla y audio desde Windows. El perfil de salida de OBS queda en 9:16 independientemente del tamaño del escritorio.

## Plantilla: OBS y nuestra página, sin horarios

La plantilla privada utiliza la imagen oficial Linux Desktop y su cuenta gráfica `user`. Añade `PROVISIONING_SCRIPT` con la URL de `provision-obs-page.sh` fijada a un commit del repo (nunca a una rama móvil). Ese instalador descarga los dos lanzadores del mismo commit, verifica su sintaxis, instala OBS desde Ubuntu si aún no está, y registra una sesión separada en el Supervisor de Vast. Abre OBS con el perfil vertical y Chrome con el ensayo de AJN-LIQ-128. Si el operador necesita la sala normal, puede abrirla manualmente o seleccionar `AJN_STAGE_MODE=concert` en la plantilla al siguiente arranque. No programar horas, no solicitar otra máquina, no iniciar TikTok, ni exponer VNC o el control remoto de OBS. El acceso HTTPS al escritorio es una comprobación diferente.

En el primer encendido comprueba que ambos programas se abren, que OBS recibe la ventana correcta y que su medidor recibe audio. Una vez verificado, prueba un clip privado; el perfil no configura destino ni exporta nada por sí solo. El navegador puede ajustar la ventana si la pantalla virtual no tiene alto suficiente; valida el encuadre 9:16 antes de publicar contenido.

### Acceso temporal de prueba con PIN

Como prueba, no para producción, la plantilla privada puede definir un único `AJN_PILOT_EMAIL` en Vast (no en Git). No mapear públicamente el puerto interno 16100. El instalador verifica la suma publicada de cloudflared y exige `--allowed-mail`; no hay fallback sin autenticación. Selkies debe elegir WebSockets para que imagen y audio se prueben por la misma conexión. No se tunela el portal de administración ni Jupyter. La URL temporal se lee en los registros de la instancia y se comparte solo con el operador. Antes de meter una cuenta, verificar que un navegador sin sesión ve únicamente la pantalla de PIN y que el escritorio no es accesible sin autenticar. El túnel termina al destruir la instancia. No habilita las reservas en producción ni reemplaza a un túnel permanente con dominio.

### Perfil separado para editar MetaHuman

El escritorio OBS/Chrome de 32 GB no es el perfil para Unreal. No programes una descarga de Unreal en esa instancia. Para la prueba prepara la instalación oficial de Linux, los **MetaHuman Creator Core Data** y una caché privada persistente. Antes de alquilar, calcula el tamaño del ZIP, la instalación descomprimida y el espacio para el proyecto; cotiza el disco y tráfico de la oferta, no solo el precio de la GPU. Selecciona un equipo que cumpla la recomendación actual de Epic (GPU de clase RTX 3070 con al menos 8 GB de VRAM, 32 GB de RAM y suficiente CPU), sujeto al tope autorizado. Linux usa Vulkan; no necesita instalar DirectX para este flujo.

En el escritorio ejecuta `bash check-metahuman-workstation.sh /ruta/a/Unreal`. Es una comprobación no destructiva; no instala, no activa servicios y no transmite. No equivale a confirmar que Creator funciona. Luego verifica que Creator abra con sus Core Data y que se puedan ajustar y guardar rasgos, ensamblar y reabrir el personaje. Guarda el proyecto editable fuera de la instancia y verifica que se pueda abrir desde el respaldo antes de finalizar la sesión. Usa primero un solo personaje y conserva aparte las referencias y los moldes originales.

Fuentes: [requisitos de MetaHuman](https://dev.epicgames.com/documentation/en-us/metahuman/metahuman-hardware-requirements-in-unreal-engine) y [guía de instalación de Creator](https://dev.epicgames.com/documentation/metahuman/getting-started-with-metahuman-creator-in-unreal-engine).

## Prueba privada de reconexión: validación antes de alquilar

- La imagen `vastai/linux-desktop:cuda-12.9-ubuntu24.04-2026-10-23` debe usar **Docker ENTRYPOINT**. No elegir SSH ni Jupyter: Vast puede sustituir el arranque de la imagen, dejar habilitado el terminal y no ejecutar el escritorio, Supervisor ni `PROVISIONING_SCRIPT`. Se observó ese comportamiento en la prueba del 20 de diciembre. Confirma el modo en el formulario y verifica que el comando generado no contenga `--ssh` ni `--jupyter` antes de presionar Rent. El modo no se cambia modificando una plantilla después de alquilar.
- No mapear puertos públicos; mantener `ENABLE_AUTH=true`. Fijar `PROVISIONING_SCRIPT` a un commit comprobado. Inyectar la credencial temporal únicamente en el entorno privado de la prueba y retirarla al cerrar. Validar un perfil de oferta con una instancia, precio y caducidad aprobados.
- No presentar el panel estático ni el estado `running` de Vast como escritorio listo: comprobar conexiones de Cloudflare por HTTP/2, respuesta real del escritorio, socket de Selkies con imagen, y sonido de OBS. Forzar un corte controlado, verificar que vuelve la misma sesión y grabar un minuto del concierto real antes de habilitar cualquier flujo en producción.

### Resultado de la validación en Vast

El arranque nativo con la RTX 3060 levantó OBS y produjo cuatro conexiones sanas del túnel. Después de reiniciar la misma instancia se registraron cuatro conexiones nuevas. Aun así, el navegador no llegó a Selkies.

**Workers VPC no funciona con HTTP/2**: [Cloudflare requiere QUIC para Workers VPC](https://developers.cloudflare.com/workers-vpc/configuration/tunnel/). Que el túnel aparezca conectado con TCP no demuestra conectividad al servicio. No volver a alquilar para repetir esa combinación. Para HTTP/2 usar un hostname privado protegido por Access en una zona administrada, o validar primero un relay autenticado sobre WebSocket HTTPS en modo de prueba. No publicar el escritorio, VNC o el control de OBS. El criterio de aprobación sigue siendo ver imagen, recuperar el escritorio después de un corte y capturar un minuto real con sonido.

### Prueba HTTPS privada sin GPU

El 20 de diciembre pasó la prueba de transporte en Cloudflare y en Chrome: imagen JPEG sintética A recibida byte por byte, imagen anterior retirada después del corte, e imagen distinta B recibida al volver. El visor no puede publicar ni el publicador leer; ambos usan credenciales distintas. El servicio de prueba ya fue retirado. El código `https-frame-probe.mjs` solo transporta imágenes recientes y no reenvía puertos ni comandos; `node --test test-https-frame.mjs` comprueba las reglas de acceso, formato y caducidad. Para la prueba entre dos máquinas todavía falta conectar el publicador externo del escritorio; no se probó control interactivo, audio ni grabación con esta vía.
