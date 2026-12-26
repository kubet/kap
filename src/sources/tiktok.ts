import { hasBrowser, render } from "../browser.ts";
import type { Segment } from "../text.ts";
import { daysSince, item } from "./http.ts";
import type { WebSource } from "./types.ts";

type Clip = { id: string; by: string; desc: string; plays: number; likes: number; at: number; seconds: number; vtt: string };
/** Runs inside the page: opens the listed videos and keeps only their numbers and captions, so little data leaves the browser. */
const LOOK = (max: number) => `(async()=>{const seen=[...new Set([...document.querySelectorAll('a[href*="/video/"]')].map(a=>a.href.match(/@[\\w.]+\\/video\\/\\d+/)?.[0]).filter(Boolean))].slice(0,${max});if(!seen.length){const own=location.pathname.match(/@[\\w.]+\\/video\\/\\d+/);if(own)seen.push(own[0])}
const one=async p=>{try{const h=await(await fetch('/'+p)).text(),j=JSON.parse(h.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\\s\\S]*?)<\\/script>/)[1]).__DEFAULT_SCOPE__['webapp.video-detail'].itemInfo.itemStruct,s=(j.video.subtitleInfos||[]).filter(x=>x.Format==='webvtt'),u=s.find(x=>/^en/.test(x.LanguageCodeName))||s[0];let vtt='';if(u)try{vtt=await(await fetch(u.Url)).text()}catch{}
return{id:p,by:j.author.uniqueId,desc:j.desc||'',plays:+j.stats.playCount||0,likes:+j.stats.diggCount||0,at:+j.createTime||0,seconds:j.video.duration||0,vtt}}catch{return null}};
const out=[],end=Date.now()+18000;for(let i=0;i<seen.length&&Date.now()<end;i+=8)out.push(...await Promise.all(seen.slice(i,i+8).map(one)));return JSON.stringify(out.filter(Boolean))})()`;
const known = new Map<string, Clip>();
async function look(url: string, max: number): Promise<Clip[]> {
  const clips = JSON.parse((await render(url, LOOK(max), max ? 'a[href*="/video/"]' : "")).result || "[]") as Clip[];
  for (const c of clips) known.set(c.id, c);
  return clips;
}

/** WebVTT captions as timed lines. */
export function captions(vtt: string): Segment[] {
  return vtt.split(/\n\s*\n/).flatMap((b) => { const m = b.match(/(?:(\d+):)?(\d\d):(\d\d)[.,]\d+\s*-->[^\n]*\n([\s\S]+)/); return m ? [{ t: Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]), text: m[4]!.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim() }] : []; }).filter((s) => s.text);
}
const words = (c: Clip): Segment[] => { const said = captions(c.vtt); return said.length > 3 ? said : c.desc.length > 200 ? [{ t: 0, text: c.desc }] : []; };

/** TikTok shows its public pages only to a real browser, so this source exists only with a Platinum key. */
export const tiktok: WebSource = {
  name: "tiktok", prefix: "tt", label: "TikTok", unit: "views", video: true, needs: hasBrowser,
  guide: "short videos with what is said in them: hands-on tricks, demonstrations, trends, products, food, fitness, places, what a crowd really does. Weak for theory. Value: a hashtag of one or two words, like sourdough or marathontraining.",
  url: (ref) => `https://www.tiktok.com/${ref}`,
  async search(q) {
    const tag = q.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").trim();
    let clips = await look(`https://www.tiktok.com/tag/${encodeURIComponent(tag.replace(/\s+/g, ""))}`, 24);
    if (clips.length < 5 && /\s/.test(tag)) clips = [...clips, ...(await look(`https://www.tiktok.com/discover/${encodeURIComponent(tag.replace(/\s+/g, "-"))}`, 24))];
    return clips.filter((c) => words(c).length).map((c) => item({ id: `tt:${c.id}`, title: c.desc.replace(/\s+/g, " ").slice(0, 110) || `@${c.by}`, channel: `@${c.by}`, views: c.plays, ageDays: c.at ? daysSince(c.at * 1000) : null, duration: c.seconds, snippet: words(c).map((s) => s.text).join(" ").slice(0, 300) }));
  },
  async read(ref) {
    const c = known.get(ref) ?? (await look(`https://www.tiktok.com/${ref}`, 0))[0];
    return c ? words(c) : "";
  },
};
