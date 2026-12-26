import { pictures } from "./pictures.ts";
import type { Database } from "bun:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { claimsOf, conflicts, questions, type Run } from "./db.ts";
import { ask } from "./ask.ts";
import { LLM } from "./llm.ts";
import { createNote, deleteNote, note, notes, saveImage, saveNote } from "./notes.ts";
import { Clips } from "./clips.ts";
import { shot } from "./look.ts";
import { isVideo, isYouTube, link, sourceName, unit } from "./sources/index.ts";
// @ts-ignore plain browser module
import { assign } from "./ui/colors.js";
import { clock, short } from "./text.ts";
import { citations } from "./wiki.ts";

type Ev = { claim_id: number; video_id: string; t: number; channel: string; quote: string; title: string; views: number };

/** The first sentence or two of a page, without its marks. */
const opening = (body: string) => {
  const p = body.split(/\n\s*\n/).find((x) => x.trim() && !/^(#|!|_|-)/.test(x.trim())) ?? "", text = p.replace(/\s*\[(?:c\d+(?:,\s*)?)+\]/g, "").replace(/\*\*?/g, "").replace(/\s+/g, " ").trim();
  let out = "";
  for (const s of text.match(/[^.!?]+[.!?]+(?=\s|$)/g) ?? [text]) { if (out && out.length + s.length > 170) break; out += s; }
  return out.trim();
};

type Cover = { run_id: number; url: string; small: string; credit: string; page: string; hue: number; x: number; y: number };
/** Where a quote can be played. */
const playable = (id: string, t: number) => (isVideo(id) ? { id, t, at: isYouTube(id) ? "youtube" : "tiktok" } : null);

export function tasks(db: Database) {
  const covers = new Map(db.query<Cover, []>("SELECT * FROM cover").all().map((c) => [c.run_id, c]));
  const colors: Map<number, number> = assign(db.query<{ id: number }, []>("SELECT id FROM run ORDER BY id").all().map(({ id }) => ({ id, hue: covers.get(id)?.hue ?? null })));
  return db.query<Pick<Run, "id" | "project" | "title" | "seed" | "brief" | "round" | "cost" | "stop_reason"> & { claims: number; sources: number; seconds: number; answer: string }, []>(
    `SELECT id, project, title, seed, brief, round, cost, stop_reason, (SELECT COUNT(*) FROM claim WHERE run_id = r.id) claims,
     (SELECT COUNT(*) FROM video WHERE run_id = r.id AND status = 'read') sources,
     (SELECT IFNULL(SUM(duration), 0) FROM video WHERE run_id = r.id AND status = 'read' AND id NOT LIKE '%:%') seconds, IFNULL((SELECT body FROM page WHERE run_id = r.id AND key = 'index'), '') answer FROM run r ORDER BY project = '', project, id`).all()
    .map((r) => {
      const cs = claimsOf(db, r.id);
      const c = covers.get(r.id);
      return { ...r, color: colors.get(r.id) ?? 0, cover: c ? { url: c.url, small: c.small, credit: c.credit, page: c.page, x: c.x, y: c.y } : null, answer: opening(r.answer), strong: cs.filter((c) => c.level === "strong").length, top: cs.slice(0, 90).map((c) => ({ id: c.id, text: c.text, weight: c.weight })) };
    });
}

export function task(db: Database, id: number) {
  const run = tasks(db).find((r) => r.id === id);
  if (!run) return null;
  const pages = new Map(db.query<{ key: string; body: string }, [number]>("SELECT key, body FROM page WHERE run_id = ?").all(id).map((p) => [p.key, p.body]));
  const proof = Map.groupBy(db.query<Ev, [number]>(`SELECT e.claim_id, e.video_id, e.t, e.channel, e.quote, COALESCE(v.title, '') title, COALESCE(v.views, 0) views FROM evidence e JOIN claim c ON c.id = e.claim_id
    LEFT JOIN video v ON v.id = e.video_id AND v.run_id = c.run_id WHERE c.run_id = ? ORDER BY e.rowid`).all(id), (e) => e.claim_id);
  const pics = new Map<string, string[]>();
  for (const p of db.query<{ source: string; n: number }, [number]>("SELECT source, n FROM picture WHERE source IN (SELECT id FROM video WHERE run_id = ? AND status = 'read') ORDER BY source, n").all(id)) pics.set(p.source, [...(pics.get(p.source) ?? []), shot(db, p.source, p.n)]);
  return {
    run, index: pages.get("index") ?? "", conflicts: conflicts(db, id),
    questions: questions(db, id).map((q) => ({ id: q.id, text: q.text, status: q.status, note: q.note, body: pages.get(`q${q.id}`) ?? "" })),
    claims: claimsOf(db, id).map((c) => ({ id: c.id, q: c.question_id, text: c.text, support: c.support, weight: c.weight, level: c.level, why: c.why, proof: citations([proof.get(c.id) ?? []]).map((e) => ({
      by: e.channel, title: e.title, quote: e.quote, url: link(e.video_id, e.t, e.quote), at: isVideo(e.video_id) ? clock(e.t) : "", from: sourceName(e.video_id), pics: isYouTube(e.video_id) ? [] : pics.get(e.video_id) ?? [],
      reach: unit(e.video_id) && e.views ? `${short(e.views)} ${unit(e.video_id)}` : "", play: playable(e.video_id, e.t) })) })),
  };
}

const claimsIn = (db: Database, run: number, id: number) => task(db, run)?.claims.filter((c) => c.id === id).map((c) => ({ ...c, task: run })) ?? [];

/** Plain word search, so looking something up costs nothing. `kap find` searches by meaning. */
/** Words of a question that say nothing about what is looked for. */
const SMALL = new Set("a an the is are was were be do does did can could should would will i my me you your we our it its of to in on at for from with and or but if so how why what when where which who whose there this that these those have has had not".split(" "));

export function search(db: Database, query: string) {
  const all = query.toLowerCase().split(/[\s?!,;:"()]+/).filter(Boolean), main = all.filter((w) => !SMALL.has(w)), ws = (main.length ? main : all).slice(0, 8);
  if (!ws.length) return [];
  const like = ws.map((w) => `%${w.replace(/[\\%_]/g, "\\$&")}%`), where = (col: string) => like.map(() => `${col} LIKE ? ESCAPE '\\'`).join(" AND ");
  const qs = db.query<{ task: number; q: number; text: string }, string[]>(`SELECT run_id task, id q, text FROM question WHERE ${where("text")} LIMIT 5`).all(...like).map((r) => ({ kind: "question", ...r }));
  const cs = db.query<{ id: number; task: number; q: number | null; text: string }, string[]>(`SELECT id, run_id task, question_id q, text FROM claim WHERE ${where("text")} LIMIT 12`).all(...like).map((r) => ({ kind: "claim", ...r })).map((c) => {
    const e = db.query<Ev, [number]>("SELECT e.*, COALESCE((SELECT title FROM video WHERE id = e.video_id LIMIT 1), '') title, 0 views FROM evidence e WHERE claim_id = ? ORDER BY rowid LIMIT 1").get(c.id);
    return { ...c, by: e?.channel ?? "", title: e?.title ?? "", at: e && isVideo(e.video_id) ? clock(e.t) : "", url: e ? link(e.video_id, e.t, e.quote) : "", quote: e?.quote ?? "", play: e ? playable(e.video_id, e.t) : null };
  });
  const ps = db.query<{ id: string; t: number; text: string; channel: string }, string[]>(`SELECT p.video_id id, p.t, p.text, MAX(v.channel) channel FROM passage p JOIN video v ON v.id = p.video_id WHERE ${where("p.text")} GROUP BY p.video_id, p.t LIMIT 8`).all(...like)
    .map((p) => { const at = Math.max(0, p.text.toLowerCase().indexOf(ws[0]!) - 60); return { kind: "said", text: p.text.slice(at, at + 190), by: p.channel, at: isVideo(p.id) ? clock(p.t) : "", url: link(p.id, p.t), quote: p.text.slice(at, at + 190), play: playable(p.id, p.t) }; });
  return [...qs, ...cs, ...ps];
}

const dir = join(import.meta.dir, "ui");
/** Changes with the reader's code, so that an open page knows when its own is out of date. */
const BUILD = Bun.hash(["../ui.ts", ...readdirSync(dir).filter((f) => /\.(js|css|html)$/.test(f)).sort()].map((f) => readFileSync(join(dir, f), "utf8")).join("")).toString(36);
const HEADERS = { "x-kap-build": BUILD, "referrer-policy": "strict-origin-when-cross-origin", "x-content-type-options": "nosniff", "cache-control": "no-cache" };

/** The whole reader as one page: it then works behind any proxy that wants a token on each request. */
async function page(): Promise<Response> {
  const built = await Bun.build({ entrypoints: [join(dir, "app.js")], target: "browser", minify: true });
  let css = await Bun.file(join(dir, "style.css")).text();
  for (const [ref, name] of css.matchAll(/url\(\/fonts\/([\w-]+\.woff2)\)/g)) css = css.replace(ref, `url(data:font/woff2;base64,${Buffer.from(await Bun.file(join(dir, "fonts", name!)).arrayBuffer()).toString("base64")})`);
  const js = (await built.outputs[0]!.text()).replace(/<\/script/gi, "<\\/script"), nonce = crypto.randomUUID();
  const html = (await Bun.file(join(dir, "index.html")).text()).replace("<style>", () => `<style nonce="${nonce}">${css}`).replace('<script type="module">', () => `<script type="module" nonce="${nonce}">${js}`);
  return new Response(html, { headers: { ...HEADERS, "content-type": "text/html; charset=utf-8",
    "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; font-src data:; img-src 'self' data: https:; connect-src 'self'; media-src 'self'; frame-src https://www.youtube-nocookie.com https://www.tiktok.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` } });
}

/** A file, or the part of it that a player asks for. */
async function piece(path: string, range: string | null): Promise<Response> {
  const f = Bun.file(path); if (!(await f.exists())) return new Response("not found", { status: 404 });
  const head = { ...HEADERS, "content-type": "video/mp4", "accept-ranges": "bytes", "cache-control": "max-age=31536000, immutable" }, m = range?.match(/^bytes=(\d+)-(\d*)$/);
  if (!m) return new Response(f, { headers: head });
  const from = Number(m[1]), to = Math.min(f.size - 1, m[2] ? Number(m[2]) : f.size - 1);
  return from > to ? new Response(null, { status: 416, headers: { "content-range": `bytes */${f.size}` } }) : new Response(f.slice(from, to + 1), { status: 206, headers: { ...head, "content-range": `bytes ${from}-${to}/${f.size}` } });
}
const MAX_IMAGE = 15e6;
/** Only reachable from this machine unless `hostname` says otherwise. `store` is where pages and pictures are kept. */
export function serve(db: Database, store: { notes: string; files: string }, port = 5277, hostname = "127.0.0.1") {
  const json = (v: unknown, status = 200) => Response.json(v, { status, headers: HEADERS });
  let asking = false;
  const clips = new Clips(join(store.files, "clips"), hostname === "127.0.0.1");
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
    if (req.method === "POST" && path === "/api/clip") {
      const b = (await req.json().catch(() => null)) as { id?: unknown; from?: unknown; to?: unknown } | null;
      if (typeof b?.id !== "string" || !Number.isInteger(b.from) || !Number.isInteger(b.to) || !isVideo(b.id) || !db.query("SELECT 1 FROM video WHERE id = ? AND status = 'read'").get(b.id)) return json({ error: "no such moment" }, 400);
      const name = clips.get(b.id, Math.max(0, b.from as number), b.to as number);
      return json({ url: name ? `/clips/${name}` : "" });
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
      const own = url.pathname.match(/^\/api\/note\/(\d+)$/)?.[1];
      if (own) { const n = note(db, Number(own)); return n ? json(n) : json({ error: "no such page" }, 404); }
      const pic = url.pathname.match(/^\/files\/([a-z0-9]+\.(?:png|jpg|gif|webp))$/)?.[1];
      if (pic) { const f = Bun.file(join(store.files, pic)); return (await f.exists()) ? new Response(f, { headers: { ...HEADERS, "cache-control": "max-age=31536000, immutable" } }) : new Response("not found", { status: 404 }); }
      const clip = url.pathname.match(/^\/clips\/([\w-]+\.mp4)$/)?.[1];
      if (clip) return piece(join(clips.dir, clip), req.headers.get("range"));
      if (url.pathname === "/api/tasks") return json(tasks(db));
      if (url.pathname === "/api/pictures") return pictures(url.searchParams.get("q") ?? "").then(json, () => json({ error: "the picture service is not answering" }, 502));
      if (url.pathname === "/api/search") return json(search(db, url.searchParams.get("q") ?? ""));
      const id = url.pathname.match(/^\/api\/task\/(\d+)$/)?.[1];
      if (id) { const t = task(db, Number(id)); return t ? json(t) : json({ error: "no such task" }, 404); }
      return url.pathname === "/" ? page() : new Response("not found", { status: 404 });
    },
  });
}
