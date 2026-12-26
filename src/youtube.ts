import type { Found } from "./sources/found.ts";
import { Innertube, Log } from "youtubei.js";
import { limiter, parseAgeDays, parseClock, parseCount, sleep, type Segment } from "./text.ts";

Log.setLevel(Log.Level.NONE);

export type Video = { id: string; title: string; channel: string; channelId: string; views: number; ageDays: number | null; duration: number; snippet: string };
export type Transcript = { lang: string; auto: boolean; segments: Segment[] } & Found;
export class NoTranscript extends Error {}
/** YouTube is refusing this IP. Retrying makes it worse; the run should pause. */
export class Blocked extends Error {}

const VR = { clientName: "ANDROID_VR", clientVersion: "1.65.10", deviceMake: "Oculus", deviceModel: "Quest 3", androidSdkVersion: 32, osName: "Android", osVersion: "12L", hl: "en", gl: "US" };
const VR_UA = "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip";

export class YouTube {
  private proxies = (process.env.KAP_PROXIES ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  private p = 0;
  private client?: Promise<Innertube>;
  private gate = limiter(4);

  private fetch = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const proxy = this.proxies[this.p];
    return fetch(input as any, { ...init, signal: AbortSignal.timeout(20_000), ...(proxy ? { proxy } : {}) } as any);
  };
  // Pinned to US/English: otherwise "related" fills with whatever is trending near your IP.
  private yt() {
    return (this.client ??= Innertube.create({ retrieve_player: false, lang: "en", location: "US", fetch: this.fetch as any }).catch((e) => { this.client = undefined; throw e; }));
  }

  /** Paces requests, retries transient errors, and moves to the next proxy when blocked. */
  private call<T>(f: () => Promise<T>): Promise<T> {
    return this.gate(async () => {
      let blocks = 0;
      for (let attempt = 0; ; attempt++) {
        await sleep(100 + Math.random() * 250);
        const used = this.p;
        try { return await f(); } catch (e) {
          if (e instanceof NoTranscript) throw e;
          const msg = (e as Error).message ?? "";
          if (e instanceof Blocked || /status code (429|403)/.test(msg)) {
            if (++blocks > this.proxies.length) throw new Blocked(msg);
            // Parallel requests can fail on the same proxy; only the first one rotates.
            if (this.proxies.length && this.p === used) { this.p = (this.p + 1) % this.proxies.length; this.client = undefined; }
            await sleep(2000);
          } else if (attempt >= 2) throw e;
          else await sleep(1000 * 2 ** attempt);
        }
      }
    });
  }

  search(q: string): Promise<Video[]> {
    return this.call(async () => toVideos((await (await this.yt()).search(q, { type: "video" })).results));
  }
  async suggest(q: string): Promise<string[]> {
    return this.call(async () => (await (await this.yt()).getSearchSuggestions(q)).map(String));
  }
  related(id: string): Promise<Video[]> {
    return this.call(async () => toVideos((await (await this.yt()).getInfo(id)).watch_next_feed));
  }
  /** Exact views, likes and channel size. Search results carry only rounded views. */
  stats(id: string): Promise<{ views: number; likes: number | null; subs: number | null }> {
    return this.call(async () => {
      const i: any = await (await this.yt()).getInfo(id), subs = i.secondary_info?.owner?.subscriber_count?.text;
      return { views: i.basic_info?.view_count ?? 0, likes: i.basic_info?.like_count ?? null, subs: subs ? parseCount(subs) || null : null };
    });
  }
  channel(id: string): Promise<Video[]> {
    return this.call(async () => {
      const ch = await (await this.yt()).getChannel(id), tab = await ch.getVideos();
      return toVideos(tab.videos).map((v) => ({ ...v, channel: v.channel || ch.metadata.title || "", channelId: v.channelId || id }));
    });
  }

  async transcript(id: string): Promise<Transcript> {
    try { return await this.call(() => this.direct(id)); } catch (e) {
      if (e instanceof NoTranscript || !Bun.which("yt-dlp")) throw e;
      const t = await this.ytdlp(id);
      if (t) return t;
      throw e;
    }
  }

  private async direct(id: string): Promise<Transcript> {
    const visitorData = (await this.yt()).session.context.client.visitorData;
    const r = await this.fetch("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": VR_UA, "x-youtube-client-name": "28", "x-youtube-client-version": VR.clientVersion, "x-goog-visitor-id": visitorData ?? "" },
      body: JSON.stringify({ videoId: id, contentCheckOk: true, racyCheckOk: true, context: { client: { ...VR, visitorData } } }),
    });
    if (!r.ok) throw new Error(`player failed with status code ${r.status}`);
    const j: any = await r.json(), ps = j.playabilityStatus ?? {};
    if (/not a bot/i.test(ps.reason ?? "")) throw new Blocked(ps.reason);
    const track = pickTrack(j.captions?.playerCaptionsTracklistRenderer);
    if (!track) throw new NoTranscript(ps.status === "OK" ? "no captions" : `${ps.status}: ${ps.reason ?? ""}`);
    const u = new URL(track.baseUrl);
    u.searchParams.set("fmt", "json3");
    const c = await this.fetch(u);
    if (!c.ok) throw new Error(`captions failed with status code ${c.status}`);
    const body = await c.text();
    if (!body) throw new Error("captions came back empty");
    const segments = parseJson3(JSON.parse(body));
    if (!segments.length) throw new NoTranscript("captions have no text");
    return { lang: track.languageCode, auto: track.kind === "asr", segments };
  }

  /** Slow (~10s) but maintained by many people, so it covers us when YouTube changes something. */
  private async ytdlp(id: string): Promise<Transcript | null> {
    const proxy = this.proxies[this.p];
    const p = Bun.spawn(["yt-dlp", "-J", "--skip-download", "--no-warnings", ...(proxy ? ["--proxy", proxy] : []), "--", id], { stdout: "pipe", stderr: "ignore", timeout: 60_000 });
    const out = await new Response(p.stdout).text();
    if ((await p.exited) !== 0) return null;
    const j = JSON.parse(out);
    for (const [set, auto] of [[j.subtitles, false], [j.automatic_captions, true]] as const) {
      const lang = Object.keys(set ?? {}).find((k) => /^en/.test(k)) ?? (auto ? undefined : Object.keys(set ?? {}).find((k) => k !== "live_chat"));
      const url = lang && set[lang].find((f: any) => f.ext === "json3")?.url;
      if (!url) continue;
      const r = await this.fetch(url);
      const segments = r.ok ? parseJson3(await r.json()) : [];
      if (segments.length) return { lang: lang!, auto, segments };
    }
    return null;
  }
}

/** English first (human, then auto), then the video's own default track. tracks[0] is alphabetical, i.e. often Arabic. */
export function pickTrack(r: any): any {
  const tracks: any[] = r?.captionTracks ?? [];
  const en = tracks.filter((t) => /^en\b/.test(t.languageCode));
  const audio = r?.audioTracks?.[r?.defaultAudioTrackIndex ?? 0];
  return en.find((t) => t.kind !== "asr") ?? en[0] ?? tracks[audio?.defaultCaptionTrackIndex ?? -1] ?? tracks.find((t) => t.kind === "asr") ?? tracks[0];
}

export function parseJson3(j: any): Segment[] {
  return (j.events ?? []).filter((e: any) => e.segs && !e.aAppend)
    .map((e: any) => ({ t: Math.floor((e.tStartMs ?? 0) / 1000), text: e.segs.map((s: any) => s.utf8 ?? "").join("").replace(/\s+/g, " ").trim() }))
    .filter((s: Segment) => s.text);
}

/** YouTube serves two shapes for the same thing: classic Video nodes and newer LockupViews. */
export function toVideos(nodes: any): Video[] {
  const out: Video[] = [];
  for (const n of nodes ?? []) {
    if (n.type === "Video") {
      out.push({
        id: n.video_id, title: n.title?.text ?? "", channel: n.author?.name ?? "", channelId: n.author?.id ?? "",
        views: parseCount(n.view_count?.text), ageDays: parseAgeDays(n.published?.text), duration: n.duration?.seconds || 0,
        snippet: (n.snippets ?? []).map((s: any) => s.text?.text ?? "").join(" "),
      });
    } else if (n.type === "LockupView" && (!n.content_type || n.content_type === "VIDEO")) {
      const parts: string[] = (n.metadata?.metadata?.metadata_rows ?? []).flatMap((r: any) => r.metadata_parts ?? []).map((p: any) => p.text?.text ?? "").filter(Boolean);
      const age = parts.find((p) => /\bago$/.test(p)), views = parts.find((p) => p !== age && /^[\d.,]+\s*[KMB]?(\s*views?)?$/i.test(p));
      const badges = (n.content_image?.overlays ?? []).flatMap((o: any) => o.badges ?? []).map((b: any) => b.text);
      out.push({
        id: n.content_id, title: n.metadata?.title?.text ?? "", channel: parts.find((p) => p !== age && p !== views) ?? "",
        channelId: n.metadata?.image?.renderer_context?.command_context?.on_tap?.payload?.browseId ?? "",
        views: parseCount(views), ageDays: parseAgeDays(age), duration: parseClock(badges.find((b: any) => /^[\d:]+$/.test(b))), snippet: "",
      });
    }
  }
  return out.filter((v) => v.id && v.title);
}
