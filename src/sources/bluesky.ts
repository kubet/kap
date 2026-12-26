import { daysSince, enc, item, json } from "./http.ts";
import type { WebSource } from "./types.ts";

const API = "https://api.bsky.app/xrpc";
export const bluesky: WebSource = {
  name: "bluesky", prefix: "bsky", label: "Bluesky", unit: "likes",
  guide: "short public posts by researchers, writers, journalists and developers. Value: 1-3 keywords.",
  url: (ref) => { const [did, key] = ref.split("/"); return `https://bsky.app/profile/${did}/post/${key}`; },
  async search(q) {
    const r = await json(`${API}/app.bsky.feed.searchPosts?limit=25&sort=top&q=${enc(q)}`);
    return r.posts.filter((p: any) => (p.record?.text ?? "").length > 60).map((p: any) => item({ id: `bsky:${p.author.did}/${p.uri.split("/").pop()}`, title: p.record.text.replace(/\s+/g, " ").slice(0, 120), channel: `@${p.author.handle}`, views: p.likeCount ?? 0, ageDays: daysSince(Date.parse(p.indexedAt)), duration: 60 + 10 * (p.replyCount ?? 0), snippet: p.record.text.slice(0, 300) }));
  },
  /** The post, the author's own continuation, and the replies. */
  async read(ref) {
    const [did, key] = ref.split("/"), out: string[] = [];
    const walk = (n: any) => { if (n?.post?.record?.text) out.push(`${n.post.author.handle}: ${n.post.record.text.replace(/\n+/g, " ")}`); for (const r of n?.replies ?? []) walk(r); };
    walk((await json(`${API}/app.bsky.feed.getPostThread?depth=6&uri=${enc(`at://${did}/app.bsky.feed.post/${key}`)}`)).thread);
    return out.join("\n");
  },
};
