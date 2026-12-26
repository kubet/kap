import { daysSince, enc, get, htmlToText, item, json } from "./http.ts";
import type { WebSource } from "./types.ts";

const API = "https://www.ebi.ac.uk/europepmc/webservices/rest";
const find = async (q: string, size: number) => (await json(`${API}/search?format=json&resultType=core&pageSize=${size}&query=${enc(q)}`)).resultList.result as any[];
/** The body of a paper as text, "" if it is not free to read. Two libraries hold the same papers; either can be down. */
export async function fullText(pmcid: string): Promise<string> {
  for (const [url, gap] of [[`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&id=${pmcid.replace(/\D/g, "")}&retmode=xml`, 400], [`${API}/${pmcid}/fullTextXML`, 0]] as const) try {
    const body = bodyText(await (await get(url, {}, gap)).text());
    if (body) return body;
  } catch { /* try the other one */ }
  return "";
}
export const bodyText = (xml: string) => htmlToText((xml.match(/<body\b[\s\S]*<\/body>/)?.[0] ?? "").replace(/<(table-wrap|fig|xref|disp-formula|inline-formula)\b[^>]*?(?:\/>|>[\s\S]*?<\/\1>)/g, " ").replace(/<(\/?)(sec|title)\b/g, "<$1p")).trim();
/** A paper that is known only by its DOI. */
export async function byDoi(doi: string): Promise<string> { const p = (await find(`DOI:"${doi.replace(/"/g, "")}"`, 1))[0]; return p?.pmcid ? fullText(p.pmcid) : ""; }

export const europepmc: WebSource = {
  name: "europepmc", prefix: "epmc", label: "Europe PMC", unit: "citations",
  guide: "medicine, health, nutrition, sport and biology studies, with the full text when it is open. Value: 2-5 keywords.",
  url: (ref) => `https://europepmc.org/article/${ref}`,
  async search(q) {
    return (await find(`${q} HAS_ABSTRACT:y`, 20)).map((p) => item({ id: `epmc:${p.source}/${p.id}`, title: htmlToText(p.title ?? ""), channel: p.authorList?.author?.[0]?.lastName ? `${p.authorList.author[0].lastName}${p.authorList.author.length > 1 ? " et al." : ""}` : p.journalInfo?.journal?.title ?? "Unknown", views: p.citedByCount ?? 0, ageDays: p.firstPublicationDate ? daysSince(Date.parse(p.firstPublicationDate)) : null, duration: p.pmcid ? 3600 : 120, snippet: htmlToText(p.abstractText ?? "").trim().slice(0, 400) }));
  },
  async read(ref) {
    const [source, id] = ref.split("/"), p = (await find(`EXT_ID:${id} SRC:${source}`, 1))[0];
    if (!p) return "";
    const body = p.pmcid ? await fullText(p.pmcid) : "";
    if (body) return `${htmlToText(p.abstractText ?? "")}\n${body}`;
    return htmlToText(p.abstractText ?? "").trim();
  },
};
