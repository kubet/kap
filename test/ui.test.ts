import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../src/db.ts";
import { publicUrl } from "../src/sources/web.ts";
import { search, serve } from "../src/ui.ts";
// @ts-ignore plain browser module
import { embeddable, parse, write } from "../src/ui/md.js";

const tmp = mkdtempSync(join(tmpdir(), "kap-ui-")), store = { notes: join(tmp, "notes"), files: join(tmp, "files") };
const db = openDb(":memory:"), emb = new Uint8Array(4);
db.exec("INSERT INTO run (id, seed, title) VALUES (1, 'bread', 'Bread')");
db.query("INSERT INTO question (id, run_id, text, emb) VALUES (1, 1, 'Why is it flat?', ?)").run(emb);
db.query("INSERT INTO claim (id, run_id, question_id, text, kind, emb, round) VALUES (1, 1, 1, 'Cold dough rises 50% slower', 'fact', ?, 1)").run(emb);
db.exec("INSERT INTO evidence VALUES (1, 'abcdefghijk', 'Baker', 75, 'cold dough is slow')");
const s = serve(db, store, 0), at = `http://127.0.0.1:${s.port}`;
afterAll(() => { s.stop(true); rmSync(tmp, { recursive: true }); });

test("a task comes with its claims and where each was said", async () => {
  const t: any = await (await fetch(`${at}/api/task/1`)).json();
  expect(t.claims[0].proof[0]).toMatchObject({ by: "Baker", at: "1:15", url: "https://youtu.be/abcdefghijk?t=75", play: { id: "abcdefghijk", t: 75, at: "youtube" } });
  expect((await fetch(`${at}/api/task/9`)).status).toBe(404);
});
test("nothing changed looks like nothing changed, or an open page would redraw under a playing video", async () => {
  const look = async () => { const r = await fetch(`${at}/api/task/1`); return [await r.text(), await (await fetch(`${at}/api/tasks`)).text(), r.headers.get("x-kap-build")]; };
  const first = await look(); await Bun.sleep(30);
  expect(await look()).toEqual(first);
  expect(first[2]).toBeTruthy();
});
test("serves only its own files, to this machine; other sites cannot write", async () => {
  expect((await fetch(`${at}/`)).status).toBe(200);
  expect((await fetch(`${at}/%2e%2e/db.ts`)).status).toBe(404);
  expect((await fetch(`${at}/api/tasks`, { headers: { host: "evil.example" } })).status).toBe(403);
  expect((await fetch(`${at}/api/tasks`, { method: "POST" })).status).toBe(403);
  expect((await fetch(`${at}/api/notes`, { method: "POST" })).status).toBe(403);
});
test("search takes % and _ literally", () => {
  expect(search(db, "50% dough").length).toBe(1);
  expect(search(db, "5%w").length).toBe(0);
  expect(search(db, " ")).toEqual([]);
});

const send = (method: string, path: string, body?: string | Uint8Array<ArrayBuffer>) => fetch(at + path, { method, body, headers: { "x-kap": "1" } });
test("a page saves on top of its own version only, keeps a Markdown copy, and hides when deleted", async () => {
  const n: any = await (await send("POST", "/api/notes")).json(), put = (title: string, rev: number) => send("PUT", `/api/note/${n.id}`, JSON.stringify({ title, body: "text", rev }));
  expect((await put("One", n.rev)).status).toBe(200);
  expect((await put("Stale", n.rev)).status).toBe(409);
  expect((await put("Two", n.rev + 1)).status).toBe(200);
  expect(readdirSync(store.notes)).toEqual([`${n.id}-two.md`]);
  expect(readFileSync(join(store.notes, `${n.id}-two.md`), "utf8")).toBe("# Two\n\ntext\n");
  await send("DELETE", `/api/note/${n.id}`);
  expect((await fetch(`${at}/api/note/${n.id}`)).status).toBe(404);
  expect(readdirSync(store.notes)).toEqual([]);
});
test("takes pictures and nothing else", async () => {
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"), r: any = await (await send("POST", "/api/files", png)).json();
  expect((await fetch(at + r.url)).headers.get("content-type")).toBe("image/png");
  expect((await send("POST", "/api/files", "<svg onload=alert(1)>")).status).toBe(415);
  expect(existsSync(store.files) && readdirSync(store.files).length).toBe(1);
});
test("what is written survives Markdown and back", () => {
  const md = ["## A *b* title", "Plain **bold** and [Name 1:02](https://youtu.be/abcdefghijk?t=62)", "- one\n- two", "> said", "![A \\[x\\]](https://youtu.be/abcdefghijk?t=62)", "\\- not a list, 2 \\* 3 \\[c1\\]"].join("\n\n");
  expect(write(parse(md))).toBe(md);
  expect(write([{ type: "p", runs: [{ t: "a" }, { t: " b ", b: true }, { t: "c" }] }])).toBe("a **b** c");
});
test("knows what can be shown in place", () => {
  expect(embeddable("https://www.youtube.com/watch?list=x&v=abcdefghijk&t=1m5s")).toEqual({ kind: "video", id: "abcdefghijk", t: 65 });
  expect(embeddable("https://youtu.be/abcdefghijk?t=65&end=84")).toEqual({ kind: "video", id: "abcdefghijk", t: 65, end: 84 });
  expect(embeddable("https://a.example/cat.png?w=2")).toEqual({ kind: "image" });
  for (const no of ["https://a.example/", "javascript:alert(1)//.png", "http://a.example/x.png"]) expect(embeddable(no)).toBeNull();
});

test("pages are only fetched from the public internet", async () => {
  for (const u of ["http://127.0.0.1/", "http://localhost/", "http://[::1]/", "http://169.254.169.254/latest", "http://10.0.0.1/", "http://[::ffff:127.0.0.1]/", "http://2130706433/", "ftp://example.com/", "http://8.8.8.8:22/"]) await expect(publicUrl(u)).rejects.toThrow();
  expect((await publicUrl("http://8.8.8.8/")).hostname).toBe("8.8.8.8");
});

test("a picture remembers that it stands beside the text", () => {
  const md = '![Rye, A. Baker (CC BY 2.0)](https://a.example/rye.jpg "side")';
  expect(parse(md)).toEqual([{ type: "embed", alt: "Rye, A. Baker (CC BY 2.0)", src: "https://a.example/rye.jpg", side: true }]);
  expect(write(parse(md))).toBe(md);
});

test("a whole question finds what its words are about", () => {
  expect(search(db, "how is cold dough").map((h) => h.kind)).toContain("claim");
});
test("only moments kap has read can be saved, and only saved files are served", async () => {
  const ask = (b: unknown) => fetch(`${at}/api/clip`, { method: "POST", headers: { "x-kap": "1" }, body: JSON.stringify(b) });
  expect((await ask({ id: "zzzzzzzzzzz", from: 1, to: 9 })).status).toBe(400);
  expect((await ask({ id: "abcdefghijk", from: "1; rm", to: 9 })).status).toBe(400);
  expect((await fetch(`${at}/api/clip`, { method: "POST", body: "{}" })).status).toBe(403);
  await Bun.write(join(store.files, "clips", "abcdefghijk-73-91.mp4"), "0123456789");
  const url = `${at}/clips/abcdefghijk-73-91.mp4`, part = await fetch(url, { headers: { range: "bytes=2-4" } });
  expect([part.status, await part.text(), part.headers.get("content-range")]).toEqual([206, "234", "bytes 2-4/10"]);
  expect((await fetch(url, { headers: { range: "bytes=99-" } })).status).toBe(416);
  expect((await fetch(`${at}/clips/..%2f..%2fx.mp4`)).status).toBe(404);
});
