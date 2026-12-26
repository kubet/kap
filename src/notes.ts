import type { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { slug } from "./text.ts";

export type Note = { id: number; title: string; body: string; rev: number; updated: number };
/** Pages the user writes. They live in the database; wiki/notes holds a Markdown copy for people and agents to read. */
export const notes = (db: Database) => db.query<Note, []>("SELECT id, title, body, rev, updated FROM note WHERE deleted = 0 ORDER BY updated DESC, id DESC").all();
export const note = (db: Database, id: number) => db.query<Note, [number]>("SELECT id, title, body, rev, updated FROM note WHERE id = ? AND deleted = 0").get(id);
export const createNote = (db: Database) => note(db, Number(db.query("INSERT INTO note (updated) VALUES (?)").run(Date.now()).lastInsertRowid))!;

/** Saves only on top of the version it was based on, so two open tabs cannot overwrite each other. */
export function saveNote(db: Database, id: number, n: { title: string; body: string; rev: number }, dir: string): Note | null {
  if (!db.query("UPDATE note SET title = ?, body = ?, rev = rev + 1, updated = ? WHERE id = ? AND rev = ? AND deleted = 0").run(n.title, n.body, Date.now(), id, n.rev).changes) return null;
  copy(dir, id, `# ${n.title || "Untitled"}\n\n${n.body}\n`, n.title);
  return note(db, id);
}
/** Hidden, not erased: the row stays in the database. */
export function deleteNote(db: Database, id: number, dir: string) { db.query("UPDATE note SET deleted = 1 WHERE id = ?").run(id); copy(dir, id, null); }

function copy(dir: string, id: number, text: string | null, title = "") {
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir)) if (f.startsWith(`${id}-`) && f.endsWith(".md")) rmSync(join(dir, f));
  if (text) writeFileSync(join(dir, `${id}-${slug(title) || "untitled"}.md`), text);
}

/** Pictures are recognized by their first bytes, not by what the name claims. */
export function saveImage(bytes: Uint8Array, dir: string): string | null {
  const hex = Buffer.from(bytes.subarray(0, 12)).toString("hex");
  const ext = hex.startsWith("89504e470d0a1a0a") ? "png" : hex.startsWith("ffd8ff") ? "jpg" : hex.startsWith("47494638") ? "gif" : hex.startsWith("52494646") && hex.endsWith("57454250") ? "webp" : null;
  if (!ext) return null;
  const name = `${Bun.hash(bytes).toString(36)}.${ext}`, path = join(dir, name);
  if (!existsSync(path)) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, bytes); }
  return name;
}
