import type { Segment } from "../text.ts";
import { NoTranscript, YouTube, type Transcript, type Video } from "../youtube.ts";
import { arxiv } from "./arxiv.ts";
import { bluesky } from "./bluesky.ts";
import { books } from "./books.ts";
import { crossref } from "./crossref.ts";
import { europepmc } from "./europepmc.ts";
import { feed } from "./feed.ts";
import { github } from "./github.ts";
import { hackernews } from "./hackernews.ts";
import { esc } from "./http.ts";
import { stackexchange } from "./stackexchange.ts";
import type { Context, WebSource } from "./types.ts";
import { collect } from "./found.ts";
import { tiktok } from "./tiktok.ts";
import { web } from "./web.ts";
import { wikidata } from "./wikidata.ts";
import { wikipedia } from "./wikipedia.ts";
import { x } from "./x.ts";

const ALL: WebSource[] = [web, hackernews, bluesky, x, feed, wikipedia, wikidata, arxiv, europepmc, crossref, github, stackexchange, books, tiktok];
/** KAP_SOURCES picks a subset ("wikipedia,arxiv"), or "none" for YouTube only. KAP_WEB_SEARCH=0 turns the paid ones off. */
const allowed = (process.env.KAP_SOURCES ?? "").split(",").map((s) => s.trim()).filter(Boolean), paid = process.env.KAP_WEB_SEARCH !== "0";
for (const n of allowed) if (n !== "none" && !ALL.some((s) => s.name === n)) throw new Error(`KAP_SOURCES: unknown source "${n}", known: ${ALL.map((s) => s.name).join(", ")}`);
const ON = ALL.filter((s) => (!allowed.length || allowed.includes(s.name)) && (paid || !s.paid) && (s.needs?.() ?? true));

/** Reading a page is free even when searching for it is not. */
const ON_READ = ALL.filter((s) => (!allowed.length || allowed.includes(s.name)) && (s.needs?.() ?? true));

export const WEB = ON.map((s) => s.name);
/** The first plan uses only these; a paid search is for what they leave open. */
export const FREE = ON.filter((s) => !s.paid).map((s) => s.name);
export const isPaid = (kind: string) => ON.some((s) => s.name === kind && s.paid);
export const isWeb = (kind: string) => WEB.includes(kind);
export const isYouTube = (id: string) => !id.includes(":"); // other ids are prefixed: "hn:123"
const split = (id: string) => ({ source: ALL.find((s) => s.prefix === id.slice(0, id.indexOf(":"))), ref: id.slice(id.indexOf(":") + 1) });
export const sourceName = (id: string) => (isYouTube(id) ? "YouTube" : split(id).source?.label ?? "Web");
export const unit = (id: string) => (isYouTube(id) ? "views" : split(id).source?.unit ?? "");

const guide = (list: WebSource[]) => (list.length ? `YouTube is the main source. For each question also ask who would know this best: a paper, the maker’s own page, people who tried it, an encyclopedia. If one of these holds it, use it. Skip a source that does not fit the topic.\n${list.map((s) => `${s.name}: ${s.guide}`).join("\n")}` : "YouTube is the only source.");
export const GUIDE = guide(ON), FREE_GUIDE = guide(ON.filter((s) => !s.paid));

/** Something kap can open by its id. */
export const readable = (id: string) => isYouTube(id) || ON_READ.some((s) => s.prefix === id.slice(0, id.indexOf(":")));
/** Whose page it is, as far as the address tells. */
export const publisher = (id: string) => { const { source, ref } = split(id); return source?.name === "web" ? new URL(ref).hostname.replace(/^www\./, "") : source?.name === "github" ? ref.split("/")[0]! : source?.label ?? "Web"; };

/** Can be played, so a quote has a time. */
export const isVideo = (id: string) => isYouTube(id) || Boolean(split(id).source?.video);

/** Deep link: the second in a video, or the quoted words on a page. */
export function link(id: string, t: number, quote = ""): string {
  if (isYouTube(id)) return `https://youtu.be/${id}?t=${t}`;
  const { source, ref } = split(id), words = quote.trim().split(/\s+/).slice(0, 8).join(" ");
  return source ? source.url(ref) + (words && source.quotable ? `#:~:text=${esc(words)}` : "") : "";
}

/** Paragraphs become segments 20 "seconds" apart, so the windows made for transcripts also work on text. */
export function paragraphs(text: string): Segment[] {
  return text.split(/\n+/).map((p) => p.replace(/\s+/g, " ").trim()).filter((p) => p.length > 1).flatMap((p) => (p.length > 1500 ? p.match(/[\s\S]{1,1000}(?:\s|$)|\S+/g) ?? [p] : [p])).map((text, i) => ({ t: i * 20, text: text.trim() }));
}

export class Sources {
  constructor(private ctx: Context, private yt = new YouTube()) {}
  suggest(q: string) { return this.yt.suggest(q); }
  stats(id: string) { return this.yt.stats(id); }
  async find(kind: string, value: string): Promise<Video[]> {
    if (kind === "search" || kind === "related" || kind === "channel") return this.yt[kind](value);
    const s = ON.find((x) => x.name === kind);
    if (!s) throw new Error(ALL.some((x) => x.name === kind && x.paid) ? `"${kind}" uses paid web search, which is off: remove KAP_WEB_SEARCH=0` : `unknown source "${kind}"`);
    return s.search(value, this.ctx);
  }
  async transcript(id: string): Promise<Transcript> {
    if (isYouTube(id)) return this.yt.transcript(id);
    const { source, ref } = split(id);
    if (!source) throw new Error(`unknown source for "${id}"`);
    const text = await source.read(ref), segments = typeof text === "string" ? paragraphs(text) : text;
    if (!segments.length) throw new NoTranscript("no readable text");
    return { lang: "en", auto: false, segments, ...collect(ref) };
  }
}
