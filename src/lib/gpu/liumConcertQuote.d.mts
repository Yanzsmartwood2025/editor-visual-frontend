export type ManualLiumQuote={gpu:string;hourlyUsd:number;location:string;url:string};
export function liumConcertQuote(cap:number):Promise<ManualLiumQuote|null>;
export function quoteWithFallback<T>(vast:()=>Promise<T|null>,lium:()=>Promise<ManualLiumQuote|null>):Promise<{quote?:T;fallback?:ManualLiumQuote;error?:string}>;
