/** Markdown to blocks and back. A block is {type: p|h2|li|quote, runs: [{t, b, i, href}]} or {type: "embed", src, alt}. Whatever is typed survives the round trip. */
const esc = (s) => s.replace(/[\\*[\]]/g, "\\$&");
const TOKEN = /\\([\\*[\]#>!-])|\*\*|\*|\[((?:\\.|[^\\\]])*)\]\((https?:\/\/[^\s)]+)\)/g;
const un = (s) => s.replace(/\\([\\*[\]#>!-])/g, "$1");

export function inlineRuns(text) {
  const out = []; let b = false, i = false, at = 0;
  const add = (t, href) => { const p = out.at(-1); if (!t) return; if (p && p.b === b && p.i === i && p.href === href) p.t += t; else out.push({ t, b, i, href }); };
  for (const m of text.matchAll(TOKEN)) {
    add(text.slice(at, m.index)); at = m.index + m[0].length;
    if (m[1]) add(m[1]); else if (m[0] === "**") b = !b; else if (m[0] === "*") i = !i; else add(un(m[2]), m[3]);
  }
  add(text.slice(at));
  return out;
}

export function parse(md) {
  return md.split("\n").filter((l) => l.trim()).map((l) => {
    const e = l.match(/^!\[((?:\\.|[^\\\]])*)\]\(([^\s)]+)(?:\s+"(side)")?\)\s*$/);
    if (e) return { type: "embed", alt: un(e[1]), src: e[2], ...(e[3] ? { side: true } : {}) };
    const m = l.match(/^(#{1,6}|-|>)\s+(.*)$/);
    return m ? { type: m[1] === "-" ? "li" : m[1] === ">" ? "quote" : "h2", runs: inlineRuns(m[2]) } : { type: "p", runs: inlineRuns(l) };
  });
}

export function write(blocks) {
  let out = "", last = "";
  for (const b of blocks) {
    // Spaces go outside the stars, or Markdown does not see them as bold.
    const text = b.type === "embed" ? "" : b.runs.map(({ t, b: bold, i, href }) => { const [, l, m, r] = t.replace(/\n/g, " ").match(/^(\s*)(.*?)(\s*)$/), s = (bold ? "**" : "") + (i ? "*" : ""); return m ? l + s + (href ? `[${esc(m)}](${href})` : esc(m)) + [...s].reverse().join("") + r : t; }).join("").trim();
    if (b.type !== "embed" && !text) continue;
    const line = b.type === "embed" ? `![${esc(b.alt ?? "")}](${b.src}${b.side ? ' "side"' : ""})` : b.type === "p" ? text.replace(/^(#{1,6}|-|>)(?=\s)/, "\\$1").replace(/^!(?=\\?\[)/, "\\!") : `${{ h2: "##", li: "-", quote: ">" }[b.type]} ${text}`;
    out += (out ? (b.type === "li" && last === "li" ? "\n" : "\n\n") : "") + line; last = b.type;
  }
  return out;
}

/** A link that can be shown in place: a video, or a picture. */
export function embeddable(url) {
  const v = url.match(/^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})(?![\w-])/);
  if (v) { const end = Number(url.match(/[?&]end=(\d+)/)?.[1]) || undefined, t = url.match(/[?&#](?:t|start)=(?:(\d+)h)?(?:(\d+)m)?(\d+)?s?/); return { kind: "video", id: v[1], t: t ? (Number(t[1]) || 0) * 3600 + (Number(t[2]) || 0) * 60 + (Number(t[3]) || 0) : 0, end }; }
  return /^\/files\/[\w.-]+$/.test(url) || /^https:\/\/\S+\.(?:png|jpe?g|gif|webp|avif)(?:\?\S*)?$/i.test(url) ? { kind: "image" } : null;
}
