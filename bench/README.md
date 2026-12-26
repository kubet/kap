# Is a change to kap actually better?

```sh
bun bench main my-branch                              # two versions
bun bench main main,KAP_MODEL_THINK=gpt-6.1-terra     # one version, two settings
```

Every version gets the same topics and the same budget, at the same time. Then a judge that is never told which version it is reading scores the result:

- **answered**: how much of a fixed list of questions the notes answer. This is the number to raise.
- **supported**: how many sampled claims the transcript fully backs. This must not drop.
- **2+ sources, claims, cost, minutes**: context, not goals. More claims is not better.

The questions in `topics.json` are never shown to kap. Do not tune prompts to them.

Search results and models vary between runs. With three topics, treat a gap under about 10 points as a tie and run it again.

`--skip=3` leaves out the first three topics. `my-branch,budget=0.08` gives that version its own budget, to see whether it does the same work for less.
