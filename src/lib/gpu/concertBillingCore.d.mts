export const VAST_BILLING_URL: string;
export function elapsedEstimate(lease: {
  status: string; instance_id: number|null; created_at: string; activated_at?: string|null;
  hourly_usd: number|string; deleted_at: string|null;
}, nowMs:number): {usd:number;from:'active'|'request'}|null;
export function matchedCharges(results: unknown[], ids: number[]): Record<number,number>;
