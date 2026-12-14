# Nayla: primera prueba de concierto

**No abrir un alquiler para validar la interfaz.** Mostrar primero proveedor, GPU concreta, tarifa por hora, estimación total, tiempo máximo y preparación esperada. Debe existir aprobación explícita para la oferta seleccionada. Un cambio de precio o de tarjeta exige otra aprobación. La estimación no es una garantía contractual del proveedor.

## Insumos y condiciones

- Foto oficial vertical de Aria, de cabeza a botas, con margen por encima y debajo, fondo verde uniforme y sin verde en el vestuario. Trabajar en el proyecto y chat correctos.
- Un fragmento propio o autorizado en MP3. Elegir un tramo que empiece cantando, incluya una consonante clara y una vocal sostenida. La prueba toma los primeros 3 o 5 segundos. El resultado debe mantener el audio aportado, no sustituirlo por una voz generada.
- Prompt de partida: «Aria canta siguiendo el audio. Plano fijo, alejado y de cuerpo entero, de la cabeza a las botas. Mantener el rostro, la trenza, el vestuario y el fondo verde uniforme. Gestos naturales, sin cortes ni zoom».
- [Wan 2.2 S2V-14B](https://github.com/Wan-Video/Wan2.2#run-speech-to-video-generation) es el motor propuesto para el piloto; sus [demos](https://humanaigc.github.io/wan-s2v-webpage/) muestran canto, pero no comprueban cómo saldrá Aria. La cámara y el verde se verifican en el resultado; no se garantizan por el prompt.

## Máquina y presupuesto

Cotizar una A100 de 80 GB completa como referencia inicial. H100 de 80 GB si el costo total previsto compensa el tiempo; H200 de 141 GB si el margen de memoria o una caché local justifican la diferencia. No sumar memoria entre tarjetas, no seleccionar una partición MIG ni usar una RTX 4090 para esta receta. Confirmar arquitectura, controlador, imagen CUDA/PyTorch, ancho de banda, disco y RAM física anunciados para **esa oferta**.

Los [pesos de S2V](https://huggingface.co/Wan-AI/Wan2.2-S2V-14B/tree/main) ocupan alrededor de 49 GB. A 200 Mb/s son unos 33 minutos teóricos de descarga antes de sobrecarga y carga del modelo; el arranque en frío se cobra. No usar el precio de la GPU de foto sin audio como precio de este piloto. No hay un benchmark comparable del tiempo real en A100/H100/H200 para este proyecto.

## Cómo aceptar el primer resultado

1. Confirmar que existe el MP4 en la Bóveda/R2 y que se puede descargar con la cuenta dueña.
2. Descargarlo al entorno de pruebas y usar `python scripts/check-concert-clip.py archivo.mp4 --seconds 3 --orientation portrait --green`. Comprueba pistas, duración, orientación y muestras del borde verde. No comprueba sincronía labial, identidad ni calidad visual.
3. Ver a velocidad normal y 0,5×. Revisar consonantes y vocales, rostro, pelo, vestuario, cuerpo entero, manos, pies, encuadre y estabilidad. Si el fondo varía, componer sobre verde fijo; no presentar un recorte incompleto como terminado.
4. Solicitar eliminación de la instancia temporal, confirmar ausencia por API y cotejar costo real tras la retirada. No borrar los resultados de R2. Registrar duración desde arranque, GPU exacta, tarifa, gastos de red/disco si existen y cualquier reintento.
5. Solo después ampliar duración o comparar con InfiniteTalk, usando los mismos insumos para no atribuirle al motor diferencias de audio o encuadre.

## Otros modos por validar independientemente

| Modo | Primera ruta a evaluar |
| --- | --- |
| Texto a video | Wan 2.2 TI2V-5B sin pasar una foto artificial. |
| Fotograma inicial y final | [Wan 2.1 FLF2V](https://github.com/Wan-Video/Wan2.1#run-first-last-frame-to-video-generation), recibe ambos fotogramas. |
| Referencias y edición/extensión | [VACE](https://github.com/ali-vilab/VACE), con imagen de referencia, video y máscara según el caso; una imagen del último fotograma no constituye extensión verificada. |
| Transferencia de movimiento | [Wan 2.2 Animate](https://github.com/Wan-Video/Wan2.2#run-character-animationreplacement), con un video conductor. |
| Preparación del audio | [Demucs](https://github.com/facebookresearch/demucs) separa voz e instrumental, pero no anima ni sintetiza. |
