import {useEffect,useRef,useState} from 'react';

const LIMIT_MS=5*60_000;
type Active={recorder:MediaRecorder;stream:MediaStream;timer:number};

export default function ConcertCapture(){
  const active=useRef<Active|null>(null);
  const mounted=useRef(false);
  const result=useRef('');
  const [state,setState]=useState<'idle'|'choosing'|'recording'|'ending'>('idle');
  const [url,setUrl]=useState('');
  const [notice,setNotice]=useState('');
  useEffect(()=>{
    mounted.current=true;
    return ()=>{
      mounted.current=false;
      const session=active.current;
      if(session){
        window.clearTimeout(session.timer);
        if(session.recorder.state!=='inactive')session.recorder.stop();
        session.stream.getTracks().forEach(track=>track.stop());
      }
      if(result.current)URL.revokeObjectURL(result.current);
    };
  },[]);
  async function start(){
    if(state!=='idle'||active.current)return;
    if(!navigator.mediaDevices?.getDisplayMedia||typeof MediaRecorder==='undefined'){
      setNotice('Abre el editor en Chrome o Edge de tu Windows para hacer esta prueba.');return;
    }
    setState('choosing');setNotice('');
    let stream:MediaStream|undefined;
    try{
      stream=await navigator.mediaDevices.getDisplayMedia({video:{width:{ideal:720},height:{ideal:1280},frameRate:{ideal:30,max:30}},audio:true});
      if(!mounted.current){stream.getTracks().forEach(t=>t.stop());return;}
      if(!stream.getAudioTracks().some(t=>t.readyState==='live'))
        throw new Error('No llegó audio. Elige la pestaña del escritorio remoto y marca «Compartir audio de la pestaña».');
      const mimeType=['video/webm;codecs=vp8,opus','video/webm'].find(x=>MediaRecorder.isTypeSupported(x));
      if(!mimeType)throw new Error('Este navegador no puede exportar WebM; abre Chrome o Edge.');
      const recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:2_000_000,audioBitsPerSecond:96_000});
      const parts:Blob[]=[];
      let failed=false;
      recorder.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};
      recorder.onerror=()=>{failed=true;if(mounted.current)setNotice('La captura falló. No se guardó una grabación nueva.');};
      recorder.onstop=()=>{
        const session=active.current;
        if(session?.recorder===recorder){window.clearTimeout(session.timer);active.current=null;}
        stream?.getTracks().forEach(t=>t.stop());
        if(!mounted.current)return;
        setState('idle');
        if(failed||!parts.length){setNotice('No se generó un archivo nuevo.');return;}
        if(result.current)URL.revokeObjectURL(result.current);
        result.current=URL.createObjectURL(new Blob(parts,{type:'video/webm'}));setUrl(result.current);
        const a=document.createElement('a');
        a.href=result.current;a.download='AJN-Ensayo-'+new Date().toISOString().replace(/[:.]/g,'-')+'.webm';
        document.body.appendChild(a);a.click();a.remove();
        setNotice('Descarga solicitada. Comprueba el archivo en Windows antes de apagar la GPU.');
      };
      function stopOnLimit(){
        if(recorder.state!=='inactive'){setState('ending');recorder.stop();}
      }
      stream.getVideoTracks()[0]?.addEventListener('ended',stopOnLimit,{once:true});
      recorder.start(1000);
      active.current={recorder,stream,timer:window.setTimeout(stopOnLimit,LIMIT_MS)};
      setState('recording');
    }catch(e){
      stream?.getTracks().forEach(t=>t.stop());
      if(mounted.current){
        setState('idle');
        setNotice(e instanceof DOMException && e.name==='NotAllowedError'?'No se compartió ninguna pestaña.':e instanceof Error?e.message:'No se pudo iniciar la captura.');
      }
    }
  }
  function finish(){
    const recorder=active.current?.recorder;
    if(recorder&&recorder.state!=='inactive'){setState('ending');recorder.stop();}
  }
  return <div style={{borderTop:'1px solid #444',marginTop:12,paddingTop:10}}>
    <strong>Captura privada en tu Windows</strong>
    <p style={{fontSize:'.8rem',color:'#ccc'}}>Comparte solo la pestaña del escritorio remoto con audio. Graba hasta cinco minutos y descarga en esta PC. No inicia TikTok ni detiene la GPU.</p>
    {state==='recording'?<button type="button" onClick={finish}>Terminar y descargar</button>:
      <button type="button" onClick={()=>void start()} disabled={state!=='idle'}>{state==='choosing'?'Elige la pestaña…':state==='ending'?'Preparando descarga…':'Grabar prueba privada'}</button>}
    {url&&<p><a href={url} download="AJN-Ensayo.webm" style={{color:'#9dd6ff'}}>Descargar grabación de nuevo</a></p>}
    {notice&&<p role="status">{notice}</p>}
  </div>;
}
