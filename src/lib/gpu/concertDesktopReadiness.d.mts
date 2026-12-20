export function processChecks(env: NodeJS.ProcessEnv): Record<
  'rentalEnabled'|'productionBlocked'|'templateConfigured'|'vastConfigured'|'storageConfigured'|'watchdogSecretConfigured'|'privateDesktopConfigured', boolean>;
export function readyDesktop(row: {id:string;status:string;deleted_at:string|null;expires_at:string;instance_id:number|null},
  env:NodeJS.ProcessEnv, send?:typeof fetch, now?:()=>number):Promise<string|null>;
export function privateGatewayReady(env:NodeJS.ProcessEnv, send?:typeof fetch):Promise<boolean>;
