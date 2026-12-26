import { enc, get, item, json } from "./http.ts";
import type { WebSource } from "./types.ts";

export const books: WebSource = {
  name: "books", prefix: "book", label: "Book", unit: "downloads",
  guide: "public-domain books, roughly before 1930. Value: a title or author, not a topic.",
  url: (ref) => `https://www.gutenberg.org/ebooks/${ref}`,
  async search(q) {
    const j = await json(`https://gutendex.com/books/?search=${enc(q)}`);
    return j.results.slice(0, 10).map((b: any) => item({ id: `book:${b.id}`, title: b.title, channel: b.authors?.[0]?.name ?? "Unknown author", views: b.download_count, duration: 18_000, snippet: (b.subjects ?? []).slice(0, 4).join("; ") }));
  },
  async read(ref) {
    const f = (await json(`https://gutendex.com/books/${ref}/`)).formats, url = Object.keys(f).find((k) => k.startsWith("text/plain"));
    if (!url) return "";
    const raw = await (await get(f[url])).text(), body = raw.split(/\*\*\* ?START OF[^\n]*\n/)[1]?.split(/\*\*\* ?END OF/)[0] ?? raw;
    return body.replace(/\r/g, "").replace(/([^\n])\n(?=[^\n])/g, "$1 "); // unwrap hard line breaks
  },
};
