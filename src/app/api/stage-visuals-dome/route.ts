import {unstable_cache} from 'next/cache';
import {verifyStageVisualIdentity} from '../../../lib/stageVisualIdentity';

export const runtime='nodejs';
const TOPICS={fire:'fire',embers:'embers',smoke:'smoke'} as const;
type Topic=keyof typeof TOPICS;
type Projection='equirectangular-360'|'domemaster-180';
type RecordValue=Record<string,any>;
function projection(text:unknown):Projection|undefined{
 if(typeof text!=='string')return undefined;
 if(/\bequirectangular\b/i.test(text))return 'equirectangular-360';
 if(/\bdomemaster\b|\bfull[- ]?dome\b|\bfulldome\b/i.test(text))return 'domemaster-180';
}
function variant(files:RecordValue[],kind:Projection){
 return files.filter(f=>{
  const w=Number(f.width),h=Number(f.height);
  return Number.isFinite(w)&&Number.isFinite(h)&&h>=1080&&w<=2560&&h<=2048&&
   (kind==='equirectangular-360'?Math.abs(w/h-2)<.025&&h<=1280:Math.abs(w/h-1)<.025&&w<=2048)&&
   (!f.size||Number(f.size)<=32*1024*1024)&&(!f.file_type||f.file_type==='video/mp4');
 }).sort((a,b)=>Number(a.width)*Number(a.height)-Number(b.width)*Number(b.height))[0];
}
async function readJson(url:string,headers?:Record<string,string>){
 const response=await fetch(url,{headers,signal:AbortSignal.timeout(5500),redirect:'error'});
 if(!response.ok)throw Error('provider '+response.status);
 return response.json();
}
function safeURL(value:unknown,hosts:string[],mp4=false):value is string{
 if(typeof value!=='string'||value.length>2048)return false;
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&hosts.includes(u.hostname)&&(!mp4||/\.mp4$/i.test(u.pathname));}catch{return false;}
}
async function find(topic:Topic,page:number){
 const jobs:Promise<RecordValue[]>[]=[];
 const pexels=process.env.PEXELS_API_KEY?.trim(),pixabay=process.env.PIXABAY_API_KEY?.trim();
 for(const format of ['equirectangular','fulldome']){
  const query=format+' '+TOPICS[topic];
  if(pexels)jobs.push((async()=>{
   const params=new URLSearchParams({query,per_page:'20',page:String(page)});
   const data=await readJson('https://api.pexels.com/v1/videos/search?'+params,{Authorization:pexels});
   return (Array.isArray(data.videos)?data.videos:[]).flatMap((v:RecordValue)=>{
    const kind=projection(v.url?.split('/').at(-2));if(!kind)return [];
    const f=variant(v.video_files||[],kind);if(!f)return [];
    return [{id:'px:'+v.id,url:f.link,width:Number(f.width),height:Number(f.height),duration:Number(v.duration),projection:kind,author:String(v.user?.name||'Pexels').slice(0,160),sourceUrl:v.url,licenseUrl:'https://www.pexels.com/license/'}];
   });
  })());
  if(pixabay)jobs.push((async()=>{
   const params=new URLSearchParams({key:pixabay,q:query,per_page:'20',page:String(page),safesearch:'true'});
   const data=await readJson('https://pixabay.com/api/videos/?'+params);
   return (Array.isArray(data.hits)?data.hits:[]).flatMap((v:RecordValue)=>{
    const kind=projection(v.tags);if(!kind)return [];
    const f=variant(Object.values(v.videos||{}),kind);if(!f)return [];
    return [{id:'pb:'+v.id,url:f.url,width:Number(f.width),height:Number(f.height),duration:Number(v.duration),projection:kind,author:String(v.user||'Pixabay').slice(0,160),sourceUrl:v.pageURL,licenseUrl:'https://pixabay.com/service/license-summary/'}];
   });
  })());
 }
 const results=await Promise.allSettled(jobs),seen=new Set<string>();
 const videos=results.flatMap(r=>r.status==='fulfilled'?r.value:[]).filter(v=>{
  if(seen.has(v.id)||!/^p[bx]:[A-Za-z0-9_-]+$/.test(v.id)||!Number.isFinite(v.duration)||v.duration<5||v.duration>45||
    !safeURL(v.url,['videos.pexels.com','player.vimeo.com','player.vimeo.com.cdn.cloudflare.net','cdn.pixabay.com'],true)||
    !safeURL(v.sourceUrl,['www.pexels.com','www.pixabay.com','pixabay.com']))return false;
  seen.add(v.id);return true;
 }).slice(0,24);
 const providersResponded=results.filter(r=>r.status==='fulfilled').length;
 console.info('[stage-dome-feed]',JSON.stringify({topic,page,providersResponded,requests:jobs.length,compatible:videos.length}));
 return {version:2,topic,page,videos,providersResponded,requests:jobs.length,expiresAt:Date.now()+3600000};
}
const cached=unstable_cache(find,['exclusive-dome-feed-v1'],{revalidate:3600});
export async function GET(request:Request){
 const authorization=request.headers.get('authorization'),token=authorization?.startsWith('Bearer ')?authorization.slice(7):request.headers.get('x-vercel-trusted-oidc-idp-token');
 if(!await verifyStageVisualIdentity(token))return Response.json({videos:[]},{status:401});
 const params=new URL(request.url).searchParams,topic=params.get('topic'),page=Number(params.get('page')||1);
 if(!topic||!Object.hasOwn(TOPICS,topic)||!Number.isInteger(page)||page<1||page>25||[...params.keys()].some(k=>!['topic','page'].includes(k)))return Response.json({videos:[]},{status:400});
 try{const body=await cached(topic as Topic,page);return Response.json(body,{headers:{'Cache-Control':'private, no-store'}});}
 catch{return Response.json({videos:[]},{status:503});}
}
