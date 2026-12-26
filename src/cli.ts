#!/usr/bin/env bun
import { parseArgs } from "node:util";
import { dirname, join } from "node:path";
import { DB, openDb, type Run } from "./db.ts";
import { find, parseDecision, parsePlan } from "./driver.ts";
import { Engine, type Limits } from "./engine.ts";
import { LLM } from "./llm.ts";
import { clock } from "./text.ts";
import { isWeb, Sources, WEB } from "./sources/index.ts";
import { serve } from "./ui.ts";
import { closeBrowser } from "./browser.ts";
import { cloud, pull, stayAwake } from "./cloud.ts";
import { importFrom } from "./import.ts";
import { updateWiki, WIKI } from "./wiki.ts";
import { YouTube } from "./youtube.ts";

const HELP = `kap: digs through sources and keeps a small, sourced wiki

Driven by Claude (it plans and steers, see .claude/skills/kap):
  kap task "<seed>" --project "<name>" < plan.json    create a task
  kap step <task>                                     run one round, print what is new
  kap steer <task> < decision.json                    set questions and next probes
  kap state <task>                                    print everything known so far
  kap wiki <task>                                     write the task's wiki
  kap find "<query>" [--project "<name>"]             search claims and raw transcripts

On autopilot (OpenAI plans and steers):
  kap dig "<seed>" [--project "<name>"]
  kap resume <task>

  kap cloud ["<seed>"]                                 the same on your own Platinum box: sets it up, digs there, opens the reader
  kap pull                                            bring what the box found over to this machine
  kap open                                            read it all and write your own pages, in the browser
  kap import <kap.db>                                 bring research over from another kap, such as one on a server
  kap cost [task]                                     what the money went to, by job and model
  kap tasks                                           list projects and tasks
  kap search "<query>" | related <video> | transcript <video>    raw YouTube
  kap from <source> "<query>" | read <id>              raw results from another source

  --budget <usd>   what it may spend: per session for dig and resume (default 0.50), per round for step (default 0.15)
  --rounds <n>     optional round limit for dig and resume

Within the budget the model decides what to read, how much, and where to fan out.`;

const videoId = (s: string) => s.match(/(?:v=|youtu\.be\/|shorts\/)([\w-]{11})/)?.[1] ?? s;

function open(target: string | number, project = "") {
  const db = openDb();
  let id = 0;
  const llm = new LLM((usd, job, model) => {
    db.query("UPDATE run SET cost = cost + ? WHERE id = ?").run(usd, id);
    db.query("INSERT INTO spend VALUES (?, ?, ?, ?, 1) ON CONFLICT DO UPDATE SET usd = usd + excluded.usd, calls = calls + 1").run(id, job, model, usd);
  });
  const engine = new Engine(db, llm, new Sources(llm), (s) => console.log(s));
  id = typeof target === "number" ? engine.run(target).id : Number(db.query("INSERT INTO run (seed, project) VALUES (?, ?)").run(target, project).lastInsertRowid);
  return { db, id, llm, engine };
}

async function dig(target: string | number, lim: Limits, project?: string) {
  const { id, engine } = open(target, project);
  process.on("SIGINT", () => {
    if (engine.stopping) process.exit(130);
    engine.stopping = true;
    console.log("\nfinishing this round, then writing the wiki (Ctrl-C again to quit now; progress is saved)");
  });
  console.log(`task ${id}`);
  const rest = stayAwake();
  const { reason, dir } = await engine.dig(id, lim).finally(rest);
  console.log(`\nstopped: ${reason}\nwiki: ${dir}/index.md\ntotal cost: $${engine.run(id).cost.toFixed(3)}\ncontinue: bun kap resume ${id}`);
}

async function main() {
  const { values: o, positionals: [cmd, ...rest] } = parseArgs({ args: Bun.argv.slice(2), allowPositionals: true, options: { project: { type: "string" }, budget: { type: "string" }, rounds: { type: "string" }, help: { type: "boolean", short: "h" } } });
  const arg = rest.join(" ").trim();
  if (o.help || !cmd) return console.log(HELP);
  const project = o.project?.trim();
  const taskId = () => (/^\d+$/.test(arg) ? Number(arg) : (() => { throw new Error(`${cmd} needs a task number, see: kap tasks`); })());
  const num = (k: "budget" | "rounds") => { const n = Number(o[k]); if (!(n > 0)) throw new Error(`--${k} must be a positive number`); return n; };
  const lim: Limits = { budget: o.budget ? num("budget") : cmd === "step" ? 0.15 : 0.5, rounds: o.rounds ? num("rounds") : undefined };
  if (cmd !== "tasks" && cmd !== "open" && cmd !== "cost" && cmd !== "cloud" && cmd !== "pull" && !arg) throw new Error(`"${cmd}" needs an argument\n\n${HELP}`);
  const show = (vs: Awaited<ReturnType<YouTube["search"]>>) => { for (const v of vs) console.log(`${v.id}  ${clock(v.duration).padStart(8)}  ${String(v.views).padStart(10)}  ${v.title} | ${v.channel}`); };
  switch (cmd) {
    case "task": {
      const plan = parsePlan(await Bun.stdin.text()); // checked before anything is created
      const { id, engine } = open(arg, project);
      await engine.applyPlan(id, plan);
      return console.log(`task ${id} created. Next: bun kap step ${id}`);
    }
    case "step": {
      const { id, engine } = open(taskId());
      await engine.step(id, lim.budget);
      return console.log(`\n${engine.digest(id, true)}\n\nEverything: bun kap state ${id}\nTask cost so far: $${engine.run(id).cost.toFixed(3)}`);
    }
    case "steer": {
      const decision = parseDecision(await Bun.stdin.text());
      const { id, engine } = open(taskId());
      return engine.applyDecision(id, decision);
    }
    case "state": { const { id, engine } = open(taskId()); return console.log(engine.digest(id)); }
    case "wiki": { const { db, id, llm, engine } = open(taskId()); return console.log(`${await updateWiki(db, llm, engine.run(id), true)}/index.md`); }
    case "find": return console.log((await find(openDb(), new LLM(() => {}), arg, project)).join("\n") || "nothing found");
    case "dig": return dig(arg, lim, project);
    case "resume": return dig(taskId(), lim);
    case "open": {
      const url = `http://localhost:${serve(openDb(), { notes: join(WIKI, "notes"), files: join(dirname(DB), "files") }, Number(process.env.KAP_PORT) || undefined, process.env.KAP_HOST || undefined).port}`;
      console.log(`${url}  (Ctrl-C to stop)`);
      if (process.stdout.isTTY) try { Bun.spawn([process.platform === "darwin" ? "open" : "xdg-open", url], { stderr: "ignore" }); } catch {} // no browser here: the address is printed
      return;
    }
    case "cloud": return cloud(arg, lim.budget);
    case "pull": return console.log((await pull()).join("\n") || "nothing new");
    case "import": {
      const got = importFrom(openDb(), arg);
      return console.log(got.map((r) => `${r.id}  ${r.title}`).join("\n") || "nothing new");
    }
    case "cost": {
      const db = openDb(), id = arg ? taskId() : null;
      const rows = db.query<{ job: string; model: string; usd: number; calls: number }, [number | null]>("SELECT job, model, SUM(usd) usd, SUM(calls) calls FROM spend WHERE run_id = IFNULL(?, run_id) GROUP BY job, model ORDER BY usd DESC").all(id);
      const all = db.query<{ c: number | null }, [number | null]>("SELECT SUM(cost) c FROM run WHERE id = IFNULL(?, id)").get(id)!.c ?? 0, known = rows.reduce((n, r) => n + r.usd, 0);
      for (const r of rows) console.log(`${`$${r.usd.toFixed(4)}`.padStart(9)}  ${`${((100 * r.usd) / known).toFixed(0)}%`.padStart(4)}  ${r.job.padEnd(24)} ${r.model.padEnd(24)} ${r.calls} calls`);
      if (all - known > 0.0005) console.log(`${`$${(all - known).toFixed(4)}`.padStart(9)}        spent before kap kept track by job`);
      return console.log(`${`$${all.toFixed(4)}`.padStart(9)}  total`);
    }
    case "tasks": for (const r of openDb().query<Run, []>("SELECT * FROM run ORDER BY project, id").all()) console.log(`${r.id}  [${r.project || "no project"}]  ${r.title || r.seed}  round ${r.round}  $${r.cost.toFixed(3)}  (${r.stop_reason ?? "in progress"})`); return;
    case "from": {
      const [kind = "", ...q] = arg.split(" ");
      if (!isWeb(kind) || !q.length) throw new Error(`usage: kap from <${WEB.join("|")}> "<query>"`);
      for (const v of await new Sources(new LLM(() => {})).find(kind, q.join(" "))) console.log(`${v.id}  ${v.title} | ${v.channel} | ${v.snippet.slice(0, 100)}`);
      return;
    }
    case "read": for (const s of (await new Sources({ web: async () => [] }).transcript(arg)).segments) console.log(s.text); return;
    case "search": return show(await new YouTube().search(arg));
    case "related": return show(await new YouTube().related(videoId(arg)));
    case "transcript": for (const s of (await new YouTube().transcript(videoId(arg))).segments) console.log(`[${clock(s.t)}] ${s.text}`); return;
    default: throw new Error(`Unknown command "${cmd}"\n\n${HELP}`);
  }
}

main().then(closeBrowser, async (e) => { console.error(`error: ${e.message}`); await closeBrowser(); process.exit(1); });
