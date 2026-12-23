export type EditClip={id:string;tipo:'foto'|'video'|'audio';etiqueta?:string;durationInSeconds?:number;originalDurationInSeconds?:number;trimBefore?:number;trimAfter?:number;startFrom?:number;playbackRate?:number;scale?:number;volume?:number;transitionType?:string;transitionDuration?:number;delay?:number;loop?:boolean};
type Action={kind:'cut-start'|'cut-end'|'zoom'|'speed'|'fade';id:string;value:number}|{kind:'mute';id:string};
export type EditDraft={schema:'ajn.edit.v1';base:string;description:string;action:Action;authority:{render:false;rent:false;external:false}};
export type IntentResult={status:'draft';draft:EditDraft}|{status:'clarify';question:string};
const value=(s:string)=>Number(s.replace(',','.'));
const normal=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/\s+/g,' ');
export const fingerprint=(timeline:readonly EditClip[])=>JSON.stringify(timeline.map(({id,tipo,etiqueta,durationInSeconds,originalDurationInSeconds,trimBefore,trimAfter,startFrom,playbackRate,scale,volume,transitionType,transitionDuration,delay,loop})=>({id,tipo,etiqueta,durationInSeconds,originalDurationInSeconds,trimBefore,trimAfter,startFrom,playbackRate,scale,volume,transitionType,transitionDuration,delay,loop})));
const n='(\\d+(?:[.,]\\d+)?)';
const label='([fva]\\d+)';
const exact=(expr:string,s:string)=>new RegExp('^'+expr+'[.!]?$').exec(s);
export function parseLocalEdit(text:string,timeline:readonly EditClip[]):IntentResult{
 const s=normal(text);let op:Action['kind']|undefined;let target='';let amount=0;
 let m:RegExpExecArray|null;
 if((m=exact('(?:corta|quita|recorta) '+n+' segundos? (?:al|del|de el) inicio (?:de|del) '+label,s))){op='cut-start';amount=value(m[1]);target=m[2];}
 else if((m=exact('(?:corta|quita|recorta) '+n+' segundos? (?:al|del|de el) final (?:de|del) '+label,s))){op='cut-end';amount=value(m[1]);target=m[2];}
 else if((m=exact('(?:acerca|amplia|zoom) '+label+' (?:a|al) '+n+'(?:x| veces)',s))){op='zoom';target=m[1];amount=value(m[2]);}
 else if((m=exact('(?:velocidad|acelera|ralentiza) '+label+' (?:a|al) '+n+'(?:x| veces)',s))){op='speed';target=m[1];amount=value(m[2]);}
 else if((m=exact('(?:silencia|quita el audio de) '+label,s))){op='mute';target=m[1];}
 else if((m=exact('(?:fundido|transicion) (?:de|del) '+n+' segundos? (?:al|en el) inicio (?:de|del) '+label,s))){op='fade';amount=value(m[1]);target=m[2];}
 if(!op)return {status:'clarify',question:'¿Qué clip quieres modificar, y qué cambio exacto? Ejemplo: corta 2 segundos al inicio de V1. Para instrucciones complejas, usa el chat de Nayla y revisa su plan.'};
 const matches=timeline.filter(c=>normal(c.etiqueta||'')===target);
 if(matches.length!==1)return {status:'clarify',question:matches.length?'Hay más de un clip con esa etiqueta. Selecciona uno en la línea de tiempo.':'No encuentro ese clip en la línea de tiempo.'};
 const id=matches[0].id;const action:Action=op==='mute'?{kind:op,id}:{kind:op,id,value:amount};
 const draft:EditDraft={schema:'ajn.edit.v1',base:fingerprint(timeline),description:text.trim(),action,authority:{render:false,rent:false,external:false}};
 try{applyEditDraft(timeline,draft);return {status:'draft',draft};}catch(err){return {status:'clarify',question:err instanceof Error?err.message:'No es posible preparar ese ajuste.'};}
}
export function applyEditDraft<T extends EditClip>(timeline:readonly T[],draft:EditDraft):T[]{
 if(draft.schema!=='ajn.edit.v1'||draft.base!==fingerprint(timeline))throw Error('El proyecto ha cambiado; prepara la instrucción otra vez.');
 if(!draft.authority||draft.authority.render!==false||draft.authority.rent!==false||draft.authority.external!==false)throw Error('La instrucción no tiene autorización local.');
 const a=draft.action;if(!['cut-start','cut-end','zoom','speed','fade','mute'].includes(a.kind))throw Error('Acción no permitida.');
 if(timeline.filter(c=>c.id===a.id).length!==1)throw Error('No se encontró un clip único.');
 if(a.kind!=='mute'&&(!Number.isFinite(a.value)||a.value<=0))throw Error('Indica una cantidad positiva.');
 return timeline.map(c=>{
  if(c.id!==a.id)return c;
  switch(a.kind){
   case 'cut-start':case 'cut-end':{
    if(c.tipo==='foto'||c.loop)throw Error('Para fotos o clips en bucle, especifica la duración deseada.');
    const total=Number(c.originalDurationInSeconds??c.durationInSeconds);
    const start=Number(c.trimBefore??c.startFrom??0),end=Number(c.trimAfter??total);
    if(!Number.isFinite(total)||total<=0||!Number.isFinite(start)||!Number.isFinite(end)||start<0||end>total||end-start-a.value<0.1)throw Error('El corte supera la duración disponible o deja el clip vacío.');
    return {...c,originalDurationInSeconds:total,trimBefore:a.kind==='cut-start'?start+a.value:start,trimAfter:a.kind==='cut-end'?end-a.value:end};
   }
   case 'zoom':if(c.tipo==='audio'||a.value<0.25||a.value>4)throw Error('Zoom visual permitido entre 0,25 y 4 veces.');return {...c,scale:a.value};
   case 'speed':if(c.tipo==='foto'||a.value<0.1||a.value>4)throw Error('Velocidad permitida entre 0,1 y 4 veces para audio/video.');return {...c,playbackRate:a.value};
   case 'mute':if(c.tipo==='foto')throw Error('Una foto no tiene audio.');return {...c,volume:0};
   case 'fade':{
    if(c.tipo==='audio'||a.value>10||Number(c.delay??0)>0)throw Error('Transición visual de hasta 10 s, sin espacio anterior.');
    const visual=timeline.filter(x=>x.tipo!=='audio');const idx=visual.findIndex(x=>x.id===c.id);
    if(idx<=0)throw Error('Necesitas un clip visual anterior para el fundido.');
    const dur=(x:EditClip)=>Math.max(0,Number(x.trimAfter??x.originalDurationInSeconds??x.durationInSeconds)-Number(x.trimBefore??x.startFrom??0))/Math.max(0.1,Number(x.playbackRate??1));
    if(a.value>=Math.min(dur(visual[idx-1]),dur(c)))throw Error('La transición debe ser más corta que ambos clips.');
    return {...c,transitionType:'fade',transitionDuration:a.value};
   }
   default:throw Error('Acción no permitida.');
  }
 });
}
