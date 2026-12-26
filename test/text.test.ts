import { expect, test } from "bun:test";
import { chunk, enforceCitations, limiter, locateQuote, parseAgeDays, parseClock, parseCount, popularity } from "../src/text.ts";
import { htmlToText } from "../src/sources/http.ts";
import { link, paragraphs } from "../src/sources/index.ts";
import { citations, compose } from "../src/wiki.ts";
import { parseJson3, pickTrack } from "../src/youtube.ts";

const segs = [{ t: 0, text: "Welcome back everyone" }, { t: 5, text: "we cut the error rate from 40 percent" }, { t: 9, text: "to 15 percent by adding a verifier" }, { t: 14, text: "thanks for watching" }];

test("quotes are located across segments, at the right time", () => {
  expect(locateQuote("We cut the error rate from 40 percent to 15 percent", segs)).toBe(5);
  expect(locateQuote("to 15 percent by adding a verifier", segs)).toBe(9);
});
test("invented, altered-number, shuffled and tiny quotes are refused", () => {
  expect(locateQuote("we doubled revenue by hiring more sales people", segs)).toBeNull();
  expect(locateQuote("we cut the error rate from 40 percent to 12 percent by adding a verifier", segs)).toBeNull();
  expect(locateQuote("verifier a adding by percent 15 to percent 40 from", segs)).toBeNull();
  expect(locateQuote("15 percent", segs)).toBeNull();
});
test("works for non-Latin scripts", () => {
  expect(locateQuote("ово је само један мали пример", [{ t: 3, text: "Ово је само један мали пример." }])).toBe(3);
});
test("uncited or falsely cited sentences are removed", () => {
  expect(enforceCitations("## Head\nTrue thing. [c1] Made up. Costs 3.5 dollars [c2].\n- Fake [c9].\n- Real [c2][c9].", new Set([1, 2])))
    .toBe("## Head\nTrue thing. [c1] Costs 3.5 dollars [c2].\n- Real [c2].");
});
test("bold around a whole answer keeps its sentence", () => {
  const ok = new Set([1, 2]);
  expect(enforceCitations("**A weak starter fails. [c1][c2]**", ok)).toBe("**A weak starter fails.** [c1][c2]");
  expect(enforceCitations("**Made up. True thing.** [c1]", ok)).toBe("True thing. [c1]");
  expect(enforceCitations("A **weak** starter fails [c1]. [c2]", ok)).toBe("A **weak** starter fails [c1]. [c2]");
});
test("a page keeps only what is proven: takeaways without proof go, at most two moments show", () => {
  const p = (title: string, text: string, show: number | null) => ({ title, text, show });
  expect(compose({ answer: "Yes [c1]. Trust me.", points: [p("It works.", "Because\nof this [c2].", 2), p("Invented", "No proof.", 1), p("Two", "Two [c1].", 1), p("Three", "Three [c1].", 1), p("Four", "Four [c1].", 9)], missing: "The cost." }, new Set([1, 2])))
    .toBe("Yes [c1].\n\n## It works\n\nBecause of this [c2].\n\n!c2\n\n## Two\n\nTwo [c1].\n\n!c1\n\n## Three\n\nThree [c1].\n\n## Four\n\nFour [c1].\n\n_Not covered: The cost._");
});
test("YouTube number formats", () => {
  expect([parseCount("348,964 views"), parseCount("1.2M"), parseCount("20K"), parseCount(undefined)]).toEqual([348964, 1200000, 20000, 0]);
  expect([parseAgeDays("5mo ago"), parseAgeDays("1y ago"), parseAgeDays("3 weeks ago"), parseAgeDays("")]).toEqual([150, 365, 21, null]);
  expect([parseClock("1:40:04"), parseClock("LIVE")]).toEqual([6004, 0]);
});
test("track choice: English first, then the video's own language, never just the first", () => {
  const ar = { languageCode: "ar" }, en = { languageCode: "en", kind: "asr" }, gb = { languageCode: "en-GB" }, de = { languageCode: "de", kind: "asr" };
  expect(pickTrack({ captionTracks: [ar, en, gb] })).toBe(gb);
  expect(pickTrack({ captionTracks: [ar, en] })).toBe(en);
  expect(pickTrack({ captionTracks: [ar, de] })).toBe(de);
  expect(pickTrack(undefined)).toBeUndefined();
});
test("json3 parsing and chunking", () => {
  expect(parseJson3({ events: [{ tStartMs: 1500, segs: [{ utf8: "a " }, { utf8: "b\n" }] }, { aAppend: 1, segs: [{ utf8: "\n" }] }, {}] })).toEqual([{ t: 1, text: "a b" }]);
  expect(chunk(segs, 40).flat()).toEqual(segs);
});
test("limiter never exceeds its limit", async () => {
  const g = limiter(2); let on = 0, max = 0;
  await Promise.all(Array.from({ length: 9 }, () => g(async () => { max = Math.max(max, ++on); await Bun.sleep(2); on--; })));
  expect(max).toBe(2);
});
test("citations are deduplicated, own sources first, then other channels", () => {
  const e = (channel: string, video_id: string, t: number) => ({ channel, video_id, t });
  expect(citations([[e("A", "1", 10), e("B", "2", 5)], [e("A", "1", 20), e("B", "2", 90)], [e("A", "1", 300)]])).toEqual([e("A", "1", 10), e("A", "1", 300), e("B", "2", 5)]);
});
test("popularity: liked beats clickbait, breakout beats big channel, tiny samples are not hits", () => {
  const base = { views: 100_000, age_days: 100, likes: 4000, subs: 100_000 };
  expect(popularity(base)).toBeGreaterThan(popularity({ ...base, likes: 500 }));
  expect(popularity({ ...base, subs: 5_000 })).toBeGreaterThan(popularity({ ...base, subs: 5_000_000 }));
  expect(popularity(base)).toBeGreaterThan(popularity({ views: 20, age_days: 100, likes: 5, subs: 10 }));
  expect(popularity({ views: 0, age_days: null })).toBeGreaterThanOrEqual(0);
});
test("links open the exact second or the exact words", () => {
  expect(link("abc", 65)).toBe("https://youtu.be/abc?t=65");
  expect(link("wiki:Dark fantasy (genre)", 0, "a tone that is dark")).toBe("https://en.wikipedia.org/wiki/Dark_fantasy_%28genre%29#:~:text=a%20tone%20that%20is%20dark");
  expect(link("se:writing:5", 0)).toBe("https://writing.stackexchange.com/q/5");
  expect(link("se:stackoverflow:5", 0)).toBe("https://stackoverflow.com/q/5");
});
test("html becomes clean paragraphs", () => {
  expect(paragraphs(htmlToText("<script>x()</script><p>A &amp; B&#39;s <i>idea</i></p><p>Next</p>"))).toEqual([{ t: 0, text: "A & B's idea" }, { t: 20, text: "Next" }]);
  expect(paragraphs("word ".repeat(1000)).every((s) => s.text.length <= 1000)).toBe(true);
});
