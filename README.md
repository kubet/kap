<p align="center"><img src="assets/kap.svg" alt="KAP: Knowledge Acquisition Pipeline" width="100%"></p>

**kap** (Knowledge Acquisition Pipeline) turns one seed into a small wiki where every sentence links to where it was said. It digs the way a curious person does: search videos, papers, forums and code, open what is worth the time, follow the trail, compare what different people say.

```sh
git clone https://github.com/kubet/kap && cd kap && bun install
export OPENAI_API_KEY=...
bun kap dig "why sourdough bread fails" --budget 0.30
bun kap open
```

You need [Bun](https://bun.sh) and an OpenAI key. The sources need no keys.

## What you get

Claims with sources, and the disagreements between them. From a real run:

> The later seasons of Game of Thrones were written without a clear plan. [Quinn The GM 11:51](https://youtu.be/4COwYiFW5G0?t=711)
>
> **Disputed:** the writers finished the season 6 outline before season 5 aired. [Manufacturing Intellect 14:12](https://youtu.be/SqBsFgeEH-0?t=852)

## Read it one fact at a time

<img src="assets/reader.png" alt="One fact on the right, and on the left a drop made of text that fills as you read" width="100%">

`kap open` starts a small reader on your machine.

- **One fact per screen.** Space for the next. Each one fills the drop, and a full drop means you are done.
- **The proof is one click away.** The video plays at the second it was said. The fuller the drop, the more you can rely on the sentence.
- **Not every source counts the same.** Each claim is weighed by who says it, whether they sell it, how old it is for a topic that moves this fast, and how many independent voices agree. A company, its founders and its press release are one voice.
- **Ask.** Press `/`, type a question, hit enter: a short answer from what kap has read, or a plain "not read yet".
- **Write.** Your own pages, with videos, pictures and claims pulled in with their source. Saved as Markdown in `wiki/notes`.

## How it digs

1. **Search.** Plans questions, then searches the sources that fit the topic.
2. **Fan out.** Follows recommendations from the promising finds, then looks again.
3. **Choose.** A model weighs popularity, author, length and price, and sets its own bar for what is worth reading. Your budget is the limit.
4. **Read.** Pulls out claims, each with a quote. Code drops any quote that is not in the transcript.
5. **Cross-check.** Compares claims with everything else it has read, looking for a second source or a contradiction.
6. **Steer.** Finds the gaps and goes again.

Repeats become evidence on an existing claim, not more text, so the wiki stays small.

## Let Claude drive

Open [Claude Code](https://claude.com/claude-code) in this folder and ask:

> use kap to research dark fantasy game stories and fantasy TV storytelling

Claude plans the tasks and steers each round; the cheaper models do the reading. The instructions it follows are in [`SKILL.md`](.claude/skills/kap/SKILL.md).

## Sources

Video, papers, encyclopedias, forums, code and old books, read by kap itself. Paid web search only fills gaps, at most once per round (`KAP_WEB_SEARCH=0` turns it off). The model uses only what fits the topic. [The full list and the libraries behind it](docs/sources.md). Each source is [one small file](src/sources), and [adding yours](CONTRIBUTING.md) takes three functions.

## Deploy on Platinum

```sh
pt template build kap --image ghcr.io/kubet/kap:0.6.0 --entrypoint "kap open" --wait
printf 'Bearer %s' "$OPENAI_API_KEY" | pt secret create openai --allow api.openai.com --header authorization
pt sandbox create --name kap -t kap --secret openai --env OPENAI_API_KEY=injected   # prints the sandbox id
pt sandbox exec <id> 'setsid nohup kap dig "why sourdough bread fails" --budget 0.30 > /data/log 2>&1 < /dev/null &'
pt sandbox open <id> 8080                            # the reader, as a private link; it grows during the dig
```

If a source blocks the box, give it a residential address (billed per GiB; try another country if one is refused):

```sh
pt sandbox network <id> --residential-proxy gb --residential-bypass api.openai.com
```

Some pages need a real browser. Give the box a key that can only manage browsers, and kap opens one when it has to:

```sh
printf 'Bearer %s' "$(pt key create --name kap-browser --scope 'browsers:*' -o json | jq -r .token)" | pt secret create kap-browser --allow api.platinum.dev --header authorization
pt sandbox create --name kap -t kap --secret openai --secret kap-browser --env OPENAI_API_KEY=injected,PT_TOKEN=injected
```

To read it all on your own machine, copy `/data/kap.db` from the box with `pt sandbox cp` and run `bun kap import <file>`.

The key is added to requests outside the box and never stored in it; `injected` is only a placeholder. Anyone with the reader link can read, write pages and ask questions; `pt sandbox unexpose <id> 8080` ends it. To update, delete the template before building it again: an existing name is kept as it is. The image is rebuilt on every push to `main` and runs on any host.

## Is a change better?

`bun bench main my-branch` runs two versions on the same topics and budget, and a blind judge scores both. [How it works](bench/README.md).

## Good to know

- kap reports what people said, not what is true. The weight of a claim is a good sign, not proof: a cheap model judges what kind of source each one is.
- Some sources have no official API and can change or block an IP. [Details](docs/sources.md).
- The budget is checked between steps, so a run can go a few cents over.
- `bun kap cost` shows what the money went to, by job and model.
- `bun kap --help` lists every command, `.env.example` every setting.

[MIT](LICENSE)
