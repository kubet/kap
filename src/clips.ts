import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { isYouTube, link } from "./sources/index.ts";

/** Keeps the few seconds behind a quote as a file, so they play at once and still play when the video is gone or cannot be embedded.
 *  For your own reading on your own machine: on when yt-dlp and ffmpeg are there, off with KAP_CLIPS=0. Until a clip is ready the normal player is used. */
export class Clips {
  private tool = process.env.KAP_YTDLP || Bun.which("yt-dlp");
  private queue: Promise<unknown> = Promise.resolve(); private tried = new Set<string>(); private failed = 0;
  readonly on: boolean;
  constructor(readonly dir: string, local: boolean) { this.on = Boolean(this.tool && Bun.which("ffmpeg") && process.env.KAP_CLIPS !== "0" && (local || process.env.KAP_CLIPS === "1")); }

  /** The file name if the clip is there; otherwise "" and it is made in the background, one at a time. */
  get(id: string, from: number, to: number): string {
    const name = `${id.replace(/\W+/g, "_")}-${from}-${to}.mp4`;
    if (existsSync(join(this.dir, name))) return name;
    if (!this.on || this.tried.has(name) || this.failed >= 4 || to - from > 90 || to <= from) return "";
    this.tried.add(name); this.queue = this.queue.then(() => this.make(id, from, to, name)).catch(() => { this.failed++; });
    return "";
  }
  private async make(id: string, from: number, to: number, name: string) {
    mkdirSync(this.dir, { recursive: true });
    const tmp = join(this.dir, `.${process.pid}-${name}`), url = isYouTube(id) ? `https://www.youtube.com/watch?v=${id}` : link(id, 0);
    const p = Bun.spawn([this.tool!, "-q", "--no-warnings", "--no-playlist", "-f", "b[height<=720]/bv*[height<=720][vcodec^=avc1]+ba[ext=m4a]/b", "--download-sections", `*${from}-${to}`, "--force-keyframes-at-cuts", "--merge-output-format", "mp4", "-o", tmp, "--", url], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
    const stop = setTimeout(() => p.kill(), 90_000), code = await p.exited; clearTimeout(stop);
    if (code || !existsSync(tmp)) { rmSync(tmp, { force: true }); throw new Error("no clip"); }
    renameSync(tmp, join(this.dir, name)); this.failed = 0;
  }
}
