import { bodyText } from "../src/sources/europepmc.ts";
import { expect, test } from "bun:test";
import { entries } from "../src/sources/feed.ts";
import { around, article, idOf, readable } from "../src/sources/web.ts";
import { unindex } from "../src/sources/crossref.ts";
import { captions } from "../src/sources/tiktok.ts";
// @ts-ignore plain browser module
import { assign, SCHEMES } from "../src/ui/colors.js";

const on = (env: Record<string, string>) => Bun.spawnSync([process.execPath, "-e", `console.log((await import("${import.meta.dir}/../src/sources/index.ts"))[process.env.LIST ?? "WEB"].join())`], { env: { PATH: process.env.PATH!, ...env } }).stdout.toString().trim().split(",");

test("paid sources stay out of the first plan and can be turned off", () => {
  expect(on({ KAP_SOURCES: "" })).toEqual(expect.arrayContaining(["web", "wikipedia"]));
  expect(on({ LIST: "FREE" })).toContain("wikipedia");
  expect(on({ LIST: "FREE" })).not.toContain("web");
  expect(on({ KAP_WEB_SEARCH: "0" })).not.toContain("web");
  expect(on({ KAP_SOURCES: "none" })).toEqual([""]);
});

test("reads RSS and Atom", () => {
  expect(entries('<rss><channel><title>Bread</title><item><title><![CDATA[Rye & salt]]></title><link>https://a.org/1</link><description>&lt;p&gt;Slow&lt;/p&gt;</description><pubDate>Mon, 01 Dec 2025 00:00:00 GMT</pubDate></item></channel></rss>', "https://a.org/feed"))
    .toEqual([{ site: "Bread", url: "https://a.org/1", title: "Rye & salt", about: "Slow", at: Date.UTC(2025, 11, 1) }]);
  expect(entries('<feed><title>B</title><entry><title>T</title><link rel="self" href="/x"/><link rel="alternate" href="/post"/><updated>2025-12-01T00:00:00Z</updated></entry><entry><title>Bad</title><link href="javascript:1"/></entry></feed>', "https://b.org/atom").map((e) => e.url)).toEqual(["https://b.org/post"]);
});

test("reads articles without the menu, and product pages that are no article", () => {
  const p = "Rye ferments faster than wheat because it brings more enzymes and more wild yeast to the dough. ";
  const article = readable(`<html><body><nav><a href="/">Home of the bread shop with a long name</a></nav><article><h1>Rye</h1>${`<p>${p.repeat(4)}</p>`.repeat(5)}</article></body></html>`);
  expect(article).toContain("Rye ferments faster"); expect(article).not.toContain("Home of the bread shop");
  const cards = Array.from({ length: 20 }, (_, i) => `<div><h3>Plan number ${i}</h3><div>Costs ${i} dollars each month for the whole team</div></div>`).join("");
  expect(readable(`<html><body><main>${cards}</main></body></html>`)).toContain("Costs 19 dollars each month");
});

test("a paper's body is read without its tables, figures and reference marks", () => {
  expect(bodyText('<article><front>x</front><body><sec><title>Results</title><p>Arms reach<xref rid="b1"/> in <xref ref-type="fig">Fig 1</xref>two steps.</p><fig id="f"><p>caption</p></fig><p>More.</p></sec></body></article>').replace(/\s+/g, " ")).toBe("Results Arms reach in two steps. More.");
  expect(bodyText("<article><front>only a summary</front></article>")).toBe("");
});

test("captions become timed lines without their markup", () => {
  expect(captions("WEBVTT\n\n00:00:01.200 --> 00:00:03.000\nFeed it <b>daily</b>\n\n1:02:03.000 --> 1:02:05.000\nand\nwait\n\nNOTE nothing")).toEqual([{ t: 1, text: "Feed it daily" }, { t: 3723, text: "and wait" }]);
  expect(captions("")).toEqual([]);
});
test("a link gets the id of the source that reads it best", () => {
  expect(idOf("https://en.wikipedia.org/wiki/Baker%27s_yeast")).toBe("wiki:Baker's yeast");
  expect(idOf("https://arxiv.org/pdf/1706.03762v5")).toBe("arxiv:1706.03762");
  expect(idOf("https://github.com/oven-sh/bun")).toBe("gh:oven-sh/bun");
  expect(idOf("https://a.com/x?utm_source=n&id=2#top")).toBe("web:https://a.com/x?id=2");
  for (const u of ["https://a.com/", "https://x.com/a/status/1", "https://a.com/p.png", "javascript:alert(1)", "nonsense"]) expect(idOf(u)).toBe("");
});
test("a page gives the pictures and links of its article, not of its frame", () => {
  const text = "Dough rises because yeast makes gas, and the gluten holds that gas in. ".repeat(12);
  const f = around(`<html><head><title>Rise</title></head><body><nav><a href="/about">About the site</a></nav><article><h1>Rise</h1><p>${text}<a href="https://b.org/study">a long study of dough</a></p><figure><img src="/crumb.jpg" width="900"><figcaption>An open crumb</figcaption></figure><img src="/logo.png" width="900"><p>${text}</p></article></body></html>`, "https://a.com/rise");
  expect(f.pictures).toEqual([{ url: "https://a.com/crumb.jpg", caption: "An open crumb" }]);
  expect(f.links!.map((l) => l.id)).toEqual(["web:https://b.org/study"]);
});
test("a PDF is read as text", async () => {
  const line = "BT /F1 12 Tf 10 50 Td (Cold dough rises more slowly than warm dough does.) Tj ET\n".repeat(12);
  const body = `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 500 99]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length ${line.length}>>stream\n${line}endstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>`;
  const real = globalThis.fetch; globalThis.fetch = (async () => new Response(body, { headers: { "content-type": "application/pdf" } })) as unknown as typeof fetch;
  try { expect(await article("https://1.1.1.1/dough.pdf")).toContain("Cold dough rises more slowly"); } finally { globalThis.fetch = real; }
}, 20_000);
test("topics get different colors, near those of their picture, and keep them", () => {
  const ten = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, hue: i % 3 ? 55 : null })), a = assign(ten);
  expect(new Set(a.values()).size).toBeGreaterThan(7);
  expect(assign([...ten, { id: 11, hue: 200 }]).get(4)).toBe(a.get(4));
  expect(SCHEMES[assign([{ id: 1, hue: 260 }]).get(1)].h).toBe(266);
});
test("an abstract is put back in order", () => {
  expect(unindex({ sleep: [1, 4], Good: [0], helps: [2], more: [3] })).toBe("Good sleep helps more sleep");
  expect(unindex(null)).toBe("");
});
