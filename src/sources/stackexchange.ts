import { daysSince, enc, htmlToText, item, json } from "./http.ts";
import type { WebSource } from "./types.ts";

const OWN_DOMAIN = new Set(["stackoverflow", "superuser", "serverfault", "askubuntu"]);

export const stackexchange: WebSource = {
  name: "stackexchange", prefix: "se", label: "Stack Exchange", unit: "views", quotable: true,
  guide: "practical questions and answers. Value: \"site: keywords\", with a real site such as stackoverflow, writing, worldbuilding, gaming, cooking, diy, fitness, health, parenting, money, travel, gardening, pets, photo, music, history, scifi, literature.",
  url: (ref) => { const [site = "", q] = ref.split(":"); return `https://${OWN_DOMAIN.has(site) ? site : `${site}.stackexchange`}.com/q/${q}`; },
  async search(value) {
    const m = value.replace(/^site:\s*/i, "").match(/^([a-z]+)(?:\.stackexchange)?(?:\.com)?(?::\s*|(?<=\.com)\s+)(.+)$/i), site = m?.[1]?.toLowerCase() ?? "stackoverflow";
    const j = await json(`https://api.stackexchange.com/2.3/similar?order=desc&sort=relevance&pagesize=15&site=${enc(site)}&title=${enc(m?.[2] ?? value)}`);
    return j.items.filter((x: any) => x.answer_count).map((x: any) => item({ id: `se:${site}:${x.question_id}`, title: htmlToText(x.title), channel: `Stack Exchange: ${htmlToText(x.title).slice(0, 40)}`, views: x.view_count, ageDays: daysSince(x.creation_date * 1000), duration: 60 + 60 * x.answer_count, snippet: `${x.answer_count} answers, score ${x.score}` }));
  },
  async read(ref) {
    const [site, q] = ref.split(":"), base = `https://api.stackexchange.com/2.3/questions/${q}`, opt = `site=${site}&filter=withbody`;
    const [question, answers] = [await json(`${base}?${opt}`), await json(`${base}/answers?${opt}&order=desc&sort=votes&pagesize=20`)];
    return [...question.items, ...answers.items].map((x: any) => htmlToText(x.body)).join("\n");
  },
};
