export type TemplatePreflight='unverified'|'wrong_launch_mode'|'wrong_image'|'unsafe_options'|'ready';
export function templateLookupPath(hash:unknown):string|null;
export function checkConcertTemplate(payload:unknown, hash:unknown):TemplatePreflight;
