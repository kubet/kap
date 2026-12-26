import { note } from "./found.ts";
import { enc, esc, item, json } from "./http.ts";
import type { WebSource } from "./types.ts";

export const wikipedia: WebSource = {
  name: "wikipedia", prefix: "wiki", label: "Wikipedia", quotable: true,
  guide: "background facts on any topic. Value: article title or keywords.",
  url: (ref) => `https://en.wikipedia.org/wiki/${esc(ref.replace(/ /g, "_"))}`,
  async search(q) {
    const j = await json(`https://en.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=10&prop=info%7Cextracts&exintro=1&explaintext=1&exlimit=10&exsentences=2&gsrsearch=${enc(q)}`);
    return Object.values<any>(j.query?.pages ?? {}).sort((a, b) => a.index - b.index).map((p) => item({ id: `wiki:${p.title}`, title: p.title, channel: "Wikipedia", duration: Math.round(p.length / 17), snippet: p.extract ?? "" }));
  },
  async read(ref) {
    const media = await json(`https://en.wikipedia.org/api/rest_v1/page/media-list/${enc(ref.replace(/ /g, "_"))}`).catch(() => ({}));
    note(ref, { pictures: (media.items ?? []).filter((m: any) => m.type === "image" && m.srcset?.length && !/\.(svg|gif)/i.test(m.srcset[0].src)).slice(0, 12).map((m: any) => ({ url: `https:${m.srcset[0].src}`.replace(/^https:https:/, "https:").replace(/\?.*$/, ""), caption: (m.caption?.text ?? m.title ?? "").replace(/^File:|\.\w+$/g, "").replace(/\s+/g, " ").trim().slice(0, 240) })) });
    const j = await json(`https://en.wikipedia.org/w/api.php?action=query&format=json&prop=extracts&explaintext=1&titles=${enc(ref)}`);
    return (Object.values<any>(j.query?.pages ?? {})[0]?.extract ?? "").split(/\n==\s*(?:See also|References|Notes|Further reading|External links)\s*==/)[0].replace(/^=+\s*(.*?)\s*=+$/gm, "$1");
  },
};
