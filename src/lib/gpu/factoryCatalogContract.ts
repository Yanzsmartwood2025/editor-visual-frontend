export const familyIds=['video-cpu','audio-cpu','image-cpu','image-gpu','video-gpu','audio-gpu','metahuman'] as const;
export const familyStates=['PENDING_VERIFY','BLOCKED_MODEL_NOT_CACHED','BLOCKED_LICENSE_AND_MODEL','BLOCKED_EXTERNAL_INSTALL','SOURCE_CACHED','MODEL_CACHED','RUNTIME_VERIFIED'] as const;
export type FamilyId=typeof familyIds[number];
export type FamilyState=typeof familyStates[number];
export type RemoteFamily={id:FamilyId;status:FamilyState;gpuRequired:boolean};
const ids=new Set<string>(familyIds),states=new Set<string>(familyStates);
const isRecord=(x:unknown):x is Record<string,unknown>=>typeof x==='object'&&x!==null&&!Array.isArray(x);
const clean=(raw:unknown,field:string):RemoteFamily[]|null=>{
 if(!Array.isArray(raw)||raw.length!==familyIds.length)return null;
 const seen=new Set<string>(),out:RemoteFamily[]=[];
 for(const entry of raw){
  if(!isRecord(entry)||typeof entry.id!=='string'||!ids.has(entry.id)||seen.has(entry.id)||typeof entry.status!=='string'||!states.has(entry.status)||typeof entry[field]!=='boolean')return null;
  if(entry[field] !== (entry.id.endsWith('-gpu')||entry.id==='metahuman'))return null;
  seen.add(entry.id);out.push({id:entry.id as FamilyId,status:entry.status as FamilyState,gpuRequired:entry[field] as boolean});
 }
 return out;
};
export function parseOracleCatalog(raw:unknown):RemoteFamily[]|null{
 if(!isRecord(raw)||raw.schema!==1||!isRecord(raw.authority))return null;
 const authority=raw.authority;
 if(Object.keys(authority).length!==4||['execute','rent','payment','deploy'].some(key=>authority[key]!==false))return null;
 return clean(raw.engines,'gpu_required');
}
export function parseEditorCatalog(raw:unknown):RemoteFamily[]|null{
 if(!isRecord(raw)||raw.status!=='catalog_connected')return null;
 return clean(raw.engines,'gpuRequired');
}
