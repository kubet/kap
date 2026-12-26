import { importFrom } from "../src/import.ts";
import { illustrate } from "../src/look.ts";
import { beforeEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claimsOf, conflicts, openDb } from "../src/db.ts";
import { Engine, type Source } from "../src/engine.ts";
import { parseDecision, parsePlan } from "../src/driver.ts";
import { updateWiki } from "../src/wiki.ts";
import { Blocked, NoTranscript, type Video } from "../src/youtube.ts";

beforeEach(() => { process.env.KAP_WIKI = mkdtempSync(join(tmpdir(), "kap-")); });

const vid = (id: string): Video => ({ id, title: `video ${id}`, channel: `ch-${id}`, channelId: `UC${id}`, views: 10, ageDays: 9, duration: 600, snippet: "" });
const LINES: Record<string, string> = {
  a: "adding a verifier cut our error rate by 40 percent",
  b: "we also saw a verifier cut the error rate by 40 percent",
  c: "in our tests a verifier did not change the error rate at all",
};
type Fake = Pick<Source, "suggest" | "stats" | "transcript"> & Record<"search" | "related" | "channel", (v: string) => Promise<Video[]>>;
const source = (over: Partial<Fake> = {}): Source => { const f: Fake = {
  suggest: async () => [], search: async () => ["a", "b", "c"].map(vid), related: async () => [], channel: async () => [], stats: async () => ({ views: 10, likes: 1, subs: 10 }),
  transcript: async (id) => ({ lang: "en", auto: true, segments: [{ t: 7, text: LINES[id]! }] }), ...over,
}; return { ...f, find: (kind, value) => (f as any)[kind](value) }; };
/** Fake model: decides by which prompt it was given. */
function fakeLLM(relation: string, supports: boolean) {
  const llm: any = {
    embed: async (t: string[]) => t.map(() => Float32Array.from([1, 0])),
    json: async (_: string, system: string, input: string) => {
      if (system.startsWith("You plan")) return { title: "T", brief: "B", questions: ["Do verifiers help?"], searches: ["verifier"], other: [] };
      if (system.startsWith("You choose")) return { min_views: 0, expand: [], read: [0, 1, 2], why: "" };
      if (system.startsWith("Decide what")) return { items: [] };
      if (system.startsWith("Rate how")) return { videos: [0, 1, 2].map((n) => ({ n, score: 9 - n, reason: "" })) };
      if (system.startsWith("Extract")) {
        const id = input.match(/Video: video (\w)/)![1]!;
        return { claims: [{ text: `claim ${id}`, kind: "fact", question_id: 1, quote: LINES[id], specificity: 5 }, { text: "lie", kind: "fact", question_id: 1, quote: "this was never said in the video", specificity: 5 }] };
      }
      if (system.startsWith("Judge each pair")) return { pairs: [...input.matchAll(/A: claim (\w)\nB: claim (\w)/g)].map((m, n) => ({ n, relation: m[1] === "c" || m[2] === "c" ? "contradicts" : relation })) };
      if (system.startsWith("For each item")) return { items: [...input.matchAll(/CLAIM:/g)].map((_, n) => ({ n, supports })) };
      if (system.startsWith("You steer")) return { questions: [{ id: 1, status: "answered", note: "" }], new_questions: [], probes: [], stop: true, stop_reason: "enough" };
      return { answer: "Verifiers help [c1]. Invented sentence.", points: [], missing: "" };
    },
  };
  return llm;
}
const start = (yt: Source, relation = "same", supports = true) => {
  const db = openDb(":memory:");
  db.query("INSERT INTO run (seed) VALUES ('verifiers')").run();
  return { db, engine: new Engine(db, fakeLLM(relation, supports), yt, () => {}) };
};
const lim = { rounds: 1, budget: 1 };

test("repeats add evidence, contradictions are linked, unproven claims are dropped", async () => {
  const { db, engine } = start(source());
  const { dir } = await engine.dig(1, lim);
  const cs = claimsOf(db, 1);
  expect(cs.map((c) => c.support).sort()).toEqual([1, 2]);
  expect(cs.some((c) => c.text === "lie")).toBe(false);
  expect(conflicts(db, 1)).toHaveLength(1);
  const index = readFileSync(join(dir, "index.md"), "utf8");
  expect(index).toContain("https://youtu.be/");
  expect(index).not.toContain("Invented");
  expect(existsSync(join(dir, "do-verifiers-help-q1.md"))).toBe(true);
});

test("one failing video does not end the run", async () => {
  const { db, engine } = start(source({ transcript: async (id) => { if (id === "a") throw new Error("boom"); return { lang: "en", auto: true, segments: [{ t: 7, text: LINES[id]! }] }; } }));
  await engine.dig(1, lim);
  expect(db.query("SELECT status FROM video WHERE id = 'a'").get()).toEqual({ status: "failed" });
  expect(claimsOf(db, 1).length).toBeGreaterThan(0);
});

test("a block pauses the run, and resuming finishes the same work", async () => {
  let blocked = true;
  const { db, engine } = start(source({ transcript: async (id) => { if (blocked) throw new Blocked("bot check"); return { lang: "en", auto: true, segments: [{ t: 7, text: LINES[id]! }] }; } }));
  expect((await engine.dig(1, lim)).reason).toContain("blocked");
  expect(db.query("SELECT COUNT(*) n FROM video WHERE status = 'queued'").get()).toEqual({ n: 3 });
  blocked = false;
  await engine.dig(1, lim);
  expect(db.query("SELECT COUNT(*) n FROM video WHERE status = 'read'").get()).toEqual({ n: 3 });
});

test("when YouTube blocks, the other sources are still read", async () => {
  const { db, engine } = start(source({ search: async () => [vid("a"), { ...vid("b"), id: "wiki:b" }], transcript: async (id) => { if (id === "a") throw new Blocked("403"); return { lang: "en", auto: false, segments: [{ t: 0, text: LINES.b! }] }; }, stats: async () => { throw new Blocked("403"); } }));
  await engine.dig(1, lim);
  expect(db.query("SELECT id, status FROM video ORDER BY id").all()).toEqual([{ id: "a", status: "queued" }, { id: "wiki:b", status: "read" }]);
  expect(claimsOf(db, 1)).toHaveLength(1);
});

test("extra detail backs the known claim and is kept as its own claim", async () => {
  const { db, engine } = start(source({ search: async () => ["a", "b"].map(vid) }), "detail");
  await engine.dig(1, lim);
  expect(claimsOf(db, 1).map((c) => c.support)).toEqual([2, 1]);
});

test("a link the transcript does not support is not counted as backing", async () => {
  const { db, engine } = start(source({ search: async () => ["a", "b"].map(vid) }), "same", false);
  await engine.dig(1, lim);
  expect(claimsOf(db, 1).map((c) => c.support)).toEqual([1, 1]);
});

test("an outside driver can plan, step and steer; projects get an index", async () => {
  const db = openDb(":memory:");
  db.query("INSERT INTO run (seed, project) VALUES ('s', 'My Project')").run();
  const engine = new Engine(db, fakeLLM("same", true), source(), () => {});
  await engine.applyPlan(1, parsePlan(JSON.stringify({ title: "T", brief: "B", questions: ["Do verifiers help?"], searches: ["verifier"] })));
  await engine.step(1, 1);
  expect(engine.digest(1)).toMatch(/\[c\d, 2 voices, fair, \w{3} \d{4}, 10\]/);
  await engine.applyDecision(1, parseDecision('{"questions":[{"id":1,"status":"answered"}],"probes":[{"kind":"search","value":"More"}]}'));
  expect(db.query("SELECT status FROM question").get()).toEqual({ status: "answered" });
  expect(db.query("SELECT value FROM probe WHERE status = 'queued'").all()).toEqual([{ value: "more" }]);
  const dir = await updateWiki(db, fakeLLM("same", true), engine.run(1), true);
  expect(readFileSync(join(dir, "../index.md"), "utf8")).toContain("[T](1-t/index.md)");
});

test("bad driver input is refused with a clear message", () => {
  expect(() => parseDecision("{oops")).toThrow("not valid JSON");
  expect(() => parseDecision('{"probe":[]}')).toThrow('unknown field "probe"');
  expect(() => parseDecision('{"probes":[{"kind":"google","value":"x"}]}')).toThrow("kind must be");
  expect(() => parsePlan('{"title":"a","brief":"b","questions":[],"searches":["x"]}')).toThrow("1-8 questions");
});

/** Replaces the model that chooses, and records what it was shown. */
function chooser(choose: (list: string, call: number) => { min_views?: number; expand: number[]; read: number[] }, over: (s: string, i: string) => unknown = () => undefined) {
  const llm = fakeLLM("separate", true), json = llm.json, shown: string[] = [];
  llm.json = async (t: string, s: string, i: string) => over(s, i) ?? (s.startsWith("You choose") ? (shown.push(i), { why: "", min_views: 0, ...choose(i, shown.length) }) : json(t, s, i));
  return { llm, shown };
}
const at = (list: string, id: string) => Number(list.match(new RegExp(`(\\d+)\\. video ${id} `))![1]);
const task = async (llm: any, yt: Source) => {
  const db = openDb(":memory:"), engine = new Engine(db, llm, yt, () => {});
  db.query("INSERT INTO run (seed) VALUES ('s')").run();
  await engine.applyPlan(1, { title: "T", brief: "B", questions: ["Q"], searches: ["verifier"], other: [] });
  await engine.step(1, 1);
  return db;
};

test("the model sees views, likes and price, and alone decides what is read", async () => {
  const { llm, shown } = chooser((l) => ({ expand: [], read: [at(l, "c")] }));
  const db = await task(llm, source({ stats: async () => ({ views: 2_000_000, likes: 90_000, subs: 50_000 }) }));
  expect(shown[0]).toContain("2.0M views, 4.5% liked");
  expect(shown[0]).toMatch(/50K subs.*\$0\.\d+/);
  expect(db.query("SELECT id FROM video WHERE status = 'read'").all()).toEqual([{ id: "c" }]);
});

test("fan-out: recommendations are opened first, then the model chooses again from the bigger list", async () => {
  const lists: string[] = [];
  const { llm } = chooser((l) => ({ expand: [], read: [at(l, "b")] }), (sys, i) => (sys.startsWith("Pick the videos whose") ? (lists.push(i), { expand: lists.length === 1 ? [0] : [] }) : undefined));
  const db = await task(llm, source({ search: async () => [vid("a")], related: async (id) => (id === "a" ? [vid("b")] : []) }));
  expect(db.query("SELECT id FROM video WHERE status = 'read'").all()).toEqual([{ id: "b" }]);
  expect(lists).toHaveLength(2); // asked again after new finds, and the reading list was made once
});

test("a video without captions is replaced by the next candidate", async () => {
  const { llm } = chooser((l) => ({ expand: [], read: [at(l, "a")] }));
  const db = await task(llm, source({ transcript: async (id) => { if (id === "a") throw new NoTranscript("no captions"); return { lang: "en", auto: true, segments: [{ t: 7, text: LINES[id]! }] }; } }));
  expect(db.query("SELECT COUNT(*) n FROM video WHERE status = 'read'").get()).toEqual({ n: 1 });
});

test("cross-check finds second sources and disputes in raw transcripts, only with real quotes", async () => {
  const verdict = (i: string) => ({ items: [...i.matchAll(/(\d+)\. CLAIM: claim (\w)\n   PASSAGE: (.*)/g)].map(([, n, claim, text]) => {
    const kind = claim === "a" && text === LINES.b ? "supports" : claim === "a" && text === LINES.c ? "contradicts" : "supports";
    return { n: Number(n), verdict: kind, quote: claim === "a" ? text : "words nobody ever said in this video", counter: kind === "contradicts" ? "verifiers do nothing" : "" };
  }) });
  const { llm } = chooser(() => ({ expand: [], read: [0, 1, 2] }), (s, i) => (s.startsWith("Decide what") ? verdict(i) : s.startsWith("Judge each pair") ? { pairs: [] } : undefined));
  const db = await task(llm, source());
  const cs = claimsOf(db, 1);
  expect(cs.find((c) => c.text === "claim a")!.support).toBe(2);
  expect(cs.filter((c) => c.text === "claim b" || c.text === "claim c").map((c) => c.support)).toEqual([1, 1]);
  expect(cs.some((c) => c.text === "verifiers do nothing")).toBe(true);
  expect(conflicts(db, 1)).toHaveLength(1);
});

test("the view floor the model sets is enforced by code, but only on YouTube", async () => {
  const { llm } = chooser(() => ({ min_views: 1000, expand: [], read: [0, 1, 2] }));
  const views: Record<string, number> = { a: 38, b: 5000 };
  const db = await task(llm, source({
    search: async () => [vid("a"), vid("b"), { ...vid("c"), id: "wiki:c" }], stats: async (id) => ({ views: views[id]!, likes: 1, subs: 1 }),
    transcript: async (id) => ({ lang: "en", auto: true, segments: [{ t: 7, text: LINES[id.at(-1)!]! }] }),
  }));
  expect(db.query("SELECT id FROM video WHERE status = 'read' ORDER BY id").all()).toEqual([{ id: "b" }, { id: "wiki:c" }]);
});

test("a website that refuses kap does not end the run; a refused OpenAI key does", async () => {
  for (const [msg, ends] of [["www.example.org failed (403)", false], ["OpenAI responses failed (401): bad key", true]] as const) {
    const { engine } = start(source());
    const e = engine as any, orig = e.yt.transcript.bind(e.yt); let first = true;
    e.yt.transcript = async (id: string) => { if (first) { first = false; throw new Error(msg); } return orig(id); };
    const run = engine.dig(1, lim);
    if (ends) await expect(run).rejects.toThrow("401"); else expect((await run).reason).toBe("round limit reached");
  }
});

test("one paid search per round at most", async () => {
  const { db, engine } = start(source()), llm = (engine as any).llm, json = llm.json, probe = (kind: string, value: string) => ({ kind, value, why: "" });
  llm.json = async (t: string, s: string, i: string) => (s.startsWith("You steer") ? { questions: [], new_questions: [], stop: false, stop_reason: "", probes: [probe("search", "s1"), probe("web", "w1"), probe("web", "w3"), probe("web", "w2"), probe("wikipedia", "k1")] } : json(t, s, i));
  await engine.plan(1); await (engine as any).steer(1, 1, 1);
  expect(db.query<{ value: string }, []>("SELECT value FROM probe WHERE value IN ('s1','w1','w3','w2','k1') ORDER BY value").all().map((r) => r.value)).toEqual(["k1", "s1", "w1"]);
});

test("a picture is kept only where it fits, once per section, and is looked for once", async () => {
  const { db, engine } = start(source()), llm = (engine as any).llm, json = llm.json; let looks = 0;
  await engine.dig(1, lim);
  db.exec("DELETE FROM looked; UPDATE page SET body = 'A [c1].\n\n## One\n\nX [c1].\n\n!c1\n\n## Two\n\nY [c1].\n\n_Not covered: Z._' WHERE key = 'index'; DELETE FROM page WHERE key != 'index'");
  llm.json = async (t: string, s: string, i: any) => (s.startsWith("You choose pictures") ? (looks++, { picks: [{ picture: 1, shows: "", score: 9 }, { picture: 2, shows: "", score: 8 }, { picture: 4, shows: "", score: 3 }, { picture: 99, shows: "", score: 9 }] }) : json(t, s, i));
  const seen = async () => "data:image/png;base64,AA"; db.exec("INSERT OR REPLACE INTO cover VALUES (1, '', '', '', '', 0, 0, 0)");
  await illustrate(db, llm, engine.run(1), seen); await illustrate(db, llm, engine.run(1), seen);
  expect(looks).toBe(1);
  expect(db.query<{ body: string }, []>("SELECT body FROM page").get()!.body).toBe("A [c1].\n\n## One\n\nX [c1].\n\n!c1@2\n\n## Two\n\nY [c1].\n\n_Not covered: Z._");
});

test("research moves to another database whole, and a second import replaces the first", async () => {
  const { db, engine } = start(source()); await engine.dig(1, lim);
  const file = join(tmpdir(), `kap-import-${process.pid}-${Date.now()}.db`); db.query("VACUUM INTO ?").run(file);
  const to = start(source()).db; to.exec("INSERT INTO question (run_id, text, emb) VALUES (1, 'other', x'00000000'); INSERT INTO claim (run_id, text, kind, emb, round) VALUES (1, 'mine', 'fact', x'00000000', 1); UPDATE run SET seed = 'my own'");
  for (let i = 0; i < 2; i++) expect(importFrom(to, file)).toEqual([{ id: 2, title: "T" }]);
  expect(claimsOf(to, 2).map((c) => [c.text, c.support])).toEqual(claimsOf(db, 1).map((c) => [c.text, c.support]));
  expect(claimsOf(to, 1).map((c) => c.text)).toEqual(["mine"]);
  expect(conflicts(to, 2)).toHaveLength(1);
  const ids = new Set(claimsOf(to, 2).map((c) => c.id)), body = to.query<{ body: string }, []>("SELECT body FROM page WHERE run_id = 2 AND key = 'index'").get()!.body;
  for (const m of body.matchAll(/\[c(\d+)\]/g)) expect(ids.has(Number(m[1]))).toBe(true);
});
