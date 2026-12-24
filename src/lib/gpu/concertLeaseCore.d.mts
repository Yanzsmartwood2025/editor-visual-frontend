export const DISK_GB: number, TTL_MS: number, LAUNCH_GRACE_MS: number, WATCHDOG_MAX_AGE_MS: number, BUDGET_USD: number;
export function watchdogIsFresh(heartbeat: string | null | undefined, now: number): boolean;
export function validateConcertOffer(offer: Record<string, unknown> | undefined, ceiling?: number):
  {offerId: number; gpu: string; hourlyUsd: number; estimatedUsd: number; uploadUsdPerTb: number; downloadUsdPerTb: number} | null;
export function removeConcertRental(input: {
  row: {instance_id: number | null;label:string};
  lookup(label: string): Promise<number[]>;
  show(id: number): Promise<Record<string, unknown> | null>;
  destroy(id: number): Promise<void>;
}): Promise<{kind:'retry'|'deleted';instanceId:number|null}>;

export const NORMAL_CONCERT_RATE: number;
export const EMERGENCY_CONCERT_RATE: number;
export function selectConcertPrice<T extends {hourlyUsd:number;americas?:boolean}>(candidates:T[], emergency?:boolean): T|null;
