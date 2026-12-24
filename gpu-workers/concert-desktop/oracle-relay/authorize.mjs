import {closeSync,openSync,writeFileSync,renameSync,unlinkSync,readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function atomic(path,text){
  const tmp=path+'.'+randomUUID();
  try {writeFileSync(tmp,text,{mode:0o644,flag:'wx'});renameSync(tmp,path);}
  finally {if(existsSync(tmp))unlinkSync(tmp);}
}
export function authorize(dir,{id,instanceId,expiresAt,publicKey},now=Date.now()){
  const expiry=Date.parse(expiresAt);
  const match=publicKey?.trim().match(/^ssh-ed25519 ([A-Za-z0-9+/]{68})$/);
  const key=match&&Buffer.from(match[1],'base64');
  // OpenSSH ED25519 wire form: string algorithm, string with 32-byte public key.
  if(!uuid.test(id)||!Number.isSafeInteger(instanceId)||instanceId<=0||
    !(expiry>now&&expiry-now<=45*60_000)||!key||key.length!==51||
    key.subarray(0,19).toString('hex')!=='0000000b7373682d6564323535313900000020')
    throw Error('Invalid lease or public key');
  const stamp=new Date(expiry).toISOString().slice(0,19).replace(/[^0-9]/g,'')+'Z';
  const lockPath=join(dir,'.lock');
  const lock=openSync(lockPath,'wx',0o600);
  try {
    if(existsSync(join(dir,'pending.json'))||existsSync(join(dir,'lease.json'))||existsSync(join(dir,'revoked.json')))
      throw Error('Existing lease must be revoked first');
    atomic(join(dir,'pending.json'),JSON.stringify({id,instanceId,expiresAt}));
    atomic(join(dir,'authorized_keys'),'restrict,port-forwarding,permitlisten="127.0.0.1:16101",expiry-time="'+stamp+'" ssh-ed25519 '+match[1]+' ajn-'+id+'\n');
  }finally{closeSync(lock);unlinkSync(lockPath);}
}
function locked(dir,action){
  const file=join(dir,'.lock'),lock=openSync(file,'wx',0o600);
  try {return action();} finally{closeSync(lock);unlinkSync(file);}
}
export function activate(dir,id,now=Date.now()){
  return locked(dir,()=>{
    const record=JSON.parse(readFileSync(join(dir,'pending.json'),'utf8'));
    if(record.id!==id||!(Date.parse(record.expiresAt)>now)||!readFileSync(join(dir,'authorized_keys'),'utf8').trim())
      throw Error('No matching valid pending lease');
    renameSync(join(dir,'pending.json'),join(dir,'lease.json'));
  });
}
export function revoke(dir,id){
  return locked(dir,()=>{
    const paths=['pending.json','lease.json'].map(x=>join(dir,x)).filter(existsSync);
    if(paths.length!==1||JSON.parse(readFileSync(paths[0],'utf8')).id!==id)throw Error('No matching lease');
    atomic(join(dir,'authorized_keys'),'');
    // Keep a revocation fence until an operator confirms the old SSH transport is gone.
    renameSync(paths[0],join(dir,'revoked.json'));
  });
}
export function clearRevocation(dir,id){
  return locked(dir,()=>{
    const path=join(dir,'revoked.json');
    if(JSON.parse(readFileSync(path,'utf8')).id!==id)throw Error('No matching revocation');
    unlinkSync(path);
  });
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const dir='/run/ajn-oracle-relay';
  const [, , command,id]=process.argv;
  if(command==='authorize')authorize(dir,JSON.parse(readFileSync(0,'utf8')));
  else if(command==='activate-after-verify')activate(dir,id);
  else if(command==='revoke')revoke(dir,id);
  else if(command==='clear-after-disconnect')clearRevocation(dir,id);
  else throw Error('Unknown operation');
}
