import { daysSince, enc, get, htmlToText, item, json } from "./http.ts";
import type { WebSource } from "./types.ts";

const headers = () => ({ accept: "application/vnd.github+json", ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) });

export const github: WebSource = {
  name: "github", prefix: "gh", label: "GitHub", unit: "stars", quotable: true,
  guide: "software projects and tools only. Value: 2-4 keywords.",
  url: (ref) => `https://github.com/${ref}`,
  async search(q) {
    const j = await json(`https://api.github.com/search/repositories?per_page=15&q=${enc(q)}`, headers());
    return j.items.map((r: any) => item({ id: `gh:${r.full_name}`, title: r.full_name, channel: r.owner?.login ?? "", views: r.stargazers_count, ageDays: daysSince(Date.parse(r.pushed_at)), snippet: r.description ?? "" }));
  },
  async read(ref) {
    return htmlToText(await (await get(`https://api.github.com/repos/${ref}/readme`, { ...headers(), accept: "application/vnd.github.raw+json" })).text());
  },
};
