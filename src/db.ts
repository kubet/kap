import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { weights, type Weight } from "./weight.ts";

export const DB = process.env.KAP_DB || join(import.meta.dir, "../data/kap.db");
export function openDb(path = DB) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path, { create: true, strict: true });
  db.exec(`
PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;
CREATE TABLE IF NOT EXISTS run (id INTEGER PRIMARY KEY, seed TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', brief TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active', round INTEGER NOT NULL DEFAULT 0, cost REAL NOT NULL DEFAULT 0, stop_reason TEXT, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS question (id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL REFERENCES run(id), text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', note TEXT NOT NULL DEFAULT '', emb BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS probe (id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL REFERENCES run(id), kind TEXT NOT NULL, value TEXT NOT NULL, why TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'queued', round INTEGER, found INTEGER NOT NULL DEFAULT 0, UNIQUE (run_id, kind, value));
CREATE TABLE IF NOT EXISTS video (run_id INTEGER NOT NULL REFERENCES run(id), id TEXT NOT NULL, title TEXT NOT NULL, channel TEXT NOT NULL, channel_id TEXT NOT NULL,
  views INTEGER NOT NULL, age_days REAL, duration INTEGER NOT NULL, snippet TEXT NOT NULL, probe_id INTEGER REFERENCES probe(id),
  sim REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'seen', note TEXT NOT NULL DEFAULT '', judged INTEGER, new_claims INTEGER NOT NULL DEFAULT 0, round INTEGER, PRIMARY KEY (run_id, id));
CREATE TABLE IF NOT EXISTS transcript (video_id TEXT PRIMARY KEY, lang TEXT NOT NULL, auto INTEGER NOT NULL, segments TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS passage (video_id TEXT NOT NULL, t INTEGER NOT NULL, text TEXT NOT NULL, emb BLOB NOT NULL, PRIMARY KEY (video_id, t));
CREATE TABLE IF NOT EXISTS claim (id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL REFERENCES run(id), question_id INTEGER REFERENCES question(id), text TEXT NOT NULL, kind TEXT NOT NULL,
  emb BLOB NOT NULL, round INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS evidence (claim_id INTEGER NOT NULL REFERENCES claim(id), video_id TEXT NOT NULL, channel TEXT NOT NULL, t INTEGER NOT NULL, quote TEXT NOT NULL,
  UNIQUE (claim_id, video_id));
CREATE TABLE IF NOT EXISTS conflict (a INTEGER NOT NULL REFERENCES claim(id), b INTEGER NOT NULL REFERENCES claim(id), PRIMARY KEY (a, b));
CREATE TABLE IF NOT EXISTS page (run_id INTEGER NOT NULL REFERENCES run(id), key TEXT NOT NULL, hash TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (run_id, key));
CREATE TABLE IF NOT EXISTS spend (run_id INTEGER NOT NULL REFERENCES run(id), job TEXT NOT NULL, model TEXT NOT NULL, usd REAL NOT NULL, calls INTEGER NOT NULL, PRIMARY KEY (run_id, job, model));
CREATE TABLE IF NOT EXISTS looked (run_id INTEGER NOT NULL REFERENCES run(id), key TEXT NOT NULL, hash TEXT NOT NULL, PRIMARY KEY (run_id, key));
CREATE TABLE IF NOT EXISTS trust (run_id INTEGER NOT NULL REFERENCES run(id), video_id TEXT NOT NULL, basis TEXT NOT NULL, sells INTEGER NOT NULL, voice TEXT NOT NULL, PRIMARY KEY (run_id, video_id));
CREATE TABLE IF NOT EXISTS pace (run_id INTEGER PRIMARY KEY REFERENCES run(id), days INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS picture (source TEXT NOT NULL, n INTEGER NOT NULL, url TEXT NOT NULL, caption TEXT NOT NULL, PRIMARY KEY (source, n));
CREATE TABLE IF NOT EXISTS cover (run_id INTEGER PRIMARY KEY REFERENCES run(id), url TEXT NOT NULL, small TEXT NOT NULL, credit TEXT NOT NULL, page TEXT NOT NULL, hue INTEGER NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS note (id INTEGER PRIMARY KEY, title TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', rev INTEGER NOT NULL DEFAULT 1, updated INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS claim_run ON claim (run_id);
CREATE INDEX IF NOT EXISTS evidence_video ON evidence (video_id);`);
  if (!db.query("SELECT 1 FROM pragma_table_info('run') WHERE name = 'project'").get()) db.exec("ALTER TABLE run ADD COLUMN project TEXT NOT NULL DEFAULT ''");
  if (!db.query("SELECT 1 FROM pragma_table_info('video') WHERE name = 'likes'").get()) db.exec("ALTER TABLE video ADD COLUMN likes INTEGER; ALTER TABLE video ADD COLUMN subs INTEGER;");
  if (!db.query("SELECT 1 FROM pragma_table_info('video') WHERE name = 'found'").get()) db.exec("ALTER TABLE video ADD COLUMN found INTEGER");
  if (!db.query("SELECT 1 FROM pragma_table_info('claim') WHERE name = 'ages'").get()) db.exec("ALTER TABLE claim ADD COLUMN ages INTEGER"); // 1 = can stop being true, 0 = lasting, NULL = not judged yet
  return db;
}

export const toBlob = (v: Float32Array) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
export const fromBlob = (b: Uint8Array) => new Float32Array(b.slice().buffer);

export type Run = { id: number; project: string; seed: string; title: string; brief: string; status: string; round: number; cost: number; stop_reason: string | null };
export type Question = { id: number; text: string; status: string; note: string; emb: Uint8Array };
export type Claim = { id: number; question_id: number | null; text: string; kind: string; emb: Uint8Array; round: number; support: number; views: number; likes: number | null; source: string } & Pick<Weight, "weight" | "level" | "newest" | "why">;

/** Every claim with its weight, heaviest first. Support counts independent voices: one company or creator is one voice, however many channels it uses. Views and likes are those of the most watched source (SQLite fills bare columns from the MAX row). */
export function claimsOf(db: Database, run: number): Claim[] {
  const w = weights(db, run);
  return db.query<Omit<Claim, "support" | "weight" | "level" | "newest" | "why">, [number]>(
    `SELECT c.*, COALESCE(MAX(v.views), 0) views, v.likes, COALESCE(v.id, '') source FROM claim c LEFT JOIN evidence e ON e.claim_id = c.id LEFT JOIN video v ON v.id = e.video_id AND v.run_id = c.run_id
     WHERE c.run_id = ? GROUP BY c.id ORDER BY views DESC, c.id`).all(run)
    .map((c) => { const x = w.get(c.id); return { ...c, support: x?.voices ?? 0, weight: x?.weight ?? 0, level: x?.level ?? "thin", newest: x?.newest ?? null, why: x?.why ?? "" }; })
    .sort((a, b) => Math.round(20 * b.weight) - Math.round(20 * a.weight) || b.views - a.views || a.id - b.id);
}
export const questions = (db: Database, run: number) => db.query<Question, [number]>("SELECT * FROM question WHERE run_id = ? ORDER BY id").all(run);
export const conflicts = (db: Database, run: number) => db.query<{ a: number; b: number }, [number]>(
  `SELECT k.a, k.b FROM conflict k JOIN claim x ON x.id = k.a WHERE x.run_id = ?`).all(run);
