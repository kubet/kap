import type { Database } from "bun:sqlite";
import { join } from "node:path";
import { claimsOf, conflicts, questions, type Run } from "./db.ts";
import { ask } from "./ask.ts";
import { LLM } from "./llm.ts";
import { createNote, deleteNote, note, notes, saveImage, saveNote } from "./notes.ts";
import { isYouTube, link, sourceName, unit } from "./sources/index.ts";
import { clock, short } from "./text.ts";
import { citations } from "./wiki.ts";

type Ev = { claim_id: number; video_id: string; t: number; channel: string; quote: string; title: string; views: number };

export function tasks(db: Database) {
  return db.query<Pick<Run, "id" | "project" | "title" | "seed" | "brief" | "round" | "cost" | "stop_reason"> & { claims: number; sources: number }, []>(
    `SELECT id, project, title, seed, brief, round, cost, stop_reason, (SELECT COUNT(*) FROM claim WHERE run_id = r.id) claims,
     (SELECT COUNT(*) FROM video WHERE run_id = r.id AND status = 'read') sources FROM run r ORDER BY project = '', project, id`).all()
    .map((r) => ({ ...r, top: claimsOf(db, r.id).slice(0, 20).map((c) => c.text) }));
}

export function task(db: Database, id: number) {
  const run = tasks(db).find((r) => r.id === id);
  if (!run) return null;
  const pages = new Map(db.query<{ key: string; body: string }, [number]>("SELECT key, body FROM page WHERE run_id = ?").all(id).map((p) => [p.key, p.body]));
  const proof = Map.groupBy(db.query<Ev, [number]>(`SELECT e.claim_id, e.video_id, e.t, e.channel, e.quote, COALESCE(v.title, '') title, COALESCE(v.views, 0) views FROM evidence e JOIN claim c ON c.id = e.claim_id
    LEFT JOIN video v ON v.id = e.video_id AND v.run_id = c.run_id WHERE c.run_id = ? ORDER BY e.rowid`).all(id), (e) => e.claim_id);
  return {
    run, index: pages.get("index") ?? "", conflicts: conflicts(db, id),
    questions: questions(db, id).map((q) => ({ id: q.id, text: q.text, status: q.status, note: q.note, body: pages.get(`q${q.id}`) ?? "" })),
    claims: claimsOf(db, id).map((c) => ({ id: c.id, q: c.question_id, text: c.text, support: c.support, proof: citations([proof.get(c.id) ?? []]).map((e) => ({
      by: e.channel, title: e.title, quote: e.quote, url: link(e.video_id, e.t, e.quote), at: isYouTube(e.video_id) ? clock(e.t) : "", from: sourceName(e.video_id),
      reach: unit(e.video_id) && e.views ? `${short(e.views)} ${unit(e.video_id)}` : "", play: isYouTube(e.video_id) ? { id: e.video_id, t: e.t } : null })) })),
  };
}

const claimsIn = (db: Database, run: number, id: number) => task(db, run)?.claims.filter((c) => c.id === id).map((c) => ({ ...c, task: run })) ?? [];

/** Plain word search, so looking something up costs nothing. `kap find` searches by meaning. */
export function search(db: Database, query: string) {
  const ws = query.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  if (!ws.length) return [];
  const like = ws.map((w) => `%${w.replace(/[\\%_]/g, "\\$&")}%`), where = (col: string) => like.map(() => `${col} LIKE ? ESCAPE '\\'`).join(" AND ");
  const qs = db.query<{ task: number; q: number; text: string }, string[]>(`SELECT run_id task, id q, text FROM question WHERE ${where("text")} LIMIT 5`).all(...like).map((r) => ({ kind: "question", ...r }));
  const cs = db.query<{ id: number; task: number; q: number | null; text: string }, string[]>(`SELECT id, run_id task, question_id q, text FROM claim WHERE ${where("text")} LIMIT 12`).all(...like).map((r) => ({ kind: "claim", ...r })).map((c) => {
    const e = db.query<Ev, [number]>("SELECT e.*, COALESCE((SELECT title FROM video WHERE id = e.video_id LIMIT 1), '') title, 0 views FROM evidence e WHERE claim_id = ? ORDER BY rowid LIMIT 1").get(c.id);
    return { ...c, by: e?.channel ?? "", title: e?.title ?? "", at: e && isYouTube(e.video_id) ? clock(e.t) : "", url: e ? link(e.video_id, e.t, e.quote) : "" };
  });
  const ps = db.query<{ id: string; t: number; text: string; channel: string }, string[]>(`SELECT p.video_id id, p.t, p.text, MAX(v.channel) channel FROM passage p JOIN video v ON v.id = p.video_id WHERE ${where("p.text")} GROUP BY p.video_id, p.t LIMIT 8`).all(...like)
    .map((p) => { const at = Math.max(0, p.text.toLowerCase().indexOf(ws[0]!) - 60); return { kind: "said", text: p.text.slice(at, at + 190), by: p.channel, at: isYouTube(p.id) ? clock(p.t) : "", url: link(p.id, p.t) }; });
  return [...qs, ...cs, ...ps];
}

const dir = join(import.meta.dir, "ui");
const HEADERS = {
  "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data: https:; connect-src 'self'; frame-src https://www.youtube-nocookie.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "referrer-policy": "strict-origin-when-cross-origin", "x-content-type-options": "nosniff", "cache-control": "no-cache",
};
const FILES = new Set(["index.html", "app.js", "drop.js", "editor.js", "md.js", "style.css", ...["barlow", "barlow-600", "condensed", "serif"].map((f) => `fonts/${f}.woff2`)]);

const MAX_IMAGE = 15e6;
/** Only reachable from this machine unless `hostname` says otherwise. `store` is where pages and pictures are kept. */
export function serve(db: Database, store: { notes: string; files: string }, port = 5277, hostname = "127.0.0.1") {
  const json = (v: unknown, status = 200) => Response.json(v, { status, headers: HEADERS });
  let asking = false;
  async function change(req: Request, path: string): Promise<Response> {
    // Another website can make a browser send a request here, but not with this header.
    if (req.headers.get("x-kap") !== "1") return json({ error: "forbidden" }, 403);
    if (req.method === "POST" && path === "/api/ask") {
      if (!process.env.OPENAI_API_KEY) return json({ error: "Set OPENAI_API_KEY to get answers" }, 501);
      if (asking) return json({ error: "Still working on the last question" }, 429);
      const q = ((await req.json().catch(() => null)) as { q?: unknown } | null)?.q;
      if (typeof q !== "string" || !q.trim()) return json({ error: "no question" }, 400);
      asking = true;
      try {
        const a = await ask(db, new LLM(() => {}), q.trim().slice(0, 500));
        return json({ answer: a.answer, claims: a.ids.flatMap(({ id, task: t }) => claimsIn(db, t, id)) });
      } catch (e) { return json({ error: (e as Error).message }, 502); } finally { asking = false; }
    }
    if (req.method === "POST" && path === "/api/notes") return json(createNote(db));
    if (req.method === "POST" && path === "/api/files") { const name = saveImage(new Uint8Array(await req.arrayBuffer()), store.files); return name ? json({ url: `/files/${name}` }) : json({ error: "only PNG, JPEG, GIF and WebP pictures" }, 415); }
    const id = Number(path.match(/^\/api\/note\/(\d+)$/)?.[1]);
    if (id && req.method === "DELETE") { deleteNote(db, id, store.notes); return json({}); }
    if (id && req.method === "PUT") {
      const b = (await req.json().catch(() => null)) as { title?: unknown; body?: unknown; rev?: unknown } | null;
      if (typeof b?.title !== "string" || typeof b.body !== "string" || typeof b.rev !== "number") return json({ error: "bad page" }, 400);
      const saved = saveNote(db, id, { title: b.title.slice(0, 300), body: b.body, rev: b.rev }, store.notes);
      return saved ? json(saved) : json({ error: "changed somewhere else" }, 409);
    }
    return json({ error: "not found" }, 404);
  }
  return Bun.serve({
    port, hostname, maxRequestBodySize: MAX_IMAGE,
    async fetch(req) {
      const url = new URL(req.url);
      // Another website can point its own domain at 127.0.0.1; its requests carry that domain here.
      if (hostname === "127.0.0.1" && !["127.0.0.1", "localhost"].includes(url.hostname)) return new Response("forbidden", { status: 403 });
      if (req.method !== "GET") return change(req, url.pathname);
      if (url.pathname === "/api/notes") return json(notes(db));
      const page = url.pathname.match(/^\/api\/note\/(\d+)$/)?.[1];
      if (page) { const n = note(db, Number(page)); return n ? json(n) : json({ error: "no such page" }, 404); }
      const pic = url.pathname.match(/^\/files\/([a-z0-9]+\.(?:png|jpg|gif|webp))$/)?.[1];
      if (pic) { const f = Bun.file(join(store.files, pic)); return (await f.exists()) ? new Response(f, { headers: { ...HEADERS, "cache-control": "max-age=31536000, immutable" } }) : new Response("not found", { status: 404 }); }
      if (url.pathname === "/api/tasks") return json(tasks(db));
      if (url.pathname === "/api/search") return json(search(db, url.searchParams.get("q") ?? ""));
      const id = url.pathname.match(/^\/api\/task\/(\d+)$/)?.[1];
      if (id) { const t = task(db, Number(id)); return t ? json(t) : json({ error: "no such task" }, 404); }
      const file = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      return FILES.has(file) ? new Response(Bun.file(join(dir, file)), { headers: HEADERS }) : new Response("not found", { status: 404 });
    },
  });
}
