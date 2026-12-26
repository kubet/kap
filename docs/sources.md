# Sources and libraries

| Source | How kap reads it |
|---|---|
| YouTube (main source) | Search, recommendations and captions through [YouTube.js](https://github.com/LuanRT/YouTube.js), with [yt-dlp](https://github.com/yt-dlp/yt-dlp) as the caption fallback. Uploaded captions first, automatic ones second. |
| Web | Used sparingly: at most one search per round, only for a question the free sources left open; `KAP_WEB_SEARCH=0` turns it off. OpenAI web search finds the pages (about $0.02 to $0.03 each time, counted in your budget); kap reads them itself. Only addresses the search returned are used, and never private ones. |
| X | The same search and limit, limited to x.com, then [FxTwitter](https://github.com/FxEmbed/FxEmbed) for the text and likes. Search engines know few posts, so expect little. |
| Hacker News | Algolia search API |
| Wikipedia | MediaWiki API |
| arXiv | arXiv API |
| Crossref | REST API: abstracts of journal articles, with citation counts |
| GitHub | REST API: repositories and their READMEs |
| Stack Exchange | Stack Exchange API |
| Project Gutenberg | [Gutendex](https://gutendex.com), a free service that is sometimes down. kap carries on without it. |

The model picks sources per topic, so a mystery story never searches GitHub. `KAP_SOURCES` limits which ones it may use. No source needs a key of its own.

Left out on purpose: scraping X with a logged-in account (it gets accounts banned), DuckDuckGo (it answers programs with a captcha), and Common Crawl (it has no search). Pictures are shown from their source, never collected.

YouTube has no official way to do this. kap uses unofficial endpoints, which can change or block an IP; `KAP_PROXIES` takes a list of proxies. On Platinum, use the residential proxy of the box instead (see the README).

Everything else is [Bun](https://bun.sh) with its built-in SQLite, and the OpenAI API for the models listed in [`src/llm.ts`](../src/llm.ts).

To add a source, see [CONTRIBUTING](../CONTRIBUTING.md).
