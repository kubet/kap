import type { Video } from "../youtube.ts";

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
  search(query: string): Promise<Video[]>;
  /** Full plain text, one paragraph per line. */
  read(ref: string): Promise<string>;
  url(ref: string): string;
  /** True if url() shows the text itself, so a link can jump to the quoted words. */
  quotable?: boolean;
};
