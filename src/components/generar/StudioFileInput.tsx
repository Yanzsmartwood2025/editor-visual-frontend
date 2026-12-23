import {useRef,useState,type ChangeEventHandler} from 'react';
type Props={id?:string;accept?:string;multiple?:boolean;disabled?:boolean;onChange:ChangeEventHandler<HTMLInputElement>};
export default function StudioFileInput({id,accept,multiple,disabled,onChange}:Props){
 const input=useRef<HTMLInputElement>(null),[label,setLabel]=useState('');
 return <div className="ajn-file-picker"><input ref={input} id={id} type="file" hidden accept={accept} multiple={multiple} disabled={disabled} onChange={e=>{setLabel(Array.from(e.target.files||[]).map(f=>f.name).join(', '));onChange(e)}}/><button type="button" className="generar-secondary-action glass-glow-button" disabled={disabled} onClick={()=>input.current?.click()}>{multiple?'ELEGIR ARCHIVOS':'ELEGIR ARCHIVO'}</button>{label&&<small aria-live="polite">{label}</small>}<style jsx global>{`.ajn-file-picker{display:flex;flex-wrap:wrap;align-items:center;gap:7px;min-width:0}.ajn-file-picker small{font-size:11px;overflow-wrap:anywhere;color:#b7c2cc}.ajn-file-picker>button{color:#fff;border:1px solid #ffffff40;background:#ffffff12;min-height:42px;border-radius:11px;cursor:pointer;padding:9px 12px}`}</style></div>
}
