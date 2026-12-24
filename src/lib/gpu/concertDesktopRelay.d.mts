export function gatewayReady(env:NodeJS.ProcessEnv,send?:typeof fetch):Promise<boolean>;
export function desktopForLease(row:{id:string;status:string;expires_at:string;deleted_at:string|null;instance_id:number|null},
  env:NodeJS.ProcessEnv,send?:typeof fetch,now?:()=>number):Promise<string|null>;
