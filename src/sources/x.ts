import { daysSince, enc, item, json } from "./http.ts";
import type { WebSource } from "./types.ts";

const API = "https://api.fxtwitter.com/2";
/** X has no free search. Reading a known person's posts needs no account, so that is what this does. */
export const x: WebSource = {
  name: "x", prefix: "x", label: "X", unit: "likes",
  guide: "recent posts of one known practitioner, founder or researcher on X. It cannot search by topic. Value: the exact handle, like @karpathy, and only if you are sure of it.",
  url: (ref) => `https://x.com/i/status/${ref}`,
  async search(value) {
    const handle = value.trim().replace(/^@|^https?:\/\/(www\.)?(x|twitter)\.com\//gi, "").replace(/[/?].*$/, "");
    if (!/^\w{1,15}$/.test(handle)) throw new Error("X needs one handle, like @karpathy");
    const r = await json(`${API}/profile/${enc(handle)}/statuses?count=40`);
    return (r.results ?? []).filter((t: any) => t.type === "status" && !t.reposted_by && (t.text ?? "").length > 60).map((t: any) => item({ id: `x:${t.id}`, title: t.text.replace(/\s+/g, " ").slice(0, 120), channel: `@${t.author.screen_name}`, views: t.likes ?? 0, ageDays: daysSince(t.created_timestamp * 1000), duration: 60, snippet: `${t.author.name}, ${t.author.followers ?? 0} followers: ${t.text.slice(0, 300)}` }));
  },
  async read(ref) {
    const r = await json(`${API}/thread/${enc(ref)}`), all = r.thread?.length ? r.thread : [r.status];
    return all.filter(Boolean).flatMap((t: any) => [t.text, t.quote && `Quoting @${t.quote.author.screen_name}: ${t.quote.text}`]).filter(Boolean).join("\n");
  },
};
