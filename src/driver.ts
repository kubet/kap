import type { Database } from "bun:sqlite";
import { claimsOf, fromBlob, type Run } from "./db.ts";
import type { Decision, Plan } from "./engine.ts";
import { isVideo, isWeb, isYouTube, link, sourceName, WEB } from "./sources/index.ts";
import type { LLM } from "./llm.ts";
import { clock, dot, short } from "./text.ts";

type Obj = Record<string, unknown>;
const fail = (m: string): never => { throw new Error(m); };
const text = (v: unknown, name: string) => (typeof v === "string" && v.trim() ? v.trim() : fail(`${name} must be non-empty text`));
const list = (v: unknown, name: string): unknown[] => (v === undefined ? [] : Array.isArray(v) ? v : fail(`${name} must be a list`));
const parse = (raw: string): Obj => {
  let v: unknown;
  try { v = JSON.parse(raw); } catch (e) { fail(`stdin is not valid JSON: ${(e as Error).message}`); }
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : fail("stdin must be a JSON object");
};
const only = (o: Obj, keys: string[]) => { for (const k of Object.keys(o)) if (!keys.includes(k)) fail(`unknown field "${k}", expected: ${keys.join(", ")}`); };

export function parsePlan(raw: string): Plan {
  const o = parse(raw);
  only(o, ["title", "brief", "questions", "searches", "other"]);
  const p = { title: text(o.title, "title"), brief: text(o.brief, "brief"), questions: list(o.questions, "questions").map((q) => text(q, "question")), searches: list(o.searches, "searches").map((q) => text(q, "search")),
    other: list(o.other, "other").map((x) => { const s = x as Obj; return isWeb(s?.source as string) ? { source: s.source as string, query: text(s.query, "other[].query") } : fail(`other[].source must be one of: ${WEB.join(", ")}`); }) };
  if (!p.questions.length || p.questions.length > 8) fail("give 1-8 questions");
  if (!p.searches.length) fail("give at least one YouTube search");
  return p;
}

export function parseDecision(raw: string): Decision {
  const o = parse(raw);
  only(o, ["questions", "new_questions", "probes"]);
  return {
    questions: list(o.questions, "questions").map((x) => {
      const q = x as Obj;
      if (!Number.isInteger(q?.id)) fail("questions[].id must be a number, like 12 for Q12");
      if (!["open", "answered", "dead"].includes(q.status as string)) fail("questions[].status must be open, answered or dead");
      return { id: q.id as number, status: q.status as string, note: typeof q.note === "string" ? q.note : "" };
    }),
    new_questions: list(o.new_questions, "new_questions").map((q) => text(q, "new question")),
    probes: list(o.probes, "probes").map((x) => {
      const p = x as Obj;
      if (!["search", "channel", "related", ...WEB].includes(p?.kind as string)) fail(`probes[].kind must be one of: search, channel, related, ${WEB.join(", ")}`);
      return { kind: p.kind as string, value: text(p.value, "probe value"), why: typeof p.why === "string" ? p.why : "" };
    }),
  };
}

/** Semantic lookup over claims and raw transcripts, across every task of a project. */
export async function find(db: Database, llm: LLM, query: string, project?: string) {
  const [q] = await llm.embed([query]);
  const runs = db.query<Run, []>("SELECT * FROM run").all().filter((r) => project === undefined || r.project === project);
  const claims = runs.flatMap((r) => claimsOf(db, r.id).map((c) => ({ task: r.id, c, s: dot(q!, fromBlob(c.emb)) }))).filter((x) => x.s > 0.3).sort((a, b) => b.s - a.s).slice(0, 15).map(({ task, c }) => {
    const e = db.query<{ video_id: string; t: number; channel: string; quote: string }, [number]>("SELECT * FROM evidence WHERE claim_id = ? ORDER BY rowid LIMIT 1").get(c.id)!;
    return `task ${task} [c${c.id}, ${c.level}, ${c.why}] ${c.text}\n    ${e.channel}${isVideo(e.video_id) ? ` ${clock(e.t)}` : ""} ${link(e.video_id, e.t, e.quote)}  "${e.quote}"`;
  });
  const raw = db.query<{ id: string; title: string; channel: string; views: number; t: number; text: string; emb: Uint8Array }, [string]>(
    `SELECT v.id, v.title, v.channel, v.views, p.t, p.text, p.emb FROM passage p JOIN video v ON v.id = p.video_id AND v.status = 'read' WHERE v.run_id IN (SELECT value FROM json_each(?)) GROUP BY p.video_id, p.t`)
    .all(JSON.stringify(runs.map((r) => r.id))).map((p) => ({ p, s: dot(q!, fromBlob(p.emb)) })).filter((x) => x.s > 0.3).sort((a, b) => b.s - a.s).slice(0, 5)
    .map(({ p }) => `${p.channel}: ${p.title} (${isYouTube(p.id) ? `${short(p.views)} views` : sourceName(p.id)}) ${link(p.id, p.t)}\n    ${p.text}`);
  return [...claims, ...(raw.length ? ["", "Raw transcript passages:", ...raw] : [])];
}
