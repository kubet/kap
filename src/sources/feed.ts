import { daysSince, htmlToText, item } from "./http.ts";
import type { WebSource } from "./types.ts";
import { article, page } from "./web.ts";

const tag = (x: string, ...names: string[]) => { for (const n of names) { const m = x.match(new RegExp(`<${n}\\b[^>]*>([\\s\\S]*?)</${n}>`, "i")); if (m) return htmlToText(htmlToText(m[1]!.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1"))).replace(/\s+/g, " ").trim(); } return ""; };
const attr = (x: string, n: string) => x.match(new RegExp(`\\b${n}=["']([^"']+)`, "i"))?.[1]?.replace(/&amp;/g, "&") ?? "";

/** RSS and Atom. */
export function entries(xml: string, base: string) {
  const site = tag(xml.replace(/<(item|entry)\b[\s\S]*/i, ""), "title") || new URL(base).hostname;
  return (xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) ?? []).flatMap((e) => {
    const links = e.match(/<link\b[^>]*>/gi) ?? [], atom = links.find((l) => /rel=["']alternate/i.test(l)) ?? links.find((l) => attr(l, "href") && !/\brel=/i.test(l)) ?? "";
    const href = attr(atom, "href") || tag(e, "link");
    try { return [{ site, url: new URL(href, base).href, title: tag(e, "title"), about: tag(e, "description", "summary", "content:encoded", "content").slice(0, 300), at: Date.parse(tag(e, "pubDate", "published", "updated", "dc:date")) }]; } catch { return []; }
  }).filter((e) => e.title && /^https?:/.test(e.url));
}

export const feed: WebSource = {
  name: "feed", prefix: "feed", label: "Blog", quotable: true,
  guide: "the newest posts of one blog or news site you know by address, such as a practitioner's own site. Value: the address, like example.com/blog.",
  url: (ref) => ref,
  async search(value) {
    const start = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    let { url, text } = await page(start, true);
    if (!/<(rss|feed|rdf:RDF)\b/i.test(text.slice(0, 2000))) {
      const link = (text.match(/<link\b[^>]*>/gi) ?? []).find((l) => /application\/(rss|atom)\+xml/i.test(l));
      if (!link) throw new Error("this site has no feed");
      ({ url, text } = await page(new URL(attr(link, "href"), url).href, true));
    }
    return entries(text, url).slice(0, 30).map((e) => item({ id: `feed:${e.url}`, title: e.title, channel: e.site, ageDays: Number.isNaN(e.at) ? null : daysSince(e.at), snippet: e.about }));
  },
  read: article,
};
