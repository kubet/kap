import { expect, test } from "bun:test";
import { entries } from "../src/sources/feed.ts";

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
