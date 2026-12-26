import { daysSince, enc, esc, htmlToText, item, json } from "./http.ts";
import { byDoi } from "./europepmc.ts";
import type { Video } from "../youtube.ts";
import type { WebSource } from "./types.ts";

/** OpenAlex stores an abstract as the places of each word. */
export const unindex = (at: Record<string, number[]> | null | undefined): string => Object.entries(at ?? {}).flatMap(([w, ns]) => ns.map((n) => [n, w] as const)).sort((a, b) => a[0] - b[0]).map((x) => x[1]).join(" ");
/** OpenAlex covers the same papers and ranks them better in a fifth of the time, about 100 searches a day without a key. After that Crossref answers. */
async function openalex(q: string): Promise<Video[]> {
  const r = await json(`https://api.openalex.org/works?search=${enc(q.replace(/[,|:!]/g, " "))}&filter=has_abstract:true,has_doi:true,is_retracted:false,type:${enc("article|review")}&per-page=20&select=doi,title,publication_date,cited_by_count,authorships,abstract_inverted_index`);
  return r.results.filter((w: any) => w.title && w.doi).map((w: any) => item({ id: `doi:${w.doi.replace(/^https?:\/\/doi\.org\//, "")}`, title: htmlToText(w.title), channel: w.authorships?.[0]?.author?.display_name ? `${w.authorships[0].author.display_name.split(" ").at(-1)}${w.authorships.length > 1 ? " et al." : ""}` : "Unknown", views: w.cited_by_count ?? 0, ageDays: w.publication_date ? daysSince(Date.parse(w.publication_date)) : null, duration: 120, snippet: unindex(w.abstract_inverted_index).slice(0, 400) }));
}

export const crossref: WebSource = {
  name: "crossref", prefix: "doi", label: "Crossref", unit: "citations",
  guide: "abstracts of peer-reviewed papers in every field, such as medicine, psychology, history, economics. Value: 3-6 keywords.",
  url: (ref) => `https://doi.org/${ref}`,
  async search(q) {
    const quick = await openalex(q).catch(() => []); if (quick.length) return quick;
    const r = await json(`https://api.crossref.org/works?rows=20&filter=has-abstract:true,type:journal-article&select=DOI,title,abstract,is-referenced-by-count,author,container-title,created&query=${enc(q)}`);
    return r.message.items.map((w: any) => item({ id: `doi:${w.DOI}`, title: htmlToText(w.title?.[0] ?? ""), channel: w.author?.[0]?.family ? `${w.author[0].family}${w.author.length > 1 ? " et al." : ""}` : w["container-title"]?.[0] ?? "Unknown", views: w["is-referenced-by-count"] ?? 0, ageDays: daysSince(w.created?.timestamp ?? Date.now()), duration: 120, snippet: htmlToText(w.abstract ?? "").trim().slice(0, 400) }));
  },
  async read(ref) {
    const [abstract, body] = await Promise.all([json(`https://api.crossref.org/works/${enc(ref)}`).then((r) => htmlToText(r.message.abstract ?? "").trim(), () => "").then(async (a) => a || unindex((await json(`https://api.openalex.org/works/doi:${esc(ref).replace(/%2f/gi, "/")}?select=abstract_inverted_index`)).abstract_inverted_index)), byDoi(ref).catch(() => "")]);
    return `${abstract}\n${body}`.trim();
  },
};
