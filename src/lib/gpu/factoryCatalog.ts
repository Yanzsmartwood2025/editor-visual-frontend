export type FactoryMotor = { id: string; name: string; task: string; compute: 'CPU' | 'GPU' | 'CPU/GPU' | 'Windows/GPU'; state: 'integrated' | 'prepared' | 'conditional'; detail: string };
export const factoryCatalog: readonly FactoryMotor[] = [
 {id:'remotion',name:'Remotion',task:'Composición y exportación',compute:'CPU',state:'integrated',detail:'Código existente; render actual no verificado.'},
 {id:'flux-klein',name:'FLUX.2 Klein 4B',task:'Generación de imágenes',compute:'GPU',state:'prepared',detail:'Receta preparada; pesos e inferencia pendientes.'},
 {id:'qwen-image-edit',name:'Qwen Image Edit 2511',task:'Edición y referencias de imagen',compute:'GPU',state:'prepared',detail:'Receta preparada; pesos e inferencia pendientes.'},
 {id:'wan-ti2v',name:'Wan 2.2 TI2V',task:'Foto a video',compute:'GPU',state:'integrated',detail:'Código existente; 3/5 segundos en editor. Ejecución actual no verificada.'},
 {id:'wan-s2v',name:'Wan 2.2 S2V',task:'Foto y audio a video',compute:'GPU',state:'conditional',detail:'Código existente; habilitación, pesos y ejecución actuales no verificados.'},
 {id:'skyreels-v3',name:'SkyReels V3',task:'Referencia y extensión de video',compute:'GPU',state:'prepared',detail:'Experimental; pesos, licencia y ejecución pendientes.'},
 {id:'ace-step',name:'ACE-Step 1.5',task:'Música',compute:'GPU',state:'integrated',detail:'Código existente; ejecución actual no verificada.'},
 {id:'qwen3-tts',name:'Qwen3-TTS',task:'Voz y locución',compute:'GPU',state:'prepared',detail:'Receta preparada; voces y ejecución pendientes.'},
 {id:'demucs',name:'Demucs',task:'Separación de pistas',compute:'CPU/GPU',state:'prepared',detail:'Receta preparada; prueba real pendiente.'},
 {id:'faster-whisper',name:'Faster Whisper',task:'Transcripción de audio',compute:'CPU/GPU',state:'prepared',detail:'CPU posible; prueba de transcripción real pendiente.'},
 {id:'matchering',name:'Matchering',task:'Masterización por referencia',compute:'CPU',state:'prepared',detail:'CPU posible; pruebas con música real pendientes.'},
 {id:'triposr',name:'TripoSR',task:'Imagen a 3D',compute:'GPU',state:'integrated',detail:'Código existente; ejecución actual no verificada.'},
 {id:'metahuman',name:'MetaHuman (Windows)',task:'Personajes 3D realistas',compute:'Windows/GPU',state:'conditional',detail:'Ruta Windows/Unreal aparte; configuración y GPU pendientes.'},
];
export const factoryStateLabel = {integrated:'Código integrado',prepared:'Receta preparada',conditional:'Configuración pendiente'} as const;
