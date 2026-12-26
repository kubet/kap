# kap

[![Deploy to Platinum](https://platinum.dev/button.svg)](https://platinum.dev/deploy?repo=kubet/kap)

**Knowledge Acquisition Pipeline.** Give it a topic and a budget. It searches videos, papers, forums and code, reads what is worth the time, and writes a small wiki where every claim links to where it was said.

```sh
git clone https://github.com/kubet/kap && cd kap && bun install
export OPENAI_API_KEY=...
bun kap dig "why sourdough bread fails" --budget 0.30
bun kap open
```

You need [Bun](https://bun.sh) and an OpenAI key. The sources need no keys.

## Let your agent do it

Paste this to any coding agent that can run a shell:

> Clone https://github.com/kubet/kap, read its AGENTS.md, and use it to research "why sourdough bread fails" for up to $0.30.

[`AGENTS.md`](AGENTS.md) is the full guide. Claude Code also picks it up as a [skill](.claude/skills/kap/SKILL.md).

## What you get

> The later seasons of Game of Thrones were written without a clear plan. [Quinn The GM 11:51](https://youtu.be/4COwYiFW5G0?t=711)
>
> **Disputed:** the writers finished the season 6 outline before season 5 aired. [Manufacturing Intellect 14:12](https://youtu.be/SqBsFgeEH-0?t=852)

`kap open` shows it in your browser: one fact per screen, with the proof one click away. Press `/` to ask a question, or write your own pages.

## How it works

1. **Search.** Plans questions and searches the [sources](docs/sources.md) that fit the topic.
2. **Choose.** Weighs popularity, author, length and price. Your budget is the limit.
3. **Read.** Pulls out claims, each with a quote. Code drops any quote that is not in the source.
4. **Cross-check.** Looks for a second source or a contradiction. A company and its press release count as one voice.
5. **Steer.** Finds the gaps and goes again.

## Run it on Platinum

```sh
bun add -g @platinum-dev/cli && pt login     # once
bun kap cloud "why sourdough bread fails"    # sets up your box, digs there, opens the reader
bun kap pull                                 # copies the research to this machine
```

- **It sleeps when idle.** Then it bills only its disk, about $0.11 a month. Opening the link wakes it.
- **Your keys stay out of the box.** Platinum adds them to requests on the way out.
- **Blocked pages still open,** through a residential address and a cloud browser, both billed by use.
- **The link is private, so keep it to yourself.** Anyone who has it can read, write pages and ask questions. `pt sandbox unexpose kap 8080` ends it.

## Good to know

- kap reports what people said, not what is true. How strong a claim looks is a hint, not proof.
- The budget is checked between steps, so a run can go a few cents over. `bun kap cost` shows where the money went.
- Some sources have no official API and can change or block you.
- With `yt-dlp` and `ffmpeg` installed, the reader saves the few seconds you play in `data/files/clips`, for your own use. The video sites' terms may not allow it; `KAP_CLIPS=0` turns it off.
- `bun kap --help` lists every command, and `.env.example` every setting. Want to change kap? See [CONTRIBUTING.md](CONTRIBUTING.md).

[MIT](LICENSE)
