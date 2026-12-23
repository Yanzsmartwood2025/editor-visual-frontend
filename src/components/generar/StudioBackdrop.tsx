import { FloatingLines } from './HomeFloatingLines';
export const STUDIO_BACKDROPS = [
 {id:'lines',name:'Líneas flotantes'},
 {id:'aurora',name:'Aurora'},
 {id:'liquid',name:'Luz líquida'},
 {id:'rings',name:'Anillos'},
 {id:'particles',name:'Partículas'},
 {id:'none',name:'Sin efecto'},
] as const;
export type StudioBackdropId=(typeof STUDIO_BACKDROPS)[number]['id'];
export function safeBackdrop(value:string|null):StudioBackdropId{
 return STUDIO_BACKDROPS.find(x=>x.id===value)?.id || 'lines';
}
export function StudioBackdrop({mode,animate}:{mode:StudioBackdropId,animate:boolean}){
 return <div className={'ajn-studio-backdrop ajn-bg-'+mode+(animate?'':' is-static')} data-backdrop={mode} aria-hidden="true">
  {mode==='lines'&&animate?<FloatingLines/>:null}
  {mode==='aurora'||mode==='liquid'?<><i className="ajn-bg-light one"/><i className="ajn-bg-light two"/><i className="ajn-bg-light three"/></>:null}
  {mode==='rings'?Array.from({length:5},(_,i)=><i className="ajn-bg-ring" key={i} style={{width:`${36+i*17}%`,animationDelay:`${i*-.8}s`}}/>):null}
  {mode==='particles'?Array.from({length:22},(_,i)=><i className="ajn-bg-particle" key={i} style={{left:`${(i*37)%96+2}%`,top:`${(i*53)%93+2}%`,width:2+i%3,height:2+i%3,animationDelay:`${(i%7)*-.7}s`}}/>):null}
  <style jsx global>{`
  .ajn-studio-backdrop{position:absolute;inset:0;overflow:hidden;pointer-events:none;isolation:isolate}
  .ajn-bg-aurora{background:radial-gradient(ellipse at 24% 24%,#266c9c34,transparent 50%)} .ajn-bg-liquid{background:linear-gradient(130deg,#183d5a40,transparent 48%,#182c5140)} .ajn-bg-rings{background:radial-gradient(circle at 50% 42%,#376d9925,transparent 60%)} .ajn-bg-particles{background:radial-gradient(ellipse at 70% 30%,#283a622c,transparent 55%)} .ajn-studio-backdrop i{position:absolute;display:block;pointer-events:none}
  .ajn-bg-light{width:75%;height:70%;border-radius:50%;background:radial-gradient(ellipse at center,rgba(95,200,238,.35),transparent 65%);filter:blur(32px);opacity:.8;animation:ajn-aurora 16s ease-in-out infinite alternate}
  .ajn-bg-light.one{left:-10%;top:-4%}.ajn-bg-light.two{right:-15%;top:20%;animation-delay:-7s;background:radial-gradient(ellipse at center,#6bb9f340,transparent 66%)}.ajn-bg-light.three{left:20%;bottom:-20%;animation-delay:-11s;background:radial-gradient(ellipse at center,#d5f4ff30,transparent 65%)}
  .ajn-bg-liquid .ajn-bg-light{width:45%;height:150%;top:-22%;filter:blur(22px);transform:rotate(-30deg);background:radial-gradient(ellipse at center,#87baff42,transparent 65%);animation:ajn-liquid 17s ease-in-out infinite alternate}
  .ajn-bg-liquid .ajn-bg-light.one{left:3%}.ajn-bg-liquid .ajn-bg-light.two{right:4%;animation-delay:-8s}.ajn-bg-liquid .ajn-bg-light.three{left:28%;animation-delay:-12s}
  .ajn-bg-ring{left:50%;top:42%;aspect-ratio:1;border:1px solid #9bd3ff50;border-radius:50%;transform:translate(-50%,-50%) scale(.94);box-shadow:0 0 20px #86cfff0d;animation:ajn-rings 7s ease-in-out infinite}
  .ajn-bg-particle{border-radius:50%;background:#d9f2ff;box-shadow:0 0 8px #a8dfff88;opacity:.2;animation:ajn-particles 6s ease-in-out infinite}
  @keyframes ajn-aurora{from{transform:translate(-5%,0) rotate(-10deg) scale(.95)}to{transform:translate(9%,6%) rotate(9deg) scale(1.18)}}
  @keyframes ajn-liquid{from{transform:translateX(-12%) rotate(-32deg) scaleX(.8)}to{transform:translateX(14%) rotate(28deg) scaleX(1.18)}}
  @keyframes ajn-rings{0%,100%{transform:translate(-50%,-50%) scale(.94);opacity:.6}50%{transform:translate(-50%,-50%) scale(1.08);opacity:.24}}
  @keyframes ajn-particles{0%,100%{transform:translate(0,0);opacity:.30}50%{transform:translate(9px,-22px);opacity:.80}}
  .ajn-studio-backdrop.is-static i{animation-play-state:paused}
  @media(prefers-reduced-motion:reduce){.ajn-studio-backdrop i{animation:none}}
  `}</style>
 </div>
}
