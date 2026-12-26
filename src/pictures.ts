import { enc, htmlToText } from "./sources/http.ts";

export type Picture = { src: string; small: string; thumb: string; credit: string; page: string };
/** One try, no waiting: a picture is nice to have, and there are other libraries. */
const ask = async (url: string): Promise<any> => { const r = await fetch(url, { headers: { "user-agent": "kap (research tool; github.com/kubet/kap)" }, signal: AbortSignal.timeout(9000) }); if (!r.ok) throw new Error(`${new URL(url).hostname} failed (${r.status})`); return r.json(); };

/** Openly licensed pictures of all kinds. */
async function openverse(q: string): Promise<Picture[]> {
  return (await ask(`https://api.openverse.org/v1/images/?page_size=20&q=${enc(q)}`)).results.filter((p: any) => /^https:\/\/\S+\.(png|jpe?g|webp)$/i.test(p.url)).slice(0, 12).map((p: any) => ({
    src: p.url, small: p.url, page: p.foreign_landing_url ?? p.url, thumb: `https://api.openverse.org/v1/images/${enc(p.id)}/thumb/`,
    credit: `${(p.title ?? "Untitled").slice(0, 80)}, ${p.creator ?? "unknown"} (${/^(cc0|pdm)$/.test(p.license) ? "public domain" : `CC ${p.license.toUpperCase()} ${p.license_version ?? ""}`.trim()})`,
  }));
}
/** Wikimedia Commons: photos, and most of the famous paintings. */
async function commons(q: string): Promise<Picture[]> {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=14&gsrsearch=${enc(`${q} filetype:bitmap`)}&prop=imageinfo&iiprop=${enc("url|size|extmetadata")}&iiurlwidth=1280`;
  let r = await ask(url); if (r.error) { await Bun.sleep(1500); r = await ask(url); } // "too busy" usually passes at once
  return Object.values<any>(r.query?.pages ?? {}).sort((a, b) => a.index - b.index).flatMap((p) => {
    const i = p.imageinfo?.[0], m = i?.extmetadata ?? {}, text = (k: string) => htmlToText(m[k]?.value ?? "").replace(/\s+/g, " ").trim();
    return i?.width >= 1200 && i.thumburl && !/\b(AI|Imagen|Midjourney|DALL|Stable Diffusion|generated)\b/i.test(`${p.title} ${text("Artist")} ${text("Categories")}`) ? [{ src: i.thumburl.replace(/\?.*$/, ""), small: i.thumburl.replace(/\?.*$/, "").replace(/\/1280px-/, "/960px-"), page: i.descriptionurl, thumb: i.thumburl.replace(/\?.*$/, "").replace(/\/1280px-/, "/500px-"), credit: `${p.title.replace(/^File:|\.\w+$/g, "").slice(0, 80)}, ${text("Artist").slice(0, 50) || "unknown"} (${text("LicenseShortName") || "free"})` }] : [];
  });
}
/** The Cleveland Museum of Art gives its public-domain works away. */
async function museum(q: string): Promise<Picture[]> {
  return (await ask(`https://openaccess-api.clevelandart.org/api/artworks/?q=${enc(q)}&has_image=1&cc0&limit=40`)).data.filter((a: any) => /^(Painting|Print|Drawing|Photograph)$/.test(a.type) && a.images?.web?.url && a.images?.print?.url).slice(0, 8).map((a: any) => ({
    src: a.images.print.url, small: a.images.web.url, page: a.url, thumb: a.images.web.url, credit: `${a.title.slice(0, 80)}, ${(a.creators?.[0]?.description ?? "unknown").replace(/\s*\(.*$/, "")} (Cleveland Museum of Art)`,
  }));
}
const none = () => [] as Picture[];

/** Pictures for the editor. They are shown from where they live, with their credit; kap keeps no copies. */
export async function pictures(query: string): Promise<Picture[]> {
  const q = query.trim().slice(0, 100);
  if (!q) return [];
  const [a, b] = await Promise.all([commons(q).catch(none), openverse(q).catch(none)]);
  return Array.from({ length: 12 }, (_, i) => [a[i], b[i]]).flat().filter((p) => p !== undefined).slice(0, 12);
}
/** What a cover can be made of: art for the idea, photos for the thing. */
export async function gallery(art: string[], scene: string[], photo: string[]): Promise<Picture[]> {
  const found = await Promise.all([...art.map((q) => museum(q).then((p) => p.slice(0, 4), none)), ...scene.map((q) => commons(`${q} painting`).then((p) => p.slice(0, 5), none)), ...photo.map((q) => commons(q).then((p) => p.slice(0, 5), none))]);
  return [...new Map(found.flat().map((p) => [p.src, p])).values()];
}
