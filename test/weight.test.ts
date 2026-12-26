import { expect, test } from "bun:test";
import { published } from "../src/sources/web.ts";
import { weigh, type Backing } from "../src/weight.ts";

const now = Date.UTC(2026, 11, 1), days = (n: number) => now - n * 86_400_000;
const b = (over: Partial<Backing> = {}): Backing => ({ claim_id: 1, video_id: "a", channel: "A", kind: "opinion", basis: "firsthand", sells: 0, voice: "", published: days(0), views: 0, ...over });
const w = (bs: Backing[], half = 365) => weigh(bs, half, now).weight;

test("one company saying it in three places is still one voice", () => {
  const own = [b({ channel: "acme.com", voice: "Acme" }), b({ channel: "Acme HQ", voice: "acme" }), b({ channel: "Founder", voice: "Acme " })];
  expect(weigh(own, 365, now).voices).toBe(1);
  expect(w(own)).toBeCloseTo(w([own[0]!]));
  expect(w([b(), b({ channel: "B" })])).toBeGreaterThan(w([b()]));
});

test("age counts as fast as the topic ages", () => {
  const old = [b({ published: days(730) })];
  expect(w(old, 200)).toBeLessThan(w(old, 7000) * 0.5);
  expect(w([b({ published: days(730), ages: 0 })], 200)).toBe(w([b()], 200)); // what happened, happened
  expect(w([b({ published: null })])).toBeLessThan(w([b()]));
});

test("a seller's praise counts half, its own price list almost fully", () => {
  const praise = w([b({ basis: "official", sells: 1, kind: "opinion" })]), price = w([b({ basis: "official", sells: 1, kind: "number" })]);
  expect(price).toBeGreaterThan(praise * 1.7);
  expect(weigh([b({ basis: "official", sells: 1 })], 365, now).why).toContain("sells what it talks about");
});

test("a study outweighs a commentator, and two commentators do not make it strong", () => {
  expect(w([b({ basis: "study" })])).toBeGreaterThan(w([b({ basis: "commentary" }), b({ basis: "commentary", channel: "B" })]));
  expect(weigh([b({ basis: "commentary" }), b({ basis: "commentary", channel: "B" })], 365, now).level).not.toBe("strong");
});

test("one study is fair, a second independent one makes it strong", () => {
  expect(weigh([b({ basis: "study" })], 365, now).level).toBe("fair");
  expect(weigh([b({ basis: "study" }), b({ basis: "study", channel: "B" })], 365, now).level).toBe("strong");
});

test("finds when a page was published", () => {
  const at = Date.UTC(2025, 5, 23);
  expect(published('<meta property="article:published_time" content="2025-06-23T00:00:00Z">')).toBe(at);
  expect(published('<script type="application/ld+json">{"datePublished": "2025-06-23"}</script>')).toBe(at);
  expect(published("<p>no date</p>")).toBeNull();
});
