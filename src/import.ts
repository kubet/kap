import { Database } from "bun:sqlite";
import { openDb } from "./db.ts";

/** Brings research over from another kap database, such as a copy from a server. The same topic imported again replaces its earlier copy. */
export function importFrom(db: Database, file: string): { id: number; title: string }[] {
  openDb(file).close(); // brings an older file up to date
  const from = new Database(file, { readonly: true, strict: true }), out: { id: number; title: string }[] = [];
  const all = (sql: string, ...a: any[]) => from.query<any, any[]>(sql).all(...a);
  const put = (table: string, row: Record<string, unknown>, how = "INSERT") => { const k = Object.keys(row); return Number(db.query<unknown, any[]>(`${how} INTO ${table} (${k.join()}) VALUES (${k.map(() => "?").join()})`).run(...(Object.values(row) as any[])).lastInsertRowid); };
  db.exec("CREATE TABLE IF NOT EXISTS imported (seed TEXT NOT NULL, created TEXT NOT NULL, run_id INTEGER NOT NULL, PRIMARY KEY (seed, created))");
  db.transaction(() => {
    for (const { id: old, ...run } of all("SELECT * FROM run WHERE brief != '' ORDER BY id")) {
      const had = db.query<{ run_id: number }, [string, string]>("SELECT run_id FROM imported WHERE seed = ? AND created = ?").get(run.seed, run.created)?.run_id;
      if (had === undefined && db.query("SELECT 1 FROM run WHERE seed = ? AND created = ?").get(run.seed, run.created)) continue; // this is where it came from
      if (had !== undefined) {
        const mine = "(SELECT id FROM claim WHERE run_id = ?1)";
        for (const sql of [`DELETE FROM conflict WHERE a IN ${mine} OR b IN ${mine}`, `DELETE FROM evidence WHERE claim_id IN ${mine}`, ...["claim", "video", "probe", "question", "page", "looked", "spend", "trust", "pace", "cover"].map((t) => `DELETE FROM ${t} WHERE run_id = ?1`), "DELETE FROM run WHERE id = ?1"]) db.query(sql).run(had);
      }
      const id = put("run", had === undefined ? run : { id: had, ...run }), q = new Map<number, number>(), p = new Map<number, number>(), c = new Map<number, number>();
      for (const { id: was, ...r } of all("SELECT * FROM question WHERE run_id = ? ORDER BY id", old)) q.set(was, put("question", { ...r, run_id: id }));
      for (const { id: was, ...r } of all("SELECT * FROM probe WHERE run_id = ? ORDER BY id", old)) p.set(was, put("probe", { ...r, run_id: id }));
      for (const r of all("SELECT * FROM video WHERE run_id = ?", old)) {
        put("video", { ...r, run_id: id, probe_id: p.get(r.probe_id) ?? null });
        for (const t of all("SELECT * FROM transcript WHERE video_id = ?", r.id)) put("transcript", t, "INSERT OR IGNORE");
        for (const t of all("SELECT * FROM picture WHERE source = ?", r.id)) put("picture", t, "INSERT OR IGNORE");
        for (const t of all("SELECT * FROM passage WHERE video_id = ?", r.id)) put("passage", t, "INSERT OR IGNORE");
      }
      for (const { id: was, ...r } of all("SELECT * FROM claim WHERE run_id = ? ORDER BY id", old)) c.set(was, put("claim", { ...r, run_id: id, question_id: q.get(r.question_id) ?? null }));
      for (const r of all("SELECT e.* FROM evidence e JOIN claim c ON c.id = e.claim_id WHERE c.run_id = ? ORDER BY e.rowid", old)) put("evidence", { ...r, claim_id: c.get(r.claim_id) });
      for (const r of all("SELECT k.* FROM conflict k JOIN claim c ON c.id = k.a WHERE c.run_id = ?", old)) if (c.has(r.b)) put("conflict", { a: c.get(r.a), b: c.get(r.b) });
      const key = (k: string) => k.replace(/^q(\d+)$/, (_, n) => `q${q.get(Number(n)) ?? n}`);
      for (const r of all("SELECT * FROM page WHERE run_id = ?", old)) put("page", { ...r, run_id: id, key: key(r.key), body: r.body.replace(/(\[|^!)c(\d+)/gm, (_: string, a: string, n: string) => `${a}c${c.get(Number(n)) ?? n}`) });
      for (const r of all("SELECT * FROM looked WHERE run_id = ?", old)) put("looked", { ...r, run_id: id, key: key(r.key) });
      for (const r of all("SELECT * FROM spend WHERE run_id = ?", old)) put("spend", { ...r, run_id: id });
      for (const t of ["trust", "pace", "cover"]) for (const r of all(`SELECT * FROM ${t} WHERE run_id = ?`, old)) put(t, { ...r, run_id: id });
      put("imported", { seed: run.seed, created: run.created, run_id: id }, "INSERT OR REPLACE");
      out.push({ id, title: run.title || run.seed });
    }
  })();
  from.close();
  return out;
}
