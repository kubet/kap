import { limiter, sleep } from "../text.ts";
import type { Video } from "../youtube.ts";

const gates = new Map<string, ReturnType<typeof limiter>>();

/** One request at a time per host, politely spaced: these are free public services. */
export function get(url: string, headers: Record<string, string> = {}, gap = 200): Promise<Response> {
  const host = new URL(url).host;
  if (!gates.has(host)) gates.set(host, limiter(1));
  return gates.get(host)!(async () => {
    for (let attempt = 0; ; attempt++) {
      await sleep(gap);
      const r = await fetch(url, { headers: { "user-agent": "kap/0.1 (research tool)", ...headers }, signal: AbortSignal.timeout(20_000) }).catch((e: Error) => e);
      if (r instanceof Response && r.ok) return r;
      const status = r instanceof Response ? r.status : 0;
      if (attempt >= 2 || (r instanceof Error && r.name === "TimeoutError") || (status && status !== 429 && status < 500)) throw new Error(`${host} failed (${status || (r as Error).message})`);
      await sleep(2000 * 2 ** attempt);
    }
  });
}
export const json = async (url: string, headers?: Record<string, string>): Promise<any> => (await get(url, headers)).json();
export const enc = encodeURIComponent;
/** Like encodeURIComponent, but safe inside Markdown links and text fragments. */
export const esc = (s: string) => enc(s).replace(/[()'-]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
export const daysSince = (ms: number) => Math.max(0, (Date.now() - ms) / 86_400_000);
export const item = (v: Partial<Video> & Pick<Video, "id" | "title" | "channel">): Video => ({ channelId: "", views: 0, ageDays: null, duration: 600, snippet: "", ...v });

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export function htmlToText(html: string): string {
  return html.replace(/<(script|style|math|nav|header|footer|svg)\b[\s\S]*?<\/\1>/gi, " ").replace(/<(\/?(p|div|li|h\d|pre|tr|section|blockquote)|br)\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/&(#x?[\da-f]+|\w+);/gi, (m, e: string) => (e[0] === "#" ? String.fromCodePoint(Math.min(0x10ffff, /x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))) || 32) : ENTITIES[e] ?? m));
}
