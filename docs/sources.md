# Sources and libraries

| Source | How kap reads it |
|---|---|
| YouTube (main source) | Search, recommendations and captions through [YouTube.js](https://github.com/LuanRT/YouTube.js), with [yt-dlp](https://github.com/yt-dlp/yt-dlp) as the caption fallback. Uploaded captions first, automatic ones second. |
| TikTok | Only with a Platinum key (`PT_TOKEN`): a cloud browser opens the public page of a hashtag, without an account, and kap reads the captions, views and likes. |
| Web | Used sparingly: at most one search per round, only for a question the free sources left open; `KAP_WEB_SEARCH=0` turns it off. OpenAI web search finds the pages (about $0.02 to $0.03 each time, counted in your budget); kap reads them itself with [Readability](https://github.com/mozilla/readability), the reader mode of Firefox. With a [Platinum](https://platinum.dev) key (`PT_TOKEN`, scope `browsers:*`), pages that are empty without a browser are opened in one; kap solves no captchas and accepts a refusal. Only addresses the search returned are used, and never private ones. |
| X | [FxTwitter](https://github.com/FxEmbed/FxEmbed): the posts and threads of one known person, without an account. X has no free search. |
| Bluesky | Public API: post search and whole threads |
| Blogs and news | RSS and Atom feeds of any site, articles read with Readability |
| Hacker News | Algolia search API |
| Wikipedia | MediaWiki API |
| Wikidata | Entity search and SPARQL, as plain sentences |
| arXiv | arXiv API, with the figures of the paper |
| Europe PMC | REST API: medical and life science studies, full text when open |
| Crossref | Journal articles of every field with citation counts, found through [OpenAlex](https://openalex.org) and, when its free daily limit is used up, the Crossref REST API |
| GitHub | REST API: repositories and their READMEs |
| Stack Exchange | Stack Exchange API |
| Project Gutenberg | [Gutendex](https://gutendex.com), a free service that is sometimes down; kap then uses the catalog of gutenberg.org. |

PDFs are read with [unpdf](https://github.com/unjs/unpdf). When a source gave something useful, the links in its text become candidates for the next choice.

Covers are works of the [Cleveland Museum of Art](https://www.clevelandart.org/open-access) (public domain), pictures of Wikimedia Commons, or frames and figures of what was read. They are shown from where they live, with their credit.

The model picks sources per topic, so a mystery story never searches GitHub. `KAP_SOURCES` limits which ones it may use. No source needs a key of its own.

Left out on purpose: scraping X with a logged-in account, as Twikit and Twscrape do (it gets accounts banned), DuckDuckGo (it answers programs with a captcha), and Common Crawl (it has no search). Pictures on a page are plain video frames that a cheap model looked at and found to show what the text says; a click plays only that moment. They are shown from their source, never collected; the editor finds openly licensed ones, with credit, through [Openverse](https://github.com/WordPress/openverse).

YouTube has no official way to do this. kap uses unofficial endpoints, which can change or block an IP; `KAP_PROXIES` takes a list of proxies. On Platinum, use the residential proxy of the box instead (see the README).

Everything else is [Bun](https://bun.sh) with its built-in SQLite, and the OpenAI API for the models listed in [`src/llm.ts`](../src/llm.ts).

To add a source, see [CONTRIBUTING](../CONTRIBUTING.md).
