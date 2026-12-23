export type GameState='headless_verified'|'awaiting_steam'|'stream_verified';
export type PlayGame={id:string;title:string;engine:'CPU'|'GPU';description:string;state:GameState;source:string};
export const games:ReadonlyArray<PlayGame>=[
 {id:'openttd',title:'OpenTTD',engine:'CPU',description:'Juego gratuito de estrategia. Partida local de CPU verificada en Oracle (300 ciclos y guardado generado). Falta verificar transmisión al navegador.',state:'headless_verified',source:'https://www.openttd.org/'},
 {id:'re2-demo',title:'Resident Evil 2 · R.P.D. Demo',engine:'GPU',description:'Demo gratuita oficial de Steam. Requiere licencia gratuita en la cuenta del jugador, configuración autorizada y prueba RTX 3060.',state:'awaiting_steam',source:'https://store.steampowered.com/app/1168280/Resident_Evil_2_RPD_Demo/'}
];
export function gameStatus(state:GameState){return state==='stream_verified'?'JUEGO VERIFICADO':state==='headless_verified'?'PARTIDA LOCAL VERIFICADA · TRANSMISIÓN PENDIENTE':'PENDIENTE DE STEAM Y GPU'}
export default function PlayCatalog(){return <section aria-label="Catálogo de juegos" data-testid="nayla-play-catalog" style={{width:'min(860px,100%)',padding:'18px',margin:'0 auto',boxSizing:'border-box'}}>
 <header style={{marginBottom:18}}><h2 style={{fontSize:26,margin:'0 0 5px'}}>Nayla Play</h2><p style={{fontSize:13,color:'#adb7c5',margin:0}}>Catálogo de juegos y estado de disponibilidad. No inicia alquileres.</p></header>
 <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(250px,100%),1fr))',gap:12}}>
 {games.map(g=><article key={g.id} data-game-id={g.id} style={{background:'rgba(20,24,31,.94)',border:'1px solid #343b46',borderRadius:16,padding:18,minWidth:0,display:'flex',flexDirection:'column',gap:10}}>
 <span style={{fontSize:11,letterSpacing:'.14em',color:'#c4cad2'}}>{g.engine} · {gameStatus(g.state)}</span><h3 style={{fontWeight:700,fontSize:20,margin:0}}>{g.title}</h3><p style={{fontSize:14,lineHeight:1.5,color:'#c4cad2',margin:0,flex:1}}>{g.description}</p>
 <button type="button" disabled aria-label={'Jugar '+g.title+' (pendiente de prueba)'} style={{border:'1px solid #424952',borderRadius:10,minHeight:44,background:'#1d252e',color:'#a2a8b2'}}>Jugar · pendiente</button>
 <a href={g.source} rel="noopener noreferrer" target="_blank" style={{fontSize:12,color:'#e6eef9',textDecoration:'underline',minHeight:32,display:'flex',alignItems:'center'}}>Información oficial</a>
 </article>)}
 </div><p style={{fontSize:12,color:'#aeb5c0',lineHeight:1.5}}>La transmisión y los alquileres solo se habilitan tras una prueba completa. No se utilizarán credenciales compartidas ni sesiones de pago por accidente.</p></section>}
