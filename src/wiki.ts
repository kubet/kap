import type { Database } from "bun:sqlite";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimsOf, conflicts, questions, type Claim, type Run } from "./db.ts";
import { arr, nullable, obj, str, type LLM } from "./llm.ts";
import { candidates, illustrate, shot } from "./look.ts";
import { isVideo, isYouTube, link, sourceName } from "./sources/index.ts";
import { clock, enforceCitations, reach, slug } from "./text.ts";
import { appraise, month } from "./weight.ts";

export const WIKI = process.env.KAP_WIKI || join(import.meta.dir, "../wiki");
const STYLE = `You write for a curious, busy reader who will act on this. Fill these fields:
answer: the direct answer in 1-2 plain sentences, at most 35 words, specific enough to be useful if nothing else is read. Say something a reader could disagree with; never describe the topic or announce what follows.
points: 3-6 things worth knowing, most useful first. Each is shown alone on a card, so it must make sense without the others. title: the takeaway itself as a short sentence of at most 9 words ("Let hope win small, local victories"), never a label ("Themes"); it must follow from its text. text: 1-3 short sentences, at most 50 words, that explain why or how and give the most concrete example, number or name the claims contain. If sources conflict, make the conflict a point and say who holds which view. show: the id of one claim whose original moment is worth seeing or hearing, or null; at most 2 per page.
missing: one short sentence naming what the claims leave unanswered for this reader, or an empty string.
Every sentence in answer and text must end with the ids of the claims that prove it, like [c12] or [c12][c40]; uncited sentences are deleted automatically. State only what the claims say; never add causes, certainty or advice they do not contain. Merge overlapping claims. Each claim shows its weight, strong, fair or thin, from who says it, whether they sell it, its date and independent backing. Build the answer and the first points on strong claims. Use a thin claim only if it matters, and then say whose word it is. When claims disagree about something that changes, the newer one is the current state: say what changed and since when. Give the month and year for prices, versions, sizes and anything else that changes. What a maker says about its own product is a promise; what someone found when trying it is a result: give results first. Never write the words strong, fair, thin or weight, and never mention claims, evidence supplied or this research: say what is known, then in "missing" what is not. The page shows the source beside each sentence, so do not write "one source says"; when something is an opinion, a personal test or disputed, name who says it. Use everyday words and short sentences. No filler, no hedging phrases. In each answer and text put **double stars** around the one phrase of 2-6 words that matters most; no other Markdown.`;

/** With this line the small model writes pages that a blind judge prefers to those of the bigger one, and overstates less. */
const CHECK = `Before you finish, compare every sentence with the claims it cites and cut whatever they do not say: a cause, a comparison, a "best", a wider scope, a firmer tone.`;

/** Rewrites only pages whose claims changed. Pages are rewritten, never appended to, so they stay short. */
export async function updateWiki(db: Database, llm: LLM, run: Run, final: boolean): Promise<string> {
  await appraise(db, llm, run.id).catch((e: Error) => console.error(`  sources not weighed: ${e.message}`));
  const claims = claimsOf(db, run.id), qs = questions(db, run.id), ks = conflicts(db, run.id);
  const who = new Map(db.query<{ id: number; by: string }, [number]>("SELECT c.id, (SELECT channel FROM evidence WHERE claim_id = c.id ORDER BY rowid LIMIT 1) by FROM claim c WHERE c.run_id = ?").all(run.id).map((r) => [r.id, r.by]));
  const list = (cs: Claim[]) => cs.map((c) => `[c${c.id}] (${who.get(c.id)}${c.support > 1 ? ` and ${c.support - 1} independent` : ""}, ${c.level}${c.newest ? `, ${month(c.newest)}` : ""}, ${c.kind}) ${c.text}`).join("\n");
  const write = async (key: string, facts: string, prompt: string, allowed: Claim[], main = false) => {
    const hash = Bun.hash(prompt + STYLE + facts).toString(36);
    const old = db.query<{ hash: string; body: string }, [number, string]>("SELECT hash, body FROM page WHERE run_id = ? AND key = ?").get(run.id, key);
    if (old?.hash === hash) return old.body;
    const r = await llm.json<Draft>(main ? "write:write the opening page" : "fast:write pages", `${prompt}\n${STYLE}\n${CHECK}`, facts, obj({ answer: str, points: arr(obj({ title: str, text: str, show: nullable("integer") })), missing: str }), main ? "low" : "medium");
    const body = compose(r, new Set(allowed.map((c) => c.id)));
    db.query("INSERT OR REPLACE INTO page VALUES (?, ?, ?, ?)").run(run.id, key, hash, body);
    return body;
  };

  // The opening page needs every side, not only the heaviest voice: the best claims of each question in turn, disputes included.
  const torn = new Set(ks.flatMap((k) => [k.a, k.b])), rank = new Map<number, number>(), seen = new Map<number | null, number>();
  for (const c of claims) { const n = seen.get(c.question_id) ?? 0; seen.set(c.question_id, n + 1); rank.set(c.id, n - (torn.has(c.id) ? 3 : 0)); }
  const top = [...claims].sort((a, b) => rank.get(a.id)! - rank.get(b.id)! || b.weight - a.weight).slice(0, 80);
  const opening = final && claims.length
    ? write("index", `Seed: ${run.seed}\nBrief: ${run.brief}\n\nClaims:\n${list(top)}\n\nConflicts: ${ks.map((k) => `c${k.a} vs c${k.b}`).join(", ") || "none"}`,
      "Write the opening page of this research, in at most 300 words. The answer is what the brief most wants to know. The points are what matters most across all questions, including the most surprising and the most disputed.", top, true)
    : Promise.resolve(db.query<{ body: string }, [number]>("SELECT body FROM page WHERE run_id = ? AND key = 'index'").get(run.id)?.body ?? "");

  const hunt = final && claims.length ? candidates(db, llm, run) : undefined; hunt?.catch(() => {}); // the slowest part of the cover, so it starts first
  const [first, written] = await Promise.all([opening, Promise.all(qs.map(async (q) => {
    const mine = claims.filter((c) => c.question_id === q.id).slice(0, 60);
    if (mine.length < 2) return null;
    const ids = new Set(mine.map((c) => c.id)), clash = ks.filter((k) => ids.has(k.a) && ids.has(k.b));
    const facts = `Question: ${q.text}\n\nClaims:\n${list(mine)}\n\nConflicts: ${clash.map((k) => `c${k.a} vs c${k.b}`).join(", ") || "none"}`;
    const body = await write(`q${q.id}`, facts, "Write the page that answers this question, in at most 330 words.", mine);
    return { q, body, file: `${slug(q.text)}-q${q.id}.md` };
  }))]);
  const pages = written.filter((p) => p !== null); let overview = first;

  if (final) {
    await illustrate(db, llm, run, undefined, hunt).catch((e: Error) => console.error(`  no pictures: ${e.message}`)); // a page without pictures is still a page
    const body = new Map(db.query<{ key: string; body: string }, [number]>("SELECT key, body FROM page WHERE run_id = ?").all(run.id).map((p) => [p.key, p.body]));
    overview = body.get("index") ?? overview;
    for (const p of pages) p.body = body.get(`q${p.q.id}`) ?? p.body;
  }

  const proof = new Map<number, { video_id: string; t: number; channel: string; quote: string }[]>();
  for (const e of db.query<{ claim_id: number; video_id: string; t: number; channel: string; quote: string }, [number]>("SELECT e.* FROM evidence e JOIN claim c ON c.id = e.claim_id WHERE c.run_id = ? ORDER BY e.rowid").all(run.id)) proof.set(e.claim_id, [...(proof.get(e.claim_id) ?? []), e]);
  const cite = (md: string) => md.replace(/(?:\s*\[c\d+\])+/g, (group) => citations([...group.matchAll(/\d+/g)].map((m) => proof.get(Number(m[0])) ?? []))
    .map((e) => ` [${e.channel.replace(/[[\]]/g, "") || "video"}${isVideo(e.video_id) ? ` ${clock(e.t)}` : ""}](${link(e.video_id, e.t, e.quote)})`).join(""));

  const page = (md: string) => cite(md.replace(/^!c(\d+)(?:@(\d+))?$/gm, (_, id, n) => { const e = proof.get(Number(id))?.[0]; const pic = e && n ? shot(db, e.video_id, Number(n)) : ""; return e ? `${pic ? `![](${pic})\n\n` : ""}> "${e.quote}"[c${id}]` : ""; }));

  const dir = join(WIKI, ...(run.project ? [slug(run.project)] : []), `${run.id}-${slug(run.title || run.seed)}`);
  mkdirSync(dir, { recursive: true });
  const n = db.query<{ v: number; ch: number }, [number]>("SELECT COUNT(*) v, COUNT(DISTINCT channel) ch FROM video WHERE run_id = ? AND status = 'read'").get(run.id)!;
  const spent = db.query<{ cost: number }, [number]>("SELECT cost FROM run WHERE id = ?").get(run.id)?.cost ?? run.cost; // writing these pages cost something too
  const files = new Map([["index.md", `# ${run.title || run.seed}

${overview ? page(overview) : run.brief}

## Questions

${qs.map((q) => { const p = pages.find((x) => x.q.id === q.id); return `- ${p ? `[${q.text}](${p.file})` : `${q.text} _(not answered yet)_`}`; }).join("\n")}

_${claims.length} claims from ${n.v} sources by ${n.ch} channels or authors, ${run.round} round${run.round === 1 ? "" : "s"}, $${spent.toFixed(2)}._
`], ...pages.map((p) => [p.file, `# ${p.q.text}\n\n${page(p.body)}\n\n[Back](index.md)\n`] as const)]);
  for (const f of readdirSync(dir)) if (/-q\d+\.md$/.test(f) && !files.has(f)) rmSync(join(dir, f));
  for (const [f, body] of files) writeFileSync(join(dir, f), body);
  if (run.project) writeProject(db, run.project, join(dir, ".."));
  return dir;
}

type Draft = { answer: string; points: { title: string; text: string; show: number | null }[]; missing: string };
const flat = (s: string) => s.replace(/\s+/g, " ").trim();
/** The stored page: the answer, then "## takeaway" with its text, "!c12" for a moment worth showing, and a last line for what is not covered. */
export function compose(d: Draft, valid: Set<number>): string {
  const parts = [enforceCitations(flat(d.answer), valid)];
  let shown = 0;
  for (const p of d.points) {
    const text = enforceCitations(flat(p.text), valid);
    if (!text) continue; // a takeaway with nothing behind it goes too
    parts.push(`## ${flat(p.title).replace(/\s*\[c\d+\]/g, "").replace(/\.$/, "")}`, text);
    if (p.show !== null && valid.has(p.show) && shown++ < 2) parts.push(`!c${p.show}`);
  }
  if (flat(d.missing)) parts.push(`_Not covered: ${flat(d.missing).replace(/_/g, " ")}_`);
  return parts.filter(Boolean).join("\n\n");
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
