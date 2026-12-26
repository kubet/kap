import { note } from "./found.ts";
import { idOf } from "./web.ts";
import { daysSince, enc, htmlToText, item, json } from "./http.ts";
import type { WebSource } from "./types.ts";

export const hackernews: WebSource = {
  name: "hackernews", prefix: "hn", label: "Hacker News", unit: "points", quotable: true,
  guide: "first-hand experience and arguments about software, startups, science. Value: 2-4 keywords.",
  url: (ref) => `https://news.ycombinator.com/item?id=${ref}`,
  async search(q) {
    const url = `https://hn.algolia.com/api/v1/search?tags=story&hitsPerPage=20&numericFilters=${enc("num_comments>0")}&query=${enc(q)}`;
    let hits = (await json(url)).hits;
    if (hits.length < 5) hits = (await json(`${url}&optionalWords=${enc(q)}`)).hits;
    // Each thread is its own voice: different people discuss it.
    return hits.map((h: any) => item({ id: `hn:${h.objectID}`, title: h.title ?? "", channel: `Hacker News: ${(h.title ?? "").slice(0, 40)}`, views: h.points ?? 0, ageDays: daysSince(h.created_at_i * 1000), duration: 60 + h.num_comments * 20, snippet: `${h.num_comments} comments` }));
  },
  async read(ref) {
    const out: string[] = [], walk = (n: any) => { if (n.text) out.push(`${n.author ?? "someone"}: ${htmlToText(n.text)}`); for (const c of n.children ?? []) walk(c); };
    const story = await json(`https://hn.algolia.com/api/v1/items/${ref}`), id = story.url ? idOf(story.url) : "";
    if (id) note(ref, { links: [{ id, title: story.title ?? "", about: "What the thread is about" }] });
    walk(story);
    return out.join("\n");
  },
};
