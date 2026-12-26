<p align="center"><img src="assets/kap.svg" alt="KAP: Knowledge Acquisition Pipeline" width="100%"></p>

**kap** (Knowledge Acquisition Pipeline) turns one seed into a small wiki where every sentence links to where it was said. It digs through YouTube the way a curious person does: search, open what people actually watch, follow the recommendations, compare what different people say.

```sh
git clone https://github.com/kubet/kap && cd kap && bun install
export OPENAI_API_KEY=...
bun kap dig "why sourdough bread fails" --budget 0.30
```

You need [Bun](https://bun.sh) and an OpenAI key. YouTube needs no key.

## What you get

Claims with sources, and the disagreements between them. From a real run:

> The later seasons of Game of Thrones were written without a clear plan. [Quinn The GM 11:51](https://youtu.be/4COwYiFW5G0?t=711)
>
> **Disputed:** the writers finished the season 6 outline before season 5 aired. [Manufacturing Intellect 14:12](https://youtu.be/SqBsFgeEH-0?t=852)

## How it digs

1. **Search.** Plans questions, then searches YouTube and any other source that fits the topic.
2. **Fan out.** Opens YouTube's recommendations on promising videos, then looks again.
3. **Choose.** A model weighs views, likes, channel size, length and price, and sets its own bar for what is worth reading. Your budget is the limit.
4. **Read.** Pulls out claims, each with a quote. Code drops any quote that is not in the transcript.
5. **Cross-check.** Compares claims with everything else it has read, looking for a second source or a contradiction.
6. **Steer.** Finds the gaps and goes again.

Repeats become evidence on an existing claim, not more text, so the wiki stays small.

## Let Claude drive

Open [Claude Code](https://claude.com/claude-code) in this folder and ask:

> use kap to research dark fantasy game stories and fantasy TV storytelling

Claude plans the tasks and steers each round; the cheaper models do the reading. The instructions it follows are in [`SKILL.md`](.claude/skills/kap/SKILL.md).

## Sources

YouTube is the main one. When they fit: Hacker News, Wikipedia, arXiv, GitHub, Stack Exchange, Project Gutenberg. Each is [one small file](src/sources), and [adding yours](CONTRIBUTING.md) takes three functions.

## Deploy on Platinum

```sh
pt template build kap --image ghcr.io/kubet/kap:0.1.0 --wait
printf 'Bearer %s' "$OPENAI_API_KEY" | pt secret create openai --allow api.openai.com --header authorization
pt sandbox create --name kap -t kap                  # prints the sandbox id
pt secret bind openai --sandbox <id> --env-name OPENAI_API_KEY
pt sandbox exec <id> 'nohup kap dig "why sourdough bread fails" --budget 0.30 > /data/log 2>&1 &'
pt sandbox exec <id> 'tail -5 /data/log'             # a dig takes a few minutes
pt sandbox exec <id> 'tar czf /tmp/wiki.tgz -C /data wiki' && pt sandbox cp <id>:/tmp/wiki.tgz .
```

The key is added to requests outside the box and never stored in it. The image is rebuilt on every push to `main` and runs on any host.

## Good to know

- kap reports what people said, not what is true.
- It uses YouTube's unofficial endpoints, which can change or block an IP. `KAP_PROXIES` takes a list of proxies.
- The budget is checked between steps, so a run can go a few cents over.
- `bun kap --help` lists every command, `.env.example` every setting.

[MIT](LICENSE)
