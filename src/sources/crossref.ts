import { daysSince, enc, htmlToText, item, json } from "./http.ts";
import { byDoi } from "./europepmc.ts";
import type { WebSource } from "./types.ts";

export const crossref: WebSource = {
  name: "crossref", prefix: "doi", label: "Crossref", unit: "citations",
  guide: "abstracts of peer-reviewed papers in every field, such as medicine, psychology, history, economics. Value: 3-6 keywords.",
  url: (ref) => `https://doi.org/${ref}`,
  async search(q) {
    const r = await json(`https://api.crossref.org/works?rows=20&filter=has-abstract:true,type:journal-article&select=DOI,title,abstract,is-referenced-by-count,author,container-title,created&query=${enc(q)}`);
    return r.message.items.map((w: any) => item({ id: `doi:${w.DOI}`, title: htmlToText(w.title?.[0] ?? ""), channel: w.author?.[0]?.family ? `${w.author[0].family}${w.author.length > 1 ? " et al." : ""}` : w["container-title"]?.[0] ?? "Unknown", views: w["is-referenced-by-count"] ?? 0, ageDays: daysSince(w.created?.timestamp ?? Date.now()), duration: 120, snippet: htmlToText(w.abstract ?? "").trim().slice(0, 400) }));
  },
  async read(ref) {
    const [abstract, body] = await Promise.all([json(`https://api.crossref.org/works/${enc(ref)}`).then((r) => htmlToText(r.message.abstract ?? "").trim()), byDoi(ref).catch(() => "")]);
    return `${abstract}\n${body}`.trim();
  },
};
