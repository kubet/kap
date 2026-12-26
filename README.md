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

<img src="assets/reader.jpg" alt="A wall of posters, one per topic, each with its own colors and a painting or photo that fits" width="100%">

<sub>Pictures: [William George James](https://commons.wikimedia.org/wiki/File:Mixing_Sourdough_starter_into_the_flour.jpg) and [Petar Milošević](https://commons.wikimedia.org/wiki/File:Human_running_gait_-_terminal_swing_to_heel_strike_%28runner_with_Asics_Metaspeed_Edge_Paris_-_2024_Ljubljana_Marathon%29.jpg), CC BY-SA 4.0; Luis Meléndez, Cleveland Museum of Art, public domain.</sub>

`kap open` starts a small reader on your machine.

- **One fact per screen.** Space for the next. Each one fills the drop, and a full drop means you are done.
- **The proof is one click away.** The exact seconds of video play, or the page opens at the quote. The fuller the small drop, the more you can rely on the sentence.
- **Pictures that show something.** Video frames and figures from pages, kept only when a model has looked and they show what the text says.
- **Not every source counts the same.** Each claim is weighed by who says it, whether they sell it, how old it is for a topic that moves this fast, and how many independent voices agree. A company, its founders and its press release are one voice.
- **Ask.** Press `/`, type a question, hit enter: a short answer from what kap has read with the moments that prove it, ready to play, or a plain "not read yet".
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

Video, papers, PDFs, encyclopedias, forums, code and old books, read by kap itself. It also follows the links inside what it reads. Paid web search only fills gaps, at most once per round (`KAP_WEB_SEARCH=0` turns it off). The model uses only what fits the topic. [The full list and the libraries behind it](docs/sources.md). Each source is [one small file](src/sources), and [adding yours](CONTRIBUTING.md) takes three functions.

## Run it on Platinum

```sh
bun add -g @platinum-dev/cli && pt login     # once
bun kap cloud "why sourdough bread fails"    # sets up your box, digs there, opens the reader
bun kap pull                                 # copies the research to this machine
```

There is nothing else to set up. Run `bun kap cloud` again to open the reader or update the box to your version.

- **Idle costs almost nothing.** The box sleeps after 10 quiet minutes and then bills only its disk, about $0.11 a month. Opening the link wakes it.
- **Your keys stay out of the box.** Platinum adds them to requests on the way out.
- **Blocked pages still open.** Sources see a residential address (`KAP_COUNTRY=de` picks another country when the box is made), and a cloud browser opens TikTok and pages that are empty without one. Both are billed by use.
- **The link is private.** Anyone who has it can read, write pages and ask questions. `pt sandbox unexpose kap 8080` ends it.

The image `ghcr.io/kubet/kap` is rebuilt on every push to `main` and runs on any host.

## Is a change better?

`bun bench main my-branch` runs two versions on the same topics and budget, and a blind judge scores both. [How it works](bench/README.md).

## Good to know

- kap reports what people said, not what is true. The weight of a claim is a good sign, not proof: a cheap model judges what kind of source each one is.
- Some sources have no official API and can change or block an IP. [Details](docs/sources.md).
- The budget is checked between steps, so a run can go a few cents over.
- With `yt-dlp` and `ffmpeg` installed, the reader saves the few seconds you may play as small files in `data/files/clips`, for your own use; the terms of the video sites may not allow it. `KAP_CLIPS=0` turns it off and plays from the site.
- `bun kap cost` shows what the money went to, by job and model.
- `bun kap --help` lists every command, `.env.example` every setting.

[MIT](LICENSE)
