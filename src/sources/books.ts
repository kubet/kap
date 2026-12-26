import { enc, get, htmlToText, item, json } from "./http.ts";
import type { WebSource } from "./types.ts";

export const books: WebSource = {
  name: "books", prefix: "book", label: "Book", unit: "downloads",
  guide: "public-domain books, roughly before 1930. Value: a title or author, not a topic.",
  url: (ref) => `https://www.gutenberg.org/ebooks/${ref}`,
  async search(q) {
    const j = await Promise.race([json(`https://gutendex.com/books/?search=${enc(q)}`), new Promise<null>((r) => setTimeout(r, 4000, null))]).catch(() => null);
    if (!j) { // the index is often down or slow; the library's own feed has less detail
      const feed = await (await get(`https://www.gutenberg.org/ebooks/search.opds/?query=${enc(q)}`)).text(), tag = (e: string, t: string) => htmlToText(e.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1] ?? "").trim();
      return feed.split("<entry>").slice(1).flatMap((e) => { const id = e.match(/ebooks\/(\d+)\.opds/)?.[1]; return id ? [item({ id: `book:${id}`, title: tag(e, "title"), channel: tag(e, "content") || "Unknown author", duration: 18_000 })] : []; }).slice(0, 10);
    }
    return j.results.slice(0, 10).map((b: any) => item({ id: `book:${b.id}`, title: b.title, channel: b.authors?.[0]?.name ?? "Unknown author", views: b.download_count, duration: 18_000, snippet: (b.subjects ?? []).slice(0, 4).join("; ") }));
  },
  async read(ref) {
    const raw = await (await get(`https://www.gutenberg.org/cache/epub/${ref}/pg${ref}.txt`)).text(), body = raw.split(/\*\*\* ?START OF[^\n]*\n/)[1]?.split(/\*\*\* ?END OF/)[0] ?? raw;
    return body.replace(/\r/g, "").replace(/([^\n])\n(?=[^\n])/g, "$1 "); // unwrap hard line breaks
  },
};
