import { limiter } from "./text.ts";

/** A real browser in the cloud (platinum.dev), for pages that are empty until their scripts have run. Used only when PT_TOKEN is set.
 *  One browser serves the whole run. It is deleted at the end, and deletes itself after 30 minutes if kap never gets that far. */
const API = process.env.PT_API_URL || "https://api.platinum.dev";
export const hasBrowser = () => Boolean(process.env.PT_TOKEN);

const api = async (method: string, path: string, body?: unknown): Promise<any> => {
  const r = await fetch(`${API}/v1/browsers${path}`, { method, headers: { authorization: `Bearer ${process.env.PT_TOKEN}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`browser service failed (${r.status})`); // never the address: it is a key to the browser
  return r.json().catch(() => ({}));
};

type Send = (method: string, params?: object, session?: string) => Promise<any>;
let open: Promise<{ id: string; send: Send; ws: WebSocket }> | undefined;
const tabs = limiter(3);

async function start() {
  const b = await api("POST", "", { name: "kap", max_duration_minutes: 30, on_expire: "delete", block_ads: true });
  try {
    const ws = new WebSocket(b.cdp_url), wait = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>(); let n = 0;
    await new Promise<void>((ok, no) => { ws.onopen = () => ok(); ws.onerror = () => no(new Error("browser did not connect")); });
    ws.onmessage = (m) => { const d = JSON.parse(String(m.data)), w = wait.get(d.id); if (!w) return; wait.delete(d.id); d.error ? w.no(new Error(`browser: ${d.error.message}`)) : w.ok(d.result); };
    ws.onclose = () => { open = undefined; for (const w of wait.values()) w.no(new Error("browser closed")); wait.clear(); };
    const send: Send = (method, params = {}, sessionId) => new Promise((ok, no) => { const id = ++n, t = setTimeout(() => { wait.delete(id); no(new Error("browser took too long")); }, 30_000); wait.set(id, { ok: (v) => { clearTimeout(t); ok(v); }, no: (e) => { clearTimeout(t); no(e); } }); ws.send(JSON.stringify({ id, method, params, sessionId })); });
    return { id: b.id as string, send, ws };
  } catch (e) { await api("DELETE", `/${b.id}`).catch(() => {}); throw e; }
}

/** The page's HTML once its text stops growing, or the result of a script run in it. `ready` is a selector that means the page is there. */
export function render(url: string, script = "", ready = ""): Promise<{ url: string; text: string; result: string }> {
  return tabs(async () => {
    const { send } = await (open ??= start().catch((e) => { open = undefined; throw e; }));
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    try {
      const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true }), read = async (js: string) => (await send("Runtime.evaluate", { expression: js, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
      const nav = await send("Page.navigate", { url }, sessionId); if (nav.errorText) throw new Error(`page did not open (${nav.errorText})`);
      for (let i = 0, last = -1; i < 12; i++) { await Bun.sleep(700); if (ready && Number(await read(`document.querySelectorAll(${JSON.stringify(ready)}).length`)) > 7) break; const size = Number(await read("document.body ? document.body.innerText.length : 0")) || 0; if (i > 1 && size > 400 && size === last) break; last = size; }
      const status = Number(await read("performance.getEntriesByType('navigation')[0]?.responseStatus ?? 200")); if (status >= 400) throw new Error(`${new URL(url).hostname} failed (${status})`);
      return { url: String(await read("location.href")), result: script ? String((await read(script)) ?? "") : "", text: script ? "" : String(await read("document.documentElement.outerHTML")).slice(0, 4e6) };
    } finally { await send("Target.closeTarget", { targetId }).catch(() => {}); }
  });
}

export async function closeBrowser(): Promise<void> {
  const b = await open?.catch(() => undefined); open = undefined;
  if (b) { b.ws.close(); await api("DELETE", `/${b.id}`).catch((e: Error) => console.error(`  browser not deleted, it will delete itself: ${e.message}`)); }
}
