export type Segment = { t: number; text: string };

export const words = (s: string) => s.toLowerCase().normalize("NFKC").replace(/['’]/g, "").match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

/** Groups transcript segments into chunks of at most ~`max` characters. */
export function chunk(segs: Segment[], max = 12_000): Segment[][] {
  const out: Segment[][] = [];
  let cur: Segment[] = [], size = 0;
  for (const s of segs) {
    if (size + s.text.length > max && cur.length) { out.push(cur); cur = []; size = 0; }
    cur.push(s); size += s.text.length + 1;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Finds a quote in the transcript. Returns its start time, or null if the words are not really there. */
export function locateQuote(quote: string, segs: Segment[]): number | null {
  const q = words(quote);
  if (q.length < 5) return null;
  const hay: string[] = [], at: number[] = [];
  for (const s of segs) for (const w of words(s.text)) { hay.push(w); at.push(s.t); }
  if (hay.length < q.length) return null;
  const need = new Map<string, number>();
  for (const w of q) need.set(w, (need.get(w) ?? 0) + 1);
  // Sliding bag-of-words finds candidate windows; word order is then checked with an LCS.
  let hit = 0, best = 0, bestAt = -1;
  const have = new Map<string, number>();
  for (let i = 0; i < hay.length; i++) {
    const w = hay[i]!, h = (have.get(w) ?? 0) + 1;
    have.set(w, h);
    if (h <= (need.get(w) ?? 0)) hit++;
    if (i >= q.length) {
      const o = hay[i - q.length]!, c = have.get(o)!;
      if (c <= (need.get(o) ?? 0)) hit--;
      have.set(o, c - 1);
    }
    if (i >= q.length - 1 && hit > best) { best = hit; bestAt = i - q.length + 1; }
  }
  if (best / q.length < 0.85) return null;
  // Numbers must match exactly: "50 percent" is not evidence for "15 percent".
  const win = hay.slice(bestAt, bestAt + q.length);
  if (q.some((w) => /\d/.test(w) && !win.includes(w))) return null;
  return lcs(q, win) / q.length >= 0.8 ? at[bestAt]! : null;
}

function lcs(a: string[], b: string[]) {
  let prev = new Array<number>(b.length + 1).fill(0);
  for (const x of a) {
    const row = [0];
    for (let j = 0; j < b.length; j++) row.push(x === b[j] ? prev[j]! + 1 : Math.max(prev[j + 1]!, row[j]!));
    prev = row;
  }
  return prev[b.length]!;
}

export const dot = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!; return s; };
export const numbers = (s: string) => (s.match(/\d+(?:[.,]\d+)*/g) ?? []).sort().join("|");
export const slug = (s: string) => (words(s).join("-").slice(0, 60).replace(/-+$/, "")) || "page";
export const clock = (t: number) => { const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = String(Math.floor(t % 60)).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`; };

export function parseCount(s?: string): number {
  const m = s?.replace(/,/g, "").match(/([\d.]+)\s*([KMB])?/i);
  return m ? Math.round(Number(m[1]) * ({ K: 1e3, M: 1e6, B: 1e9 }[m[2]?.toUpperCase() ?? ""] ?? 1)) : 0;
}
export function parseAgeDays(s?: string): number | null {
  const m = s?.match(/(\d+)\s*(second|minute|min|hour|h|day|d|week|w|month|mo|year|y|m|s)/i);
  if (!m) return null;
  const u = m[2]!.toLowerCase();
  const d = /^(s|second|m|min|minute)$/.test(u) ? 0.02 : /^h/.test(u) ? 1 / 24 : /^d/.test(u) ? 1 : /^w/.test(u) ? 7 : /^mo/.test(u) ? 30 : 365;
  return Number(m[1]) * d;
}
export function parseClock(s?: string): number { return s && /^[\d:]+$/.test(s) ? s.split(":").reduce((a, x) => a * 60 + Number(x), 0) : 0; }

export const short = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));
/** "1.9M views, 4.6% liked" */
export const reach = (views: number, likes: number | null) => `${short(views)} views${likes !== null && views ? `, ${((likes / views) * 100).toFixed(1)}% liked` : ""}`;

/** Only orders the candidate list; the model makes the choice. 0-1: mostly views (total or per day, whichever is stronger), then like rate, then beating the channel's own size. Unknown = neutral. */
export function popularity(v: { id?: string; views: number; age_days: number | null; likes?: number | null; subs?: number | null }): number {
  if (v.id?.includes(":")) return 0.5; // points, stars and downloads are not views
  const cap = (x: number) => Math.min(1, Math.max(0, x));
  const seen = Math.max(Math.log10(1 + v.views) / 6.5, Math.log10(1 + v.views / Math.max(v.age_days ?? 365, 3)) / 4.5);
  // The constants pull tiny samples toward an average 3%, so 5 likes on 20 views is not a hit.
  const liked = v.likes == null ? 0.5 : (v.likes + 15) / (v.views + 500) / 0.06;
  const breakout = v.subs ? Math.log10(1 + v.views / v.subs) : 0.5;
  return 0.7 * cap(seen) + 0.2 * cap(liked) + 0.1 * cap(breakout);
}

/** Keeps only sentences/bullets that cite at least one allowed claim, and drops unknown citations. */
export function enforceCitations(md: string, allowed: Set<number>): string {
  return md.split("\n").map((line) => {
    if (!line.trim() || /^#{1,4} /.test(line)) return line;
    const lead = line.match(/^\s*(?:[-*]|\d+\.)\s+/)?.[0] ?? "";
    const text = line.slice(lead.length).replace(/((?:\s*\[c\d+\])+)\*\*(?=\s|$)/g, "**$1"); // bold that closes after the citations would cut them off their sentence
    const parts = text.match(/.+?(?:[.!?](?:\s*\[c\d+\])*(?=\s|$)|$)/g) ?? [];
    const ok = parts.map((p) => p.trim()).map((p) => p.replace(/\s*\[c(\d+)\]/g, (m, id) => (allowed.has(Number(id)) ? m : ""))).filter((p) => /\[c\d+\]/.test(p) && /[\p{L}\p{N}]/u.test(p.replace(/\[c\d+\]/g, "")))
      .map((p) => (p.split("**").length % 2 ? p : p.replaceAll("**", ""))); // half of a bold pair went with a dropped sentence
    return ok.length ? lead + ok.join(" ") : null;
  }).filter((l) => l !== null).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function limiter(n: number) {
  let active = 0; const q: (() => void)[] = [];
  return async <T>(f: () => Promise<T>): Promise<T> => {
    if (active >= n) await new Promise<void>((r) => q.push(r)); else active++;
    try { return await f(); } finally { const next = q.shift(); if (next) next(); else active--; }
  };
}
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
