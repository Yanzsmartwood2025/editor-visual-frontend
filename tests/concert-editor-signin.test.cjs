const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const ts=require(process.env.TEST_TYPESCRIPT || 'typescript');
const env=Object.fromEntries(['API_KEY','AUTH_DOMAIN','PROJECT_ID','APP_ID'].map(k=>['NEXT_PUBLIC_FIREBASE_'+k,'test']));
function load(path,stubs){
  const source=ts.transpileModule(readFileSync(resolve(path),'utf8'),{fileName:path,
    compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
  const exports={};
  new Function('require','exports','process',source)(key=>{assert.ok(key in stubs,key);return stubs[key];},exports,{env});
  return exports;
}
test('direct Firebase Google popup uses selection and does not navigate after a popup-blocked error',async()=>{
  let blocked=false, popups=0, selected;
  const auth={};
  const client=load('src/lib/firebaseClient.ts',{
    'firebase/app':{getApps:()=>[{}]},
    'firebase/auth':{getAuth:()=>auth, GoogleAuthProvider:class{setCustomParameters(p){selected=p;}},
      signInWithRedirect:()=>assert.fail('No redirect'),
      signInWithPopup:async(a)=>{assert.equal(a,auth);popups++;
        if(blocked)throw Object.assign(new Error('blocked'),{code:'auth/popup-blocked'});
        return {user:{uid:'test-uid',email:'operator@example.com',getIdToken:async()=>'mock-token'}};
      }},
  });
  assert.equal((await client.signInToConcertWithGoogle()).user.id,'test-uid');
  assert.deepEqual(selected,{prompt:'select_account'});
  blocked=true;
  await assert.rejects(()=>client.signInToConcertWithGoogle(),{code:'auth/popup-blocked'});
  assert.equal(popups,2);
});
test('rehearsal actual page button signs in, handles duplicate click/error, updates panel and signs out',async()=>{
  const state=[],refState=[]; let s=0,r=0,e=0,observe,popup=0,logout=0,mode='blocked';
  const session={user:{id:'id',email:'operator@example.com'},accessToken:'mock-token'};
  const react={useState(initial){const i=s++;if(!(i in state))state[i]=initial;return [state[i],v=>{state[i]=v;}];},
    useRef(initial){const i=r++;return refState[i]??(refState[i]={current:initial});},
    useEffect(f){if(!e++){f();}}};
  const jsx=(type,props)=>({type,props});
  function Head(){}
  function Panel(){}
  const page=load('src/pages/ensayo-gpu.tsx',{
    react,'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'fragment'},'next/head':{default:Head},
    '../components/ConcertGpuPanel':{default:Panel},
    '../lib/firebaseClient':{observeFirebaseSession:async cb=>{observe=cb;return ()=>{};},
      signInToConcertWithGoogle:async()=>{popup++;if(mode==='blocked')throw {code:'auth/popup-blocked'};return session;},
      signOutFirebase:async()=>{logout++;}},
  }).default;
  let first=true;
  function render(){s=0;r=0;e=first?0:1;first=false;return page();}
  function find(node,predicate){
    if(!node||typeof node!=='object')return;
    if(predicate(node))return node;
    for(const child of [node.props?.children].flat()){const found=find(child,predicate);if(found)return found;}
  }
  render(); observe(null);
  let button=find(render(),n=>n.type==='button');
  assert.match(button.props.children,/Google/);
  const click=button.props.onClick();
  await button.props.onClick();
  await click;
  assert.equal(popup,1);
  assert.match(find(render(),n=>n.props?.role==='alert').props.children,/bloqueó/);
  mode='ok';
  await find(render(),n=>n.type==='button').props.onClick();
  assert.equal(find(render(),n=>n.type===Panel).props.auth,session);
  button=find(render(),n=>n.type==='button');assert.match(button.props.children,/Cerrar/);
  await button.props.onClick();
  assert.equal(logout,1);
  assert.equal(find(render(),n=>n.type===Panel).props.auth,null);
  assert.equal(find(render(),n=>n.type==='a'),undefined);
});
