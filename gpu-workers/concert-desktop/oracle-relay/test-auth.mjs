import {mkdtempSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {authorize,activate,revoke,clearRevocation} from './authorize.mjs';
const dir=mkdtempSync(join(tmpdir(),'relay-key-'));const file=n=>join(dir,n);
try{
  execFileSync('ssh-keygen',['-q','-t','ed25519','-N','','-f',file('dummy')]);
  const id='aaaaaaaa-bbbb-4ccc-dddd-eeeeeeeeeeee';
  const x={id,instanceId:123,expiresAt:new Date(Date.now()+30000).toISOString(),publicKey:readFileSync(file('dummy.pub'),'utf8').trim().split(' ').slice(0,2).join(' ')};
  assert.throws(()=>authorize(dir,{...x,publicKey:x.publicKey+'\ncommand="whoami"'}));
  authorize(dir,x);
  assert.match(readFileSync(file('authorized_keys'),'utf8'),/^restrict,port-forwarding,permitlisten="127.0.0.1:16101",expiry-time="\d{14}Z"/);
  assert.throws(()=>authorize(dir,x));
  assert.throws(()=>activate(dir,'wrong'));
  activate(dir,id);assert.equal(existsSync(file('lease.json')),true);
  assert.throws(()=>revoke(dir,'wrong'));revoke(dir,id);
  assert.equal(existsSync(file('lease.json')),false);
  assert.equal(readFileSync(file('authorized_keys'),'utf8'),'');
  assert.throws(()=>authorize(dir,x));
  clearRevocation(dir,id);authorize(dir,x);
  console.log('OpenSSH authorization fixture: 9 assertions passed.');
}finally{rmSync(dir,{recursive:true,force:true});}
