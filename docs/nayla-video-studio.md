# Nayla Video Studio · alcance y pruebas
## Flujo de producción

Entrada recomendada: [AJNLIQ128 → Nayla Editor](https://ajnliq128.vercel.app/nayla) y luego **Generar → GPU → Video**. La portada transmite la sesión; abrir en otro navegador directamente el dominio del editor sin sesión vuelve a AJNLIQ128.

La herramienta montada hoy permite una fotografía JPG/PNG/WebP, 3 o 5 segundos, 704 × 1280 o 1280 × 704, y un MP4 a 24 fps sin audio. Calidad significa 30 o 50 pasos, no mayor resolución. El movimiento de cámara se pasa como texto, no se garantiza por un control de trayectoria. La vista del estudio y del Centro GPU aíslan la edición subyacente; salir no borra la línea de tiempo ni el proyecto.

La cotización de video se obtiene de Vast con una foto ya guardada en la Bóveda. Cotizar no reserva. Solo proceder tras aprobación del monto exacto, plazo, imagen, cargos de disco/red y política de retirada. Si cambia la oferta debe seleccionarse y aprobarse otra expresamente. La GPU de video con el contenedor actual necesita x86-64, una GPU, ≥24 GB VRAM por dispositivo, 64 GB de RAM, 80 GB de disco, CUDA anunciado ≥12.4 y SM 8.0–9.0; no usar GB10, tarjetas Blackwell con esta imagen, ni sumar VRAM de varios dispositivos. RunPod y Vultr forman parte de la infraestructura; no son proveedores de esta receta de video.

El resultado se espera en R2 y el trabajo registra la instancia para verificación y reintento. No se hizo un alquiler real. La tarifa estimada no equivale a factura ni prueba de ausencia de consumos. Verificar el ciclo pago, el MP4 guardado, la retirada efectiva por API y el costo final antes de considerar completo el flujo. Los discos separados de la instancia no se contratan en esta receta.

## Motores y siguientes pasos

| Opción | Uso comprobable en la documentación | Estado de esta integración |
| --- | --- | --- |
| [Wan 2.2 TI2V 5B](https://github.com/Wan-Video/Wan2.2#run-text-image-to-video-generation) | Admite texto e imagen; la receta oficial indica 24 GB con offload. Los [pesos Diffusers](https://huggingface.co/Wan-AI/Wan2.2-TI2V-5B-Diffusers/tree/main) ocupan ~34 GB. | Solo fotografía a video conectada; falta prueba con alquiler. |
| [Wan 2.2 T2V/I2V A14B](https://github.com/Wan-Video/Wan2.2) | Recetas distintas; la ruta oficial simple indica 80 GB para GPU única. | No conectado a la interfaz. |
| [Wan 2.2 S2V](https://github.com/Wan-Video/Wan2.2#run-speech-to-video-generation) | Foto y audio, incluyendo ejemplo de canto; usa 80 GB en la receta oficial de GPU única, [pesos ~49 GB](https://huggingface.co/Wan-AI/Wan2.2-S2V-14B/tree/main). | Primer candidato para concierto. No conectado; no usar la GPU del 5B para presupuestarlo. |
| [Wan Animate](https://github.com/Wan-Video/Wan2.2#run-character-animationreplacement) | Foto más video conductor para transferir interpretación; [~72 GB de pesos](https://huggingface.co/Wan-AI/Wan2.2-Animate-14B/tree/main). | Pendiente; no reemplaza el sincronizador a partir de audio. |
| [InfiniteTalk](https://github.com/MeiGen-AI/InfiniteTalk) | Video dirigido por audio, 480p/720p, basado en Wan 2.1 I2V. Hay optimizaciones, no un mínimo universal de VRAM documentado. | Próximo comparativo si S2V conserva mal el personaje. |
| [MuseTalk](https://github.com/TMElyralab/MuseTalk/blob/main/README.md) | Sincronización del rostro sobre video existente. El proyecto documenta una prueba con 4 GB, no para crear el plano corporal completo. | Alternativa de posproducción; revisar permisos de pesos y datos (HDTF). |
| [Demucs](https://github.com/facebookresearch/demucs) | Separa voces/instrumental; CPU o GPU, no genera imagen ni movimiento. | Preparación opcional del audio, sin ejecución integrada. |

Las cuantías de almacenamiento listadas son pesos publicados, no espacio total de instalación. Wan y los pesos propios de InfiniteTalk se publican con Apache 2.0; Demucs con MIT. Revisar licencia exacta del checkpoint, dependencias, datos e insumos autorizados antes de publicar. Para Blackwell se requiere un stack compatible, no basta elegir una tarjeta por su VRAM: [matriz NVIDIA](https://docs.nvidia.com/datacenter/tesla/drivers/latest/cuda-toolkit-driver-and-architecture-matrix.html).

[Google Flow](https://support.google.com/flow/answer/16353334?hl=es-419) separa los modos y [filtra capacidades por modelo](https://support.google.com/flow/answer/16352836?hl=es-419). [Hedra](https://www.hedra.com/docs/pages/app/troubleshooting/faq) usa foto + audio para el avatar; [OmniHuman 2.0 alojado](https://fal.ai/models/bytedance/omnihuman/v2/api) también recibe foto y audio. No se hizo una prueba comparativa con la misma foto y sonido, por lo que no hay clasificación de calidad ni costos por clip confirmados.

## Primera prueba de concierto a autorizar

Una foto oficial de Aria de pies a cabeza y un MP3 con la voz cantada clara. Empezar con 5–8 segundos, cámara fija y un vector de pose suave si hace falta. Verificar el rostro, ojos, vestuario, trenza, proporción, gestos, sincronía de labios, talones visibles y estabilidad. Comprobar que el fondo sea uniforme cuadro a cuadro: si el modelo lo varía, recortar y recomponer sobre un verde fijo, conservando los bordes finos. Comparar con el mismo fragmento y encuadre en otro motor; medir tiempo total desde el arranque, salida guardada, gasto real y retirada. No alquilar hasta que limpieza, límites y autorización se hayan verificado.
