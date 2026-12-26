import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DB, openDb } from "./db.ts";
import { importFrom } from "./import.ts";
import pkg from "../package.json";

/** kap on Platinum with one command. It uses the login of the `pt` CLI. Every step first looks at what is already there, so running it again repairs or updates. */
const NAME = process.env.KAP_BOX || "kap", IDLE = 10, YEAR = 31_536_000, SAVED = join(dirname(DB), "cloud.json");
/** Hosts that need no home address, so they cost no residential traffic. */
const DIRECT = ["api.openai.com", "*.platinum.dev", "*.wikipedia.org", "www.wikidata.org", "hn.algolia.com", "export.arxiv.org", "arxiv.org", "api.crossref.org", "api.stackexchange.com", "gutendex.com", "www.gutenberg.org", "eutils.ncbi.nlm.nih.gov", "www.ebi.ac.uk", "api.fxtwitter.com", "api.bsky.app", "public.api.bsky.app", "api.openverse.org", "www.sec.gov", "www.linkedin.com"];

async function pt(args: string[], stdin?: string): Promise<string> {
  const p = Bun.spawn(["pt", ...args], { stdin: stdin === undefined ? "ignore" : new Blob([stdin]), stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  if (code) throw new Error(`pt ${args.slice(0, 2).join(" ")} failed: ${(err || out).trim().split("\n")[0]?.slice(0, 200)}`);
  return out;
}
const api = async (method: string, path: string, body?: object): Promise<any> => JSON.parse(await pt(["api", method, path, "-o", "json", ...(body ? ["-d", JSON.stringify(body)] : [])]) || "{}");
const rows = (v: any): any[] => (Array.isArray(v) ? v : (Object.values(v ?? {}).find(Array.isArray) as any[]) ?? []);
const list = async (what: string) => rows(JSON.parse(await pt([what, "list", "-o", "json"])));
const inside = (id: string, script: string, seconds = 60) => pt(["sandbox", "exec", id, "--timeout", String(seconds), script]);

async function create(): Promise<string> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error("OPENAI_API_KEY is not set: put it in .env first");
  const template = `kap-${pkg.version.replaceAll(".", "-")}`, secrets = new Set((await list("secret")).map((s) => s.name));
  if (!(await list("template")).some((t) => t.name === template && t.state === "ready")) {
    console.log("building the box (once per version, a few minutes)");
    await pt(["template", "build", template, "--image", `ghcr.io/kubet/kap:${pkg.version}`, "--entrypoint", "kap open", "--wait"]);
  }
  // Both keys are added to requests outside the box and never stored in it.
  if (!secrets.has("kap-openai")) await pt(["secret", "create", "kap-openai", "--allow", "api.openai.com", "--header", "authorization"], `Bearer ${key}`);
  if (!secrets.has("kap-browser")) {
    const { token } = JSON.parse(await pt(["key", "create", "--name", "kap-browser", "--scope", "browsers:*", "-o", "json"]));
    await pt(["secret", "create", "kap-browser", "--allow", "api.platinum.dev", "--header", "authorization"], `Bearer ${token}`);
  }
  console.log("starting it");
  await pt(["sandbox", "create", "--name", NAME, "-t", template, "--secret", "kap-openai", "--secret", "kap-browser", "--env", "OPENAI_API_KEY=injected,PT_TOKEN=injected", "--residential-proxy", process.env.KAP_COUNTRY || "gb", "--residential-bypass", DIRECT.join(",")]);
  const made = (await list("sandbox")).find((s) => s.name === NAME);
  if (!made) throw new Error("the box was created but is not listed, try again");
  return made.id;
}

/** Finds or makes the box, wakes it, brings it to this version and returns its private link. */
async function ready(): Promise<{ id: string; link: string }> {
  if (!Bun.which("pt")) throw new Error("the Platinum CLI is missing: bun add -g @platinum-dev/cli && pt login");
  const box = (await list("sandbox")).find((s) => s.name === NAME && String(s.template ?? "").startsWith("kap")), id: string = box?.id ?? (await create());
  if (box && box.state !== "running") { console.log("waking the box"); await pt(["sandbox", "start", id]); }
  await api("PATCH", `/v1/sandboxes/${id}`, { auto_stop_minutes: IDLE }); // asleep it costs only its disk; opening the link wakes it
  const had = (await inside(id, "grep -m1 '\"version\"' /app/package.json | cut -d'\"' -f4")).trim();
  const busy = (await inside(id, "for p in /proc/[0-9]*/cmdline; do tr '\\0' ' ' < $p 2>/dev/null; echo; done | grep -cE '^bun .*kap (dig|resume)' || true")).trim() !== "0";
  if (had !== pkg.version && !busy) {
    console.log(`updating it from ${had} to ${pkg.version}`);
    const file = join(tmpdir(), `kap-${process.pid}.tgz`), root = join(import.meta.dir, "..");
    const tar = Bun.spawnSync(["tar", "-czf", file, "-C", root, "src", "package.json", "bun.lock"], { env: { ...process.env, COPYFILE_DISABLE: "1" } });
    if (tar.exitCode) throw new Error("could not pack this version");
    await pt(["sandbox", "cp", file, `${id}:/tmp/kap.tgz`]); rmSync(file, { force: true });
    await inside(id, "cd /app && tar xzf /tmp/kap.tgz && rm /tmp/kap.tgz && chmod +x src/cli.ts && bun install --frozen-lockfile --production >/dev/null 2>&1; for p in $(pgrep -x bun); do tr '\\0' ' ' < /proc/$p/cmdline | grep -q 'kap open' && kill $p; done; true", 120);
  }
  await inside(id, "curl -s -o /dev/null -m 3 localhost:8080 || { cd /app; setsid nohup kap open > /data/reader.log 2>&1 < /dev/null & sleep 2; }");
  const saved = existsSync(SAVED) ? JSON.parse(readFileSync(SAVED, "utf8")) : {};
  let link: string = saved.id === id && saved.until > Date.now() ? saved.link : "";
  if (link && !(await fetch(link, { signal: AbortSignal.timeout(20_000) }).then((r) => r.ok, () => false))) link = "";
  if (!link) {
    link = (await api("POST", `/v1/sandboxes/${id}/expose`, { port: 8080, ttl_seconds: YEAR })).url;
    mkdirSync(dirname(SAVED), { recursive: true });
    writeFileSync(SAVED, JSON.stringify({ id, link, until: Date.now() + (YEAR - 86_400) * 1000 }), { mode: 0o600 }); chmodSync(SAVED, 0o600);
  }
  await inside(id, `umask 077; echo ${Buffer.from(link).toString("base64")} | base64 -d > /data/link`); // a dig calls it to stay awake
  return { id, link };
}

export async function cloud(topic: string, budget: number): Promise<void> {
  const { id, link } = await ready();
  if (topic) {
    // The topic travels encoded, so no quote in it can become a command.
    await inside(id, `T=$(echo ${Buffer.from(topic).toString("base64")} | base64 -d); cd /app; setsid nohup kap dig --budget ${budget} -- "$T" > /data/dig-$(date +%s).log 2>&1 < /dev/null & sleep 1`);
    console.log(`digging into "${topic}" for up to $${budget}. You can close this; the box sleeps when it is done.`);
  }
  console.log(`\nyour reader (private link, keep it to yourself):\n${link}`);
  if (process.stdout.isTTY) Bun.spawn([process.platform === "darwin" ? "open" : "xdg-open", link], { stdout: "ignore", stderr: "ignore" }).unref();
}

/** Copies everything researched on the box into the database here. */
export async function pull(): Promise<string[]> {
  const { id } = await ready(), file = join(tmpdir(), `kap-pull-${process.pid}.db`);
  try {
    await inside(id, `rm -f /tmp/out.db; bun -e 'import {Database} from "bun:sqlite"; new Database("/data/kap.db").exec("VACUUM INTO \\"/tmp/out.db\\"")'`);
    await pt(["sandbox", "cp", `${id}:/tmp/out.db`, file]);
    return importFrom(openDb(), file).map((r) => `${r.id}  ${r.title}`);
  } finally { for (const end of ["", "-wal", "-shm"]) rmSync(file + end, { force: true }); }
}

/** A box that nobody calls falls asleep, and a dig on it would stop halfway. While digging, kap calls its own link. */
export function stayAwake(): () => void {
  const file = join(dirname(DB), "link");
  if (!existsSync(file)) return () => {};
  const u = new URL(readFileSync(file, "utf8").trim()); u.pathname = "/favicon.ico";
  const call = () => void fetch(u, { signal: AbortSignal.timeout(20_000) }).then((r) => r.body?.cancel(), () => {});
  call(); const t = setInterval(call, 3 * 60_000);
  return () => clearInterval(t);
}
