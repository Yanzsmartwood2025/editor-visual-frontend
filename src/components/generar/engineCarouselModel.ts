export type Engine='api'|'gpu'|'cpu';
export type Category='imagen'|'video'|'audio'|'musica'|'3d';
export const ENGINES=[
 {id:'api',label:'API',name:'Nayla Cloud',desc:'Servicios por API',categories:['imagen','video','audio','musica','3d']},
 {id:'gpu',label:'GPU',name:'Nayla Compute',desc:'Procesamiento dedicado',categories:['imagen','video','audio','musica','3d']},
 {id:'cpu',label:'CPU',name:'Nayla CPU',desc:'Herramientas locales y Oracle',categories:['imagen','video','audio']},
] as const;
export const CATEGORIES:Record<Category,string>={imagen:'Imagen',video:'Video',audio:'Audio',musica:'Música','3d':'3D'};
export function wrap(i:number,n:number=ENGINES.length){return ((i%n)+n)%n;}
export function slideFromKey(i:number,key:string):number|null{
 if(key==='ArrowRight')return wrap(i+1);
 if(key==='ArrowLeft')return wrap(i-1);
 if(key==='Home')return 0;
 if(key==='End')return ENGINES.length-1;
 return null;
}
export function swipeDirection(x:number,y:number):number {
 if(Math.abs(x)<48||Math.abs(x)<=Math.abs(y)*1.35)return 0;
 return x<0?1:-1;
}
export function engineSupports(engine:Engine,category:Category){return ENGINES.some(e=>e.id===engine&&(e.categories as readonly Category[]).includes(category));}
