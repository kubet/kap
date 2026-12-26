import type { Segment } from "../text.ts";
import type { Video } from "../youtube.ts";

export type Hit = { url: string; title: string; about: string };
/** Web search costs a cent, so it is handed in by whoever pays for it. */
export type Context = { web(task: string, domains?: string[]): Promise<Hit[]> };

/** One file per source. To add your own: implement this, then list it in index.ts. */
export type WebSource = {
  /** Used in plans and probes, e.g. "hackernews". */
  name: string;
  /** Short id prefix, e.g. "hn" for "hn:123". Must be unique and never change: ids are stored. */
  prefix: string;
  label: string;
  /** What `views` counts here ("points", "stars"). Leave out if the source has no popularity number. */
  unit?: string;
  /** Tells the model when this source fits and what a query looks like. */
  guide: string;
  search(query: string, ctx: Context): Promise<Video[]>;
  /** Full plain text, one paragraph per line, or timed lines if it is spoken. */
  read(ref: string): Promise<string | Segment[]>;
  url(ref: string): string;
  /** True if every search costs extra. Such a source is only for what the free ones leave open, one search per round. */
  paid?: boolean;
  /** True if url() shows the text itself, so a link can jump to the quoted words. */
  quotable?: boolean;
  /** True if it can be played, so quotes carry a time. */
  video?: boolean;
  /** False if something this source cannot do without is missing. */
  needs?: () => boolean;
};
