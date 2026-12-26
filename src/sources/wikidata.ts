import { enc, item, json } from "./http.ts";
import type { WebSource } from "./types.ts";

export const wikidata: WebSource = {
  name: "wikidata", prefix: "wd", label: "Wikidata",
  guide: "bare facts about one person, place, work, company or species: dates, numbers, relations. Value: its name.",
  url: (ref) => `https://www.wikidata.org/wiki/${ref}`,
  async search(q) {
    const r = await json(`https://www.wikidata.org/w/api.php?action=wbsearchentities&language=en&format=json&limit=7&search=${enc(q)}`);
    return r.search.map((e: any) => item({ id: `wd:${e.id}`, title: e.label ?? e.id, channel: "Wikidata", duration: 120, snippet: e.description ?? "" }));
  },
  /** Statements as sentences; codes for other databases are left out. */
  async read(ref) {
    if (!/^Q\d+$/.test(ref)) throw new Error("not a Wikidata item");
    const q = `SELECT ?eLabel ?pLabel ?vLabel WHERE { BIND(wd:${ref} AS ?e) ?e ?d ?v . ?p wikibase:directClaim ?d ; wikibase:propertyType ?t . FILTER(?t IN (wikibase:WikibaseItem, wikibase:Time, wikibase:Quantity, wikibase:String, wikibase:Monolingualtext)) SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". } } LIMIT 400`;
    const rows = (await json(`https://query.wikidata.org/sparql?format=json&query=${enc(q)}`)).results.bindings, by = new Map<string, Set<string>>();
    for (const r of rows) { const v = r.vLabel?.value ?? ""; if (!v || /^Q\d+$/.test(v)) continue; by.set(r.pLabel.value, (by.get(r.pLabel.value) ?? new Set()).add(v.replace(/T00:00:00Z$/, ""))); }
    return [...by].map(([p, vs]) => `${rows[0].eLabel.value}, ${p}: ${[...vs].slice(0, 12).join(", ")}.`).join("\n");
  },
};
