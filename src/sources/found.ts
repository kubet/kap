/** What a source gave besides its text. Kept while it is read, collected by whoever asked for the text. */
export type Picture = { url: string; caption: string };
export type Link = { id: string; title: string; about: string };
export type Found = { published?: number; pictures?: Picture[]; links?: Link[] };
const found = new Map<string, Found>();
export const note = (ref: string, more: Found) => void found.set(ref, { ...found.get(ref), ...more });
export const collect = (ref: string): Found => { const f = found.get(ref) ?? {}; found.delete(ref); return f; };
