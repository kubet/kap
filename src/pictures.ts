import { enc, json } from "./sources/http.ts";

export type Picture = { src: string; thumb: string; credit: string };
/** Openly licensed pictures from Openverse. They are shown from where they live, with their credit; kap keeps no copies. */
export async function pictures(query: string): Promise<Picture[]> {
  const q = query.trim().slice(0, 100);
  if (!q) return [];
  const r = await json(`https://api.openverse.org/v1/images/?page_size=20&q=${enc(q)}`);
  return r.results.filter((p: any) => /^https:\/\/\S+\.(png|jpe?g|webp)$/i.test(p.url)).slice(0, 12).map((p: any) => ({
    src: p.url, thumb: `https://api.openverse.org/v1/images/${enc(p.id)}/thumb/`,
    credit: `${(p.title ?? "Untitled").slice(0, 80)}, ${p.creator ?? "unknown"} (${/^(cc0|pdm)$/.test(p.license) ? "public domain" : `CC ${p.license.toUpperCase()} ${p.license_version ?? ""}`.trim()})`,
  }));
}
