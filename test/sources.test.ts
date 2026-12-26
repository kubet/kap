import { bodyText } from "../src/sources/europepmc.ts";
import { expect, test } from "bun:test";
import { entries } from "../src/sources/feed.ts";
import { readable } from "../src/sources/web.ts";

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
