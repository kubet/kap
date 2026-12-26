import { note } from "./found.ts";
import { around } from "./web.ts";
import { daysSince, enc, get, htmlToText, item } from "./http.ts";
import type { WebSource } from "./types.ts";

export const arxiv: WebSource = {
  name: "arxiv", prefix: "arxiv", label: "arXiv",
  guide: "research papers in computing, maths, physics, quantitative fields. Value: 2-4 keywords.",
  url: (ref) => `https://arxiv.org/abs/${ref}`,
  async search(q) {
    const terms = q.replace(/[^\p{L}\p{N}\s-]/gu, " ").split(/\s+/).filter(Boolean).map((w) => `all:${w}`);
    const ask = async (op: string) => (await (await get(`https://export.arxiv.org/api/query?max_results=15&sortBy=relevance&search_query=${enc(terms.join(` ${op} `))}`, {}, 3000)).text()).split("<entry>").slice(1);
    let entries = await ask("AND");
    if (!entries.length) entries = await ask("OR");
    const tag = (e: string, t: string) => htmlToText(e.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1] ?? "").replace(/\s+/g, " ").trim();
    return entries.map((e) => item({ id: `arxiv:${tag(e, "id").replace(/^.*\/abs\//, "").replace(/v\d+$/, "")}`, title: tag(e, "title"), channel: `${tag(e, "name")} et al.`, ageDays: daysSince(Date.parse(tag(e, "published"))), duration: 2700, snippet: tag(e, "summary") }));
  },
  async read(ref) {
    const page = await get(`https://arxiv.org/html/${ref}`).then((r) => r.text(), () => ""), body = page.match(/<article[\s\S]*<\/article>/)?.[0];
    if (body) note(ref, { pictures: around(`<html><body>${body}</body></html>`, new URL(page.match(/<base href="([^"]+)"/)?.[1] ?? "/html/", "https://arxiv.org").href).pictures });
    if (body) return htmlToText(body.split(/<section[^>]*class="[^"]*ltx_bibliography/)[0]!);
    return htmlToText((await (await get(`https://export.arxiv.org/api/query?id_list=${ref}`, {}, 3000)).text()).match(/<summary>([\s\S]*?)<\/summary>/)?.[1] ?? ""); // older papers have no HTML version
  },
};
