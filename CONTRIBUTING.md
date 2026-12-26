# Contributing

```sh
bun install
bun test && bun check
```

Tests use a fake model and fake sources, so they need no key and no network.

## Add a source

1. Copy `src/sources/wikipedia.ts` and implement `search`, `read` and `url` (the interface is in `types.ts`).
2. Write `guide` carefully: it is what the model reads to decide when your source fits.
3. Add it to `ALL` in `src/sources/index.ts`.
4. Try it: `bun kap from <name> "<query>"`, then `bun kap read <id>`.

## Where things are

| File | Job |
|---|---|
| `src/engine.ts` | The research loop: discover, rate, choose, read, merge, cross-check, steer |
| `src/youtube.ts` | Search, recommendations, stats, captions, proxy rotation |
| `src/sources/` | Every other source, one file each |
| `src/llm.ts` | Model calls, prices, cost tracking |
| `src/wiki.ts` | Pages and citations |
| `src/driver.ts` | Input checks and search for an outside driver: your agent |

## Is a change better?

`bun bench main my-branch` runs two versions on the same topics and budget, and a blind judge scores both. [How it works](bench/README.md).
