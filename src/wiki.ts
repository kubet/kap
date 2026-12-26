import type { Database } from "bun:sqlite";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimsOf, conflicts, questions, type Claim, type Run } from "./db.ts";
import { obj, str, type LLM } from "./llm.ts";
import { isYouTube, link, sourceName } from "./sources/index.ts";
import { clock, enforceCitations, reach, slug } from "./text.ts";

const STYLE = `Plain, dense Markdown. Every sentence and bullet must end with the ids of the claims that prove it, like [c12] or [c12][c40]; anything uncited is deleted automatically. State only what the claims say. Merge overlapping claims into one sentence. Prefer claims backed by more channels, then by widely watched and well liked videos, but never present popularity as proof; mark single-source ones with "one source says" when it matters. Attribute opinions. If claims conflict, say so and cite both. No introduction, no conclusion, no filler, no title.`;

/** Rewrites only pages whose claims changed. Pages are rewritten, never appended to, so they stay short. */
export async function updateWiki(db: Database, llm: LLM, run: Run, final: boolean): Promise<string> {
  const claims = claimsOf(db, run.id), qs = questions(db, run.id), ks = conflicts(db, run.id);
  const list = (cs: Claim[]) => cs.map((c) => `[c${c.id}] (${c.support} channels, ${isYouTube(c.source) ? reach(c.views, c.likes) : sourceName(c.source)}, ${c.kind}) ${c.text}`).join("\n");
  const write = async (key: string, facts: string, prompt: string, allowed: Claim[]) => {
    const hash = Bun.hash(facts).toString(36);
    const old = db.query<{ hash: string; body: string }, [number, string]>("SELECT hash, body FROM page WHERE run_id = ? AND key = ?").get(run.id, key);
    if (old?.hash === hash) return old.body;
    const r = await llm.json<{ markdown: string }>("write", `${prompt}\n${STYLE}`, facts, obj({ markdown: str }));
    const body = enforceCitations(r.markdown, new Set(allowed.map((c) => c.id)));
    db.query("INSERT OR REPLACE INTO page VALUES (?, ?, ?, ?)").run(run.id, key, hash, body);
    return body;
  };

  const pages = (await Promise.all(qs.map(async (q) => {
    const mine = claims.filter((c) => c.question_id === q.id).slice(0, 60);
    if (mine.length < 2) return null;
    const ids = new Set(mine.map((c) => c.id)), clash = ks.filter((k) => ids.has(k.a) && ids.has(k.b));
    const facts = `Question: ${q.text}\n\nClaims:\n${list(mine)}\n\nConflicts: ${clash.map((k) => `c${k.a} vs c${k.b}`).join(", ") || "none"}`;
    const body = await write(`q${q.id}`, facts, "Write the wiki page answering this question. Start with the direct answer in 1-2 sentences, then the details that matter, under short ## headings only if needed. At most 350 words.", mine);
    return { q, body, file: `${slug(q.text)}-q${q.id}.md` };
  }))).filter((p) => p !== null);

  const top = claims.slice(0, 80);
  const overview = final && claims.length
    ? await write("index", `Seed: ${run.seed}\nBrief: ${run.brief}\n\nClaims:\n${list(top)}\n\nConflicts: ${ks.map((k) => `c${k.a} vs c${k.b}`).join(", ") || "none"}`,
      "Write the top summary of this research: the 5-8 findings that matter most to the brief, as bullets, most important first, including the most surprising and the most disputed. At most 200 words.", top)
    : db.query<{ body: string }, [number]>("SELECT body FROM page WHERE run_id = ? AND key = 'index'").get(run.id)?.body ?? "";

  const proof = new Map<number, { video_id: string; t: number; channel: string; quote: string }[]>();
  for (const e of db.query<{ claim_id: number; video_id: string; t: number; channel: string; quote: string }, [number]>("SELECT e.* FROM evidence e JOIN claim c ON c.id = e.claim_id WHERE c.run_id = ? ORDER BY e.rowid").all(run.id)) proof.set(e.claim_id, [...(proof.get(e.claim_id) ?? []), e]);
  const cite = (md: string) => md.replace(/(?:\s*\[c\d+\])+/g, (group) => citations([...group.matchAll(/\d+/g)].map((m) => proof.get(Number(m[0])) ?? []))
    .map((e) => ` [${e.channel.replace(/[[\]]/g, "") || "video"}${isYouTube(e.video_id) ? ` ${clock(e.t)}` : ""}](${link(e.video_id, e.t, e.quote)})`).join(""));

  const dir = join(process.env.KAP_WIKI || join(import.meta.dir, "../wiki"), ...(run.project ? [slug(run.project)] : []), `${run.id}-${slug(run.title || run.seed)}`);
  mkdirSync(dir, { recursive: true });
  const n = db.query<{ v: number; ch: number }, [number]>("SELECT COUNT(*) v, COUNT(DISTINCT channel) ch FROM video WHERE run_id = ? AND status = 'read'").get(run.id)!;
  const files = new Map([["index.md", `# ${run.title || run.seed}

${run.brief}

${overview ? `## Findings\n\n${cite(overview)}\n\n` : ""}## Questions

${qs.map((q) => { const p = pages.find((x) => x.q.id === q.id); return `- **${q.status}** ${p ? `[${q.text}](${p.file})` : q.text}${q.status !== "answered" && q.note ? `\n  - ${q.note}` : ""}`; }).join("\n")}

_${claims.length} claims from ${n.v} sources by ${n.ch} channels or authors, ${run.round} rounds, $${run.cost.toFixed(2)}._
`], ...pages.map((p) => [p.file, `# ${p.q.text}\n\n${cite(p.body)}\n\n[Back](index.md)\n`] as const)]);
  for (const f of readdirSync(dir)) if (/-q\d+\.md$/.test(f) && !files.has(f)) rmSync(join(dir, f));
  for (const [f, body] of files) writeFileSync(join(dir, f), body);
  if (run.project) writeProject(db, run.project, join(dir, ".."));
  return dir;
}

/** At most 4 links per statement: every cited claim's own source first, then other channels that back it. */
export function citations<T extends { video_id: string; t: number; channel: string }>(claims: T[][], max = 4): T[] {
  const out: T[] = [];
  const add = (e: T | undefined, newChannel: boolean) => {
    if (e && out.length < max && !out.some((o) => (o.video_id === e.video_id && Math.abs(o.t - e.t) < 30) || (newChannel && o.channel === e.channel))) out.push(e);
  };
  for (const c of claims) add(c[0], false);
  for (const c of claims) for (const e of c.slice(1)) add(e, true);
  return out;
}

function writeProject(db: Database, project: string, dir: string) {
  const tasks = db.query<Run & { claims: number }, [string]>("SELECT r.*, (SELECT COUNT(*) FROM claim WHERE run_id = r.id) claims FROM run r WHERE project = ? AND brief != '' ORDER BY id").all(project);
  writeFileSync(join(dir, "index.md"), `# ${project}\n\n${tasks.filter((t) => t.claims).map((t) => `- [${t.title}](${t.id}-${slug(t.title)}/index.md): ${t.claims} claims\n  - ${t.brief}`).join("\n")}\n`);
}
