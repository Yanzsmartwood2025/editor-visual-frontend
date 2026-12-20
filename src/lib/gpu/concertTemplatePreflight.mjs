// Vast's native ENTRYPOINT is "args". A hash alone does not establish its mode.
const image='vastai/linux-desktop';
const tag='cuda-12.9-ubuntu24.04-2026-10-23';
const provision=/^https:\/\/raw\.githubusercontent\.com\/Yanzsmartwood2025\/editor-visual-frontend\/[a-f0-9]{40}\/gpu-workers\/concert-desktop\/provision-record-concert\.sh$/;
const allowedEnv=new Set(['ENABLE_AUTH','PROVISIONING_SCRIPT','AJN_PILOT_TICKET']);

export function templateLookupPath(hash) {
  if(typeof hash!=='string'||! /^[a-f0-9]{32}$/i.test(hash))return null;
  const q=new URLSearchParams({
    select_filters:JSON.stringify({hash_id:{eq:hash}}),
    select_cols:JSON.stringify(['hash_id','image','tag','runtype','use_ssh','ssh_direct','jup_direct','private','env','args_str','onstart']),
  });
  return '/template?'+q.toString();
}

export function checkConcertTemplate(payload, hash) {
  if(!templateLookupPath(hash)||payload?.success!==true||!Array.isArray(payload.templates)||payload.templates.length!==1)
    return 'unverified';
  const r=payload.templates[0];
  if(!r||r.hash_id!==hash||r.private!==true)return 'unverified';
  if(r.runtype!=='args'||[r.use_ssh,r.ssh_direct,r.jup_direct].some(flag=>flag!=null&&flag!==false)||
     [r.args_str,r.onstart].some(v=>v!=null&&(typeof v!=='string'||v.trim()!=='')))return 'wrong_launch_mode';
  if(!((r.image===image&&r.tag===tag)||(r.image===image+':'+tag&&(r.tag==null||r.tag===''||r.tag===tag))))return 'wrong_image';
  if(typeof r.env!=='string'||r.env.length>2048)return 'unsafe_options';
  const flags=r.env.trim().split(/\s+/);
  const vars=new Map();
  for(let i=0;i<flags.length;i+=2){
    const match=/^([A-Z_]+)=([^"'\\\x00-\x20]+)$/.exec(flags[i+1]??'');
    if(flags[i]!=='-e'||!match||!allowedEnv.has(match[1])||vars.has(match[1]))return 'unsafe_options';
    vars.set(match[1],match[2]);
  }
  if(vars.get('ENABLE_AUTH')!=='true'||!provision.test(vars.get('PROVISIONING_SCRIPT')??'')||
     !/^[a-f0-9]{64}$/.test(vars.get('AJN_PILOT_TICKET')??''))return 'unsafe_options';
  return 'ready';
}
