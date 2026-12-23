export type Mode='tts'|'stt'|'change'|'clone'|'isolate'|'effects'|'dialogue'|'music'|'cover'|'repaint'|'stems'|'master'|'clean';
export type App={id:string;name:string;engine:'api'|'gpu'|'cpu';model:string;docs:string;modes:Mode[];note:string};
export const APPS:App[]=[
{id:'cartesia',name:'Cartesia',engine:'api',model:'Sonic / Ink',docs:'https://docs.cartesia.ai/api-reference/tts/bytes',modes:['tts','stt','clone'],note:'Sonic acepta ID de voz string. Voice Changer retirado 20/08/2026, no tiene reemplazo. Falta prueba autorizada de TTS/STT/clon.'},
{id:'elevenlabs',name:'ElevenLabs',engine:'api',model:'Multilingual / Scribe / Music',docs:'https://elevenlabs.io/docs/api-reference',modes:['tts','stt','change','clone','isolate','effects','dialogue','music'],note:'Adaptador existente; diálogo de una sola voz, música solo prompt. Prueba pendiente.'},
{id:'deepgram',name:'Deepgram',engine:'api',model:'Aura-2 / Nova-3',docs:'https://developers.deepgram.com/reference/text-to-speech/speak-request',modes:['tts','stt'],note:'Adaptador existente; devuelve texto sin tiempos; prueba pendiente.'},
{id:'ace',name:'ACE-Step 1.5',engine:'gpu',model:'2B Turbo + LM 0.6B',docs:'https://github.com/ACE-Music/ACE-Step-1.5/blob/main/docs/en/API.md',modes:['music','cover','repaint'],note:'Ruta antigua solo instrumental 15/30/60 s. Worker y edición nuevos sin verificar.'},
{id:'qwen',name:'Qwen3-TTS',engine:'gpu',model:'0.6B CustomVoice / Base',docs:'https://github.com/QwenLM/Qwen3-TTS',modes:['tts','clone'],note:'Receta local, sin endpoint confirmado; voz hablada, no canto.'},
{id:'demucs',name:'Demucs',engine:'gpu',model:'htdemucs_6s',docs:'https://github.com/facebookresearch/demucs',modes:['stems'],note:'Sin endpoint AJN probado. Separación de seis pistas.'},
{id:'whisper',name:'Faster Whisper',engine:'gpu',model:'small / large-v3',docs:'https://github.com/SYSTRAN/faster-whisper',modes:['stt'],note:'Sin endpoint AJN; transcripción con tiempos por palabra prevista.'},
{id:'matchering',name:'Matchering',engine:'cpu',model:'2.0.6',docs:'https://github.com/sergree/matchering',modes:['master'],note:'Mastering DSP con una referencia, no generación IA; pendiente de conectar.'},
{id:'deepfilter',name:'DeepFilterNet',engine:'cpu',model:'DeepFilterNet3',docs:'https://github.com/Rikorose/DeepFilterNet',modes:['clean'],note:'Voz hablada 48kHz, no música completa; pendiente de conectar.'},
{id:'rvc',name:'RVC',engine:'gpu',model:'Modelo vocal autorizado',docs:'https://github.com/RVC-Project/Retrieval-based-Voice-Conversion-WebUI',modes:['change'],note:'Voz cantada existente; no compone letra. Modelo propio/consentido pendiente.'},
];
export const LABEL:Record<Mode,string>={tts:'Texto a voz',stt:'Transcribir',change:'Cambiar voz',clone:'Clonar voz',isolate:'Aislar voz',effects:'Efecto sonoro',dialogue:'Diálogo',music:'Crear música',cover:'Cover',repaint:'Editar tramo',stems:'Separar pistas',master:'Masterizar',clean:'Limpiar voz'};
export const needsInput=(m:Mode)=>['stt','change','clone','isolate','cover','repaint','stems','master','clean'].includes(m);
export const needsText=(m:Mode)=>['tts','dialogue'].includes(m);
export const needsPrompt=(m:Mode)=>['music','effects','cover','repaint'].includes(m);
export const initial={text:'',prompt:'',language:'es',voice:'',lyrics:'',instrumental:true,duration:30,start:0,end:10,source:'',reference:'',consent:false,loop:false,influence:0.3};
export type Form=typeof initial;
export function validate(app:App,m:Mode,f:Form):string[]{
const e:string[]=[];
if(!app.modes.includes(m))e.push('Herramienta incompatible.');
if(needsText(m)&&(!f.text.trim()||f.text.length>(app.id==='deepgram'||m==='dialogue'?2000:10000)))e.push('Texto requerido y dentro del límite.');
if(needsPrompt(m)&&(!f.prompt.trim()||f.prompt.length>3000))e.push('Descripción requerida (hasta 3000 caracteres).');
if(needsInput(m)&&!f.source)e.push('Selecciona audio.');
if(m==='master'&&(!f.reference||f.reference===f.source))e.push('Referencia distinta requerida.');
if(['clone','change'].includes(m)&&!f.consent)e.push('Confirma derechos y consentimiento.');
if(m==='change'&&!f.voice.trim())e.push('Identifica la voz de salida.');
if(m==='repaint'&&(!Number.isFinite(f.start)||!Number.isFinite(f.end)||f.start<0||f.end<=f.start))e.push('Intervalo inválido.');
if(m==='effects'&&(!Number.isFinite(f.duration)||f.duration<.5||f.duration>30||f.influence<0||f.influence>1))e.push('Duración/influencia inválidas.');
if(app.id==='ace'&&m==='music'&&(!Number.isFinite(f.duration)||f.duration<10||f.duration>180))e.push('Duración piloto: 10–180s.');
if(app.id==='ace'&&m==='music'&&!f.instrumental&&!f.lyrics.trim())e.push('Escribe letra propia o autorizada.');
return e;
}
export function prepare(app:App,m:Mode,f:Form){
const errors=validate(app,m,f);if(errors.length)throw Error(errors.join(' '));
return {schema:'ajn.audio.draft.v1',app:app.id,engine:app.engine,mode:m,model:app.model,execution:'blocked',...(needsText(m)?{text:f.text}:{}),...(needsPrompt(m)?{prompt:f.prompt}:{}),...(['tts','stt','clone','dialogue'].includes(m)?{language:f.language}:{}),...(needsInput(m)?{source:f.source}:{}),...(m==='master'?{reference:f.reference}:{}),...(['tts','change','clone','dialogue'].includes(m)?{voice:f.voice}:{}),...(['clone','change'].includes(m)?{consent:f.consent}:{}),...(app.id==='ace'&&m==='music'?{duration:f.duration,instrumental:f.instrumental,...(!f.instrumental?{lyrics:f.lyrics}:{})}:{}),...(m==='effects'?{duration:f.duration,loop:f.loop,promptInfluence:f.influence}:{}),...(m==='repaint'?{start:f.start,end:f.end}:{})};
}
