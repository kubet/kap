import { lookup } from "node:dns/promises";
import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import { NoTranscript } from "../youtube.ts";
import { get, htmlToText, item } from "./http.ts";
import type { WebSource } from "./types.ts";

/** Hosts that have their own source here, or no readable text. */
const ELSEWHERE = /(^|\.)(youtube\.com|youtu\.be|x\.com|twitter\.com|wikipedia\.org|arxiv\.org|github\.com|news\.ycombinator\.com|stackoverflow\.com|stackexchange\.com|instagram\.com|tiktok\.com|facebook\.com|pinterest\.com)$/;
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const PUBMED = /^https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)/; // a library, not a voice: every study counts on its own
const clean = (u: string) => { const x = new URL(u); for (const k of [...x.searchParams.keys()]) if (/^(utm_|fbclid|gclid)/.test(k)) x.searchParams.delete(k); x.hash = ""; return x.href; };

export const web: WebSource = {
  name: "web", prefix: "web", label: "Web", quotable: true, paid: true,
  guide: "articles, studies, documentation and news from the open web. Good for facts, numbers and expert writing. Each search costs about $0.025, as much as reading several videos, so use it only for what videos will not say. Value: a plain question or 3-8 words.",
  url: (ref) => ref,
  async search(q, ctx) {
    const hits = await ctx.web(`Find the 12 most useful pages about: ${q}\nPrefer primary sources, studies, official pages and people with first-hand knowledge. Avoid content farms, listicles and shops.`);
    const seen = new Set<string>();
    return hits.filter((h) => /^https?:/.test(h.url) && !/\.pdf($|[?#])/i.test(h.url) && hostOf(h.url) && !ELSEWHERE.test(hostOf(h.url))).map((h) => ({ ...h, url: clean(h.url) })).filter((h) => !seen.has(h.url) && seen.add(h.url))
      .map((h) => item({ id: `web:${h.url}`, title: h.title, channel: PUBMED.test(h.url) ? `PubMed: ${h.title.slice(0, 40)}` : hostOf(h.url), snippet: h.about }));
  },
  async read(ref) {
    const study = ref.match(PUBMED)?.[1];
    if (study) return (await get(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&id=${study}&rettype=abstract&retmode=text`, {}, 400)).text().then((t) => t.replace(/([^\n])\n(?!\n)/g, "$1 "));
    return article(ref);
  },
};

/** The article itself, without menus, ads and comments: the reader mode of Firefox. */
export async function article(ref: string): Promise<string> {
  const { text: html } = await page(ref);
  const main = new Readability(parseHTML(html).document as any).parse()?.content ?? "";
  const text = htmlToText(main).split("\n").map((l) => l.trim()).filter(Boolean).join("\n");
  if (text.length < 400) throw new NoTranscript("no readable text, or a wall for programs");
  return text;
}

const privateIp = (ip: string) => /^(0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|2(2[4-9]|[34]\d|5[0-5])\.)/.test(ip) || /^(::1?$|f[cde]|::ffff:)/i.test(ip);
/** The address was chosen by a search engine, so it may only lead to the public internet, also after a redirect. */
export async function publicUrl(u: string): Promise<URL> {
  const url = new URL(u), host = url.hostname.replace(/^\[|\]$/g, "");
  if (!/^https?:$/.test(url.protocol) || (url.port && !["80", "443"].includes(url.port)) || url.username) throw new Error("not a public web address");
  const ips = await lookup(host, { all: true });
  if (!ips.length || ips.some((i) => privateIp(i.address))) throw new Error("not a public web address");
  return url;
}
export async function page(ref: string, xml = false): Promise<{ url: string; text: string }> {
  let url = await publicUrl(ref);
  for (let hop = 0; hop < 5; hop++) {
    const r = await fetch(url, { redirect: "manual", headers: { "user-agent": "Mozilla/5.0 (compatible; kap/0.2; research tool)", accept: xml ? "application/rss+xml, application/atom+xml, text/html" : "text/html" }, signal: AbortSignal.timeout(15_000) });
    const to = r.headers.get("location");
    if (r.status >= 300 && r.status < 400 && to) { url = await publicUrl(new URL(to, url).href); continue; }
    if (!r.ok) throw new Error(`${url.hostname} failed (${r.status})`);
    if (!(xml ? /html|text\/plain|xml/ : /html|text\/plain/).test(r.headers.get("content-type") ?? "")) throw new Error("not a text page");
    let out = ""; const dec = new TextDecoder();
    for await (const part of r.body as unknown as AsyncIterable<Uint8Array>) { out += dec.decode(part, { stream: true }); if (out.length > 4e6) break; }
    return { url: url.href, text: out };
  }
  throw new Error("too many redirects");
}
