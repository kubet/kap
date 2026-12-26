import { lookup } from "node:dns/promises";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import { hasBrowser, render } from "../browser.ts";
import { NoTranscript } from "../youtube.ts";
import { note, type Found, type Link, type Picture } from "./found.ts";
import { get, htmlToText, item } from "./http.ts";
import type { WebSource } from "./types.ts";

/** Hosts that have their own source here, or no readable text. */
const ELSEWHERE = /(^|\.)(youtube\.com|youtu\.be|x\.com|twitter\.com|wikipedia\.org|arxiv\.org|github\.com|news\.ycombinator\.com|stackoverflow\.com|stackexchange\.com|instagram\.com|tiktok\.com|facebook\.com|pinterest\.com)$/;
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const PUBMED = /^https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)/; // a library, not a voice: every study counts on its own
const clean = (u: string) => { const x = new URL(u); for (const k of [...x.searchParams.keys()]) if (/^(utm_|fbclid|gclid)/.test(k)) x.searchParams.delete(k); x.hash = ""; return x.href; };

export const web: WebSource = {
  name: "web", prefix: "web", label: "Web", quotable: true, paid: true,
  guide: "articles, studies, documentation and news from the open web. Good for facts, numbers and expert writing. Each search costs about $0.025, as much as reading several videos, so use it only for what videos will not say. Value: a plain question or 3-8 words.",
  url: (ref) => ref,
  async search(q, ctx) {
    const hits = await ctx.web(`Find the 12 most useful pages about: ${q}\nPrefer primary sources, studies, official pages and people with first-hand knowledge. Avoid content farms, listicles and shops.`);
    const seen = new Set<string>();
    return hits.filter((h) => /^https?:/.test(h.url) && hostOf(h.url) && !ELSEWHERE.test(hostOf(h.url))).map((h) => ({ ...h, url: clean(h.url) })).filter((h) => !seen.has(h.url) && seen.add(h.url))
      .map((h) => item({ id: `web:${h.url}`, title: h.title, channel: PUBMED.test(h.url) ? `PubMed: ${h.title.slice(0, 40)}` : hostOf(h.url), snippet: h.about }));
  },
  async read(ref) {
    const study = ref.match(PUBMED)?.[1];
    if (study) return (await get(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&id=${study}&rettype=abstract&retmode=text`, {}, 400)).text().then((t) => t.replace(/([^\n])\n(?!\n)/g, "$1 "));
    return article(ref);
  },
};

/** The article itself, without menus, ads and comments: the reader mode of Firefox. Product and pricing pages are no article, so there every full line counts. */
export function readable(html: string): string {
  const lines = (h: string, min: number) => htmlToText(h).split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l.length > min);
  const main = lines(new Readability(parseHTML(html).document as any).parse()?.content ?? "", 0).join("\n");
  if (main.length >= 1200) return main;
  const body = html.match(/<main\b[\s\S]*<\/main>/i)?.[0] ?? html.match(/<body\b[\s\S]*/i)?.[0] ?? html;
  const all = [...new Set(lines(body.replace(/<(aside|form|button|noscript|iframe)\b[\s\S]*?<\/\1>/gi, " "), 25))].join("\n");
  return all.length > 2 * main.length ? all : main;
}
/** The text of a PDF: reports, court files, manuals and papers are often nothing else. */
/** Bun on Linux needs hundreds of MB to load the PDF library as it is shipped, and next to nothing once it is bundled. So it is bundled on first use. */
let reader: Promise<typeof import("unpdf")> | undefined;
async function pdfReader(): Promise<typeof import("unpdf")> {
  const dir = mkdtempSync(join(tmpdir(), "kap-pdf-"));
  try {
    const built = await Bun.build({ entrypoints: [Bun.fileURLToPath(import.meta.resolve("unpdf"))], target: "bun", outdir: dir, naming: "pdf.mjs" });
    return await import(built.outputs[0]!.path);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
async function pdf(r: Response): Promise<string> {
  const parts: Uint8Array[] = []; let size = 0;
  for await (const part of r.body as unknown as AsyncIterable<Uint8Array>) { parts.push(part); size += part.length; if (size > 25e6) throw new Error("the PDF is too large"); }
  const { extractText, getDocumentProxy } = await (reader ??= pdfReader()), { text } = await extractText(await getDocumentProxy(new Uint8Array(Buffer.concat(parts))), { mergePages: false });
  return text.map((p) => p.replace(/-\n(?=\p{Ll})/gu, "").replace(/\s+/g, " ").trim()).join("\n");
}

/** An address as kap stores it: sites with a source of their own get its id, places without text get "". */
export function idOf(url: string): string {
  let u: URL; try { u = new URL(clean(url)); } catch { return ""; }
  const h = u.hostname.replace(/^www\./, ""), p = decodeURIComponent(u.pathname);
  if (!/^https?:$/.test(u.protocol)) return "";
  const own = h === "en.wikipedia.org" ? p.match(/^\/wiki\/([^:]+)$/)?.[1]?.replace(/_/g, " ").replace(/^/, "wiki:") : h === "arxiv.org" ? p.match(/^\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5})/)?.[1]?.replace(/^/, "arxiv:") : h === "github.com" ? p.match(/^\/([\w.-]+\/[\w.-]+)\/?$/)?.[1]?.replace(/^/, "gh:") : h === "news.ycombinator.com" && u.searchParams.get("id") ? `hn:${u.searchParams.get("id")}` : "";
  return own || (ELSEWHERE.test(h) || h === "doi.org" && !p.startsWith("/10.") || /\.(png|jpe?g|gif|webp|svg|mp4|zip|mp3)$/i.test(p) || p.length < 2 ? "" : h === "doi.org" ? `doi:${p.slice(1)}` : `web:${u.href}`);
}

/** Pictures with their captions, and the links an author put into the text itself. Menus and adverts are left out. */
export function around(html: string, base: string): Pick<Found, "pictures" | "links"> {
  const abs = (u: string | null | undefined) => { try { const x = new URL(u ?? "", base); return /^https?:$/.test(x.protocol) && u ? x.href.replace(/^http:/, "https:") : ""; } catch { return ""; } };
  const squeeze = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim(), { document } = parseHTML(html) as any, pictures = new Map<string, Picture>(), links = new Map<string, Link>();
  const picture = (url: string, caption: string) => { if (url && !/\.(svg|gif)($|\?)|logo|icon|avatar|portrait|headshot|author|sprite|badge|pixel|gravatar/i.test(url) && !pictures.has(url)) pictures.set(url, { url, caption: caption.slice(0, 240) }); };
  const title = squeeze(document.querySelector("title")?.textContent), cover = abs(document.querySelector('meta[property="og:image"], meta[name="twitter:image"]')?.getAttribute("content"));
  let main = ""; try { main = new Readability((parseHTML(html) as any).document).parse()?.content ?? ""; } catch { /* no article in it */ }
  const doc = (parseHTML(`<html><body>${main}</body></html>`) as any).document;
  for (const img of doc.querySelectorAll("img")) {
    const set = (img.getAttribute("srcset") ?? img.getAttribute("data-srcset") ?? "").split(/,\s+/).map((s: string) => s.trim().split(/\s+/)).filter((s: string[]) => s[0]).sort((a: string[], b: string[]) => parseFloat(b[1] ?? "0") - parseFloat(a[1] ?? "0"))[0]?.[0];
    if (Number(img.getAttribute("width") ?? 999) < 200) continue;
    picture(abs(set ?? img.getAttribute("data-src") ?? img.getAttribute("src")), squeeze(img.closest("figure")?.querySelector("figcaption")?.textContent) || squeeze(img.getAttribute("alt")));
  }
  if (cover) picture(cover, title);
  const self = idOf(base);
  for (const a of doc.querySelectorAll("a[href]")) {
    const text = squeeze(a.textContent), id = idOf(abs(a.getAttribute("href")));
    if (!id || id === self || links.has(id) || text.length < 4 || /^(here|read more|share|subscribe|sign up|log ?in|privacy|terms|cookie)/i.test(text)) continue;
    links.set(id, { id, title: text.slice(0, 140), about: squeeze(a.closest("p, li")?.textContent).slice(0, 300) });
  }
  return { pictures: [...pictures.values()].slice(0, 12), links: [...links.values()].slice(0, 60) };
}

/** When a page says it was published, in ms. */
export function published(html: string): number | null {
  const at = html.match(/<meta\b[^>]*(?:article:published_time|datePublished|date|dc\.date|citation_publication_date)["'][^>]*content=["']([^"']+)/i)?.[1] ?? html.match(/<meta\b[^>]*content=["']([^"']+)["'][^>]*(?:article:published_time|datePublished)["']/i)?.[1]
    ?? html.match(/"(?:datePublished|dateModified|uploadDate)"\s*:\s*"([^"]+)"/)?.[1] ?? html.match(/<time\b[^>]*datetime=["']([^"']+)/i)?.[1];
  const ms = at ? Date.parse(at) : NaN;
  return ms > Date.UTC(1990, 0) && ms < Date.now() + 86_400_000 ? ms : null;
}
export async function article(ref: string): Promise<string> {
  let text = "", why: unknown;
  const read = (html: string, at: string) => {
    if (!html.trimStart().startsWith("<") && !/<html|<body/i.test(html.slice(0, 2000))) return html; // a PDF, already text
    note(ref, { published: published(html) ?? undefined, ...around(html, at) });
    return readable(html);
  };
  try { const p = await page(ref); text = read(p.text, p.url); } catch (e) { why = e; }
  // Many pages are empty until a browser has run them. The address was checked above and is checked again where the browser ended up.
  if (text.length < 400 && hasBrowser() && !/not a public|not a text page/.test((why as Error)?.message ?? "")) {
    try { await publicUrl(ref); const p = await render(ref); await publicUrl(p.url); text = read(p.text, p.url); why = undefined; } catch (e) { why ??= e; }
  }
  if (why) throw why;
  if (text.length < 400) throw new NoTranscript("no readable text, or a wall for programs");
  return text;
}

const privateIp = (ip: string) => /^(0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|2(2[4-9]|[34]\d|5[0-5])\.)/.test(ip) || /^(::1?$|f[cde]|::ffff:)/i.test(ip);
/** The address was chosen by a search engine, so it may only lead to the public internet, also after a redirect. */
export async function publicUrl(u: string): Promise<URL> {
  const url = new URL(u), host = url.hostname.replace(/^\[|\]$/g, "");
  if (!/^https?:$/.test(url.protocol) || (url.port && !["80", "443"].includes(url.port)) || url.username) throw new Error("not a public web address");
  const ips = await lookup(host, { all: true });
  if (!ips.length || ips.some((i) => privateIp(i.address))) throw new Error("not a public web address");
  return url;
}
export async function page(ref: string, xml = false): Promise<{ url: string; text: string }> {
  let url = await publicUrl(ref);
  for (let hop = 0; hop < 5; hop++) {
    const r = await fetch(url, { redirect: "manual", headers: { "user-agent": "Mozilla/5.0 (compatible; kap/0.2; research tool)", accept: xml ? "application/rss+xml, application/atom+xml, text/html" : "text/html, application/pdf" }, signal: AbortSignal.timeout(15_000) });
    const to = r.headers.get("location");
    if (r.status >= 300 && r.status < 400 && to) { url = await publicUrl(new URL(to, url).href); continue; }
    if (!r.ok) throw new Error(`${url.hostname} failed (${r.status})`);
    if (!xml && /application\/pdf/.test(r.headers.get("content-type") ?? "")) return { url: url.href, text: await pdf(r) };
    if (!(xml ? /html|text\/plain|xml/ : /html|text\/plain/).test(r.headers.get("content-type") ?? "")) throw new Error("not a text page");
    let out = ""; const dec = new TextDecoder();
    for await (const part of r.body as unknown as AsyncIterable<Uint8Array>) { out += dec.decode(part, { stream: true }); if (out.length > 4e6) break; }
    return { url: url.href, text: out };
  }
  throw new Error("too many redirects");
}
