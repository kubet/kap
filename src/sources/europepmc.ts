import { daysSince, enc, get, htmlToText, item, json } from "./http.ts";
import type { WebSource } from "./types.ts";

const API = "https://www.ebi.ac.uk/europepmc/webservices/rest";
const find = async (q: string, size: number) => (await json(`${API}/search?format=json&resultType=core&pageSize=${size}&query=${enc(q)}`)).resultList.result as any[];
export const europepmc: WebSource = {
  name: "europepmc", prefix: "epmc", label: "Europe PMC", unit: "citations",
  guide: "medicine, health, nutrition, sport and biology studies, with the full text when it is open. Value: 2-5 keywords.",
  url: (ref) => `https://europepmc.org/article/${ref}`,
  async search(q) {
    return (await find(`${q} HAS_ABSTRACT:y`, 20)).map((p) => item({ id: `epmc:${p.source}/${p.id}`, title: htmlToText(p.title ?? ""), channel: p.authorList?.author?.[0]?.lastName ? `${p.authorList.author[0].lastName}${p.authorList.author.length > 1 ? " et al." : ""}` : p.journalInfo?.journal?.title ?? "Unknown", views: p.citedByCount ?? 0, ageDays: p.firstPublicationDate ? daysSince(Date.parse(p.firstPublicationDate)) : null, duration: p.pmcid && p.isOpenAccess === "Y" ? 1500 : 120, snippet: htmlToText(p.abstractText ?? "").trim().slice(0, 400) }));
  },
  async read(ref) {
    const [source, id] = ref.split("/"), p = (await find(`EXT_ID:${id} SRC:${source}`, 1))[0];
    if (!p) return "";
    if (p.pmcid && p.isOpenAccess === "Y") try {
      const xml = await (await get(`${API}/${p.pmcid}/fullTextXML`)).text(), body = xml.match(/<body\b[\s\S]*<\/body>/)?.[0];
      if (body) return `${htmlToText(p.abstractText ?? "")}\n${htmlToText(body.replace(/<(table-wrap|fig|xref|disp-formula|inline-formula)\b[\s\S]*?<\/\1>/g, " ").replace(/<(\/?)(sec|title)\b/g, "<$1p"))}`;
    } catch { /* the abstract still holds the main result */ }
    return htmlToText(p.abstractText ?? "").trim();
  },
};
