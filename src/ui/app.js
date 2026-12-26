import { SCHEMES } from "./colors.js";
import { makeDrop } from "./drop.js";
import { makeEditor } from "./editor.js";
import { write } from "./md.js";
import { own } from "./net.js";

const $ = (s) => document.querySelector(s), app = $("#app");
/** Everything shown was written by strangers or models, so it only ever enters the page as text. */
const el = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (v != null && v !== false) k.startsWith("on") ? n.addEventListener(k.slice(2), v) : n.setAttribute(k, v);
  n.append(...kids.flat(Infinity).filter((x) => x != null && x !== false));
  return n;
};
const svg = (cls, box, ...paths) => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", box); s.setAttribute("class", cls); s.setAttribute("aria-hidden", "true");
  for (const d of paths) { const p = document.createElementNS(s.namespaceURI, "path"); p.setAttribute("d", d); s.append(p); }
  return s;
};
const drop = (full) => svg(full ? "drop full" : "drop", "0 0 12 16", "M6 1.2C7.4 5 10.8 7 10.8 10.4A4.8 4.8 0 0 1 1.2 10.4C1.2 7 4.6 5 6 1.2Z");
const LOGO = ["M0 0h40v118l54 -58h50l-62 64l66 82h-49l-44 -57l-15 16v41h-40z", "M144 140a66 66 0 1 0 132 0a66 66 0 1 0 -132 0ZM182 140a28 28 0 1 0 56 0a28 28 0 1 0 -56 0Z", "M242 74h40v132h-40z",
  "M308 140a66 66 0 1 0 132 0a66 66 0 1 0 -132 0ZM346 140a28 28 0 1 0 56 0a28 28 0 1 0 -56 0Z", "M302 74h40v150c0 16 -14 22 -20 38c-6 -16 -20 -22 -20 -38z", "M322 267C327 281 337 287 337 298A15 15 0 0 1 307 298C307 287 317 281 322 267Z"];
const logo = () => svg("logo", "0 0 440 314", ...LOGO);
let build = "", stale = false; // stale: kap was updated since this page was opened
const get = async (p) => { const r = await fetch(own(p), { signal: AbortSignal.timeout(20000) }), b = r.headers.get("x-kap-build") ?? build; stale ||= build !== "" && b !== build; build ||= b; if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? "kap is not answering"); return r.json(); };
const send = async (method, p, body, more = {}) => {
  const raw = body instanceof Blob, r = await fetch(own(p), { method, headers: { "x-kap": "1", ...(raw ? {} : { "content-type": "application/json" }) }, body: raw ? body : JSON.stringify(body ?? {}), ...more }), v = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(v.error ?? "kap is not answering"), { status: r.status });
  return v;
};
const plural = (n, w) => `${n.toLocaleString("en")} ${w}${n === 1 ? "" : "s"}`;

function inline(text) {
  return text.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/).map((s) => (s.startsWith("**") && s.length > 4 ? el("strong", {}, s.slice(2, -2)) : s.length > 2 && s.startsWith("*") && s.endsWith("*") ? el("em", {}, s.slice(1, -1)) : s));
}

/** Gives a part of the page its colors. `--deep` is the ground dark enough to write with on paper. */
const paint = (n, i) => {
  const c = SCHEMES[i % SCHEMES.length], of = (v) => `oklch(${v})`;
  for (const [k, v] of Object.entries({ "--h": c.h, "--ground": of(c.ground), "--fg": of(c.ink), "--two": of(c.two), "--deep": of(c.pale ? c.two : c.ground) })) n.style.setProperty(k, v);
  return { ink: of(c.ink), hot: of(c.hot), two: of(c.two), ground: of(c.ground) };
};

let stage; // the left side of the open book: a drop, or the video or passage behind a sentence

/** The people behind a paragraph. Opening one puts the moment itself on the left side. */
function source(p, c) {
  const b = el("button", { class: "src", title: p.quote, onclick: () => stage.show(p, c, b) },
    el("span", {}, el("b", {}, p.by || p.from), el("small", {}, p.at || p.from)));
  return b;
}

/** A plain frame of the video. kap looked at it and found that it shows what the text says. */
function frame(id, n) {
  const at = (size) => `https://i.ytimg.com/vi/${encodeURIComponent(id)}/${size}${n}.jpg`, img = el("img", { src: at("maxres"), alt: "", loading: "lazy" });
  img.addEventListener("error", () => { img.src = at("hq"); }, { once: true });
  return img;
}

/** The drop beside a sentence is as full as the sentence is reliable: as its least reliable claim. */
let drops = 0;
const level = (w) => {
  const id = `f${++drops}`, d = "M6 1.2C7.4 5 10.8 7 10.8 10.4A4.8 4.8 0 0 1 1.2 10.4C1.2 7 4.6 5 6 1.2Z", y = 15.2 - 14 * Math.max(0, Math.min(1, w)), n = (tag, at, ...kids) => { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); e.append(...kids); return e; };
  return n("svg", { class: "drop", viewBox: "0 0 12 16", "aria-hidden": "true" }, n("clipPath", { id }, n("rect", { x: 0, y, width: 12, height: 16 - y })), n("path", { d, fill: "currentColor", stroke: "none", "clip-path": `url(#${id})` }), n("path", { d }));
};
const least = (cs) => cs.reduce((a, b) => (b.weight < a.weight ? b : a));
const solid = (cs) => { const c = least(cs), torn = cs.some((x) => x.disputed); return el("span", { class: "mark", title: c.why }, level(c.weight), torn && el("i", {}, "disputed")); };
/** The same in words, for the one fact on screen. */
const NAMES = { strong: "Strong", fair: "Fair", thin: "Thin" };
const why = (cs) => { if (!cs.length) return null; const c = least(cs); return el("p", { class: "why" }, level(c.weight), el("b", {}, NAMES[c.level]), c.why.replaceAll(" \u00b7 ", ", ")); };

/** Only the seconds that matter: from just before the words until they have been said. */
const endOf = (p) => p.play.t + Math.round(Math.max(14, p.quote.split(/\s+/).length / 2.4 + 6));
/** Asks for the saved clip. Asking also makes kap save it, so that it is there the next time. */
const clipOf = (p) => send("POST", "/api/clip", { id: p.play.id, from: Math.max(0, p.play.t - 2), to: endOf(p) }).then((r) => r.url, () => "");
const embed = (p, clip) => {
  const from = Math.max(0, p.play.t - 2), f = el("iframe", { src: p.play.at === "tiktok" ? `https://www.tiktok.com/player/v1/${p.play.id.match(/\d+$/)?.[0]}?autoplay=1&rel=0` : `https://www.youtube-nocookie.com/embed/${encodeURIComponent(p.play.id)}?start=${from}${clip ? `&end=${endOf(p)}` : ""}&autoplay=1&rel=0&playsinline=1`, title: p.title || p.by, allow: "autoplay; encrypted-media; fullscreen; picture-in-picture" });
  if (p.play.at === "tiktok" && from) { const hear = (e) => { if (e.source === f.contentWindow && e.data?.type === "onPlayerReady") { removeEventListener("message", hear); f.contentWindow.postMessage({ type: "seekTo", value: from, "x-tiktok-player": true }, "https://www.tiktok.com"); } }; addEventListener("message", hear); }
  return f;
};
/** The moment itself: the saved clip if there is one, otherwise the normal player at the right second. */
const player = (p, clip) => {
  const box = el("div", { class: `player ${p.play.at}` });
  if (!clip) { box.append(embed(p)); return box; }
  clipOf(p).then((url) => {
    if (!url) return box.append(embed(p, true));
    const v = el("video", { src: own(url), autoplay: "", controls: "", playsinline: "", title: p.title || p.by });
    v.addEventListener("error", () => v.replaceWith(embed(p, true)), { once: true }); box.append(v);
  });
  return box;
};
/** A picture from a page, with whose it is. */
const plate = (src, credit, page, x = 50, y = 50) => el("a", { class: "plate", href: page, target: "_blank", rel: "noreferrer", title: credit }, (() => { const i = el("img", { src, alt: credit, referrerpolicy: "no-referrer" }); i.style.objectPosition = `${x}% ${y}%`; i.addEventListener("error", () => i.closest(".plate")?.remove(), { once: true }); return i; })());

/** The original moment, in the words of whoever said it. */
function moment(c, n) {
  const p = c?.proof[0]; if (!p) return [];
  if (n && !p.play) return p.pics[n - 1] ? el("figure", { class: "scene" }, plate(p.pics[n - 1], `${p.title}, ${p.by}`, p.url), el("figcaption", {}, p.by)) : [];
  const said = el("span", {}, el("q", {}, p.quote), el("small", {}, [p.by, p.at || p.from].filter(Boolean).join(" ")));
  if (!p.play || !n || p.play.at !== "youtube") { const b = el("button", { class: "scene flat", onclick: () => stage.show(p, c, b) }, said); return b; }
  // A picture plays where it is, so the page keeps its place.
  const still = el("button", { class: "still", "aria-label": `Play the moment: ${p.quote}`, onclick: () => { stage.close(); still.replaceWith(player(p, true)); } }, frame(p.play.id, n));
  return el("div", { class: "scene" }, still, said);
}

function agreed(t) {
  const cs = t.claims.filter((c) => c.support > 1 && c.level === "strong" && !c.disputed).slice(0, 6);
  return cs.length ? [el("h2", { class: "part" }, "What several sources agree on"), el("div", { class: "agreed" }, cs.map((c) => el("div", { class: "fact", onpointerenter: () => stage.light([c.id]), onpointerleave: () => stage.light([]) },
    el("b", { title: `${c.support} independent sources` }, c.support), el("div", {}, el("p", {}, c.text), el("div", { class: "srcs" }, c.proof.slice(0, 4).map((p) => source(p, c)))))))] : [];
}

function para(tag, text, claims, quiet) {
  const ids = [...text.matchAll(/\[c(\d+)\]/g)].map((m) => claims.get(Number(m[1]))).filter(Boolean), out = el("p", { class: "text" }), seen = new Map();
  for (const part of text.split(/((?:\s*\[c\d+\])+)/)) {
    const cs = [...part.matchAll(/\[c(\d+)\]/g)].map((m) => claims.get(Number(m[1]))).filter(Boolean);
    if (!cs.length) { out.append(...inline(part)); continue; }
    out.append(solid(cs));
  }
  for (const depth of [0, 1]) for (const c of ids) { const p = c.proof[depth]; if (p && ![...seen.values()].some(([q]) => q.by === p.by && q.at === p.at)) seen.set(p.url, [p, c]); }
  const all = [...seen.values()], tiles = el("div", { class: "srcs" }, all.slice(0, 3).map(([p, c]) => source(p, c)));
  if (all.length > 3) { const more = el("button", { class: "rest", onclick: () => more.replaceWith(...all.slice(3).map(([p, c]) => source(p, c))) }, `+${all.length - 3}`); tiles.append(more); }
  const still = document.body.classList.contains("one"); // one at a time: the drop already shows this fact
  if (still && !quiet) tiles.append(why(ids) ?? "");
  return el("div", { class: `para ${tag}`, onpointerenter: () => still || stage.light(ids.map((c) => c.id)), onpointerleave: () => still || stage.light([]) }, out, !quiet && tiles);
}

const prose = (md, claims) => md.split(/\n+/).map((l) => l.trim()).filter(Boolean).map((l, i) => {
  const show = l.match(/^!c(\d+)(?:@(\d+))?$/), gap = l.match(/^_Not covered: (.*)_$/);
  if (show) return moment(claims.get(Number(show[1])), show[2]);
  if (gap) return el("p", { class: "gap" }, el("b", {}, "Still not known"), gap[1]);
  if (!i && !/^[#*-]/.test(l)) return para("lead", l, claims);
  const h = l.match(/^#{1,6}\s+(.*)/), b = l.match(/^(?:[-*]|\d+\.)\s+(.*)/);
  return h ? el("h2", {}, ...inline(h[1].replace(/\s*\[c\d+\]/g, ""))) : para(b ? "li" : "p", b ? b[1] : l, claims);
});

function clash(t, claims, only) {
  const left = t.conflicts.map((k) => [claims.get(k.a), claims.get(k.b)]).filter(([a, b]) => a && b && (!only || a.q === only || b.q === only)), out = [];
  const say = (c, cls) => el("div", { class: `say ${cls}`, onpointerenter: () => stage.light([c.id]), onpointerleave: () => stage.light([]) }, el("p", {}, c.text), el("div", { class: "srcs" }, c.proof.slice(0, 2).map((p) => source(p, c))));
  while (left.length) { // a claim disputed by several others is shown once, facing all of them
    const n = Map.groupBy(left.flat(), (c) => c), hub = [...n].sort((a, b) => b[1].length - a[1].length)[0][0], hit = left.filter((p) => p.includes(hub));
    out.push(el("div", { class: "clash" }, say(hub, "one"), hit.map((p) => say(p.find((c) => c !== hub), "other"))));
    for (const p of hit) left.splice(left.indexOf(p), 1);
  }
  return out.length ? [el("h2", { class: "part" }, "Where they disagree"), out] : [];
}

const store = { get: (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } }; // private windows may refuse
const idsIn = (s) => [...s.matchAll(/\[c(\d+)\]/g)].map((m) => Number(m[1]));
const place = (t, q) => `kap ${t.run.id}/${q?.id ?? ""}`;

/** The same page as single facts, so there is only ever one thing to look at. */
function cardsOf(t, q, claims) {
  const out = []; let head = "", gap = "";
  for (const l of (q ? q.body : t.index).split(/\n+/).map((x) => x.trim()).filter(Boolean)) {
    const h = l.match(/^#{1,6}\s+(.*)/), show = l.match(/^!c(\d+)(?:@(\d+))?$/), g = l.match(/^_Not covered: (.*)_$/);
    if (h) head = h[1].replace(/\s*\[c\d+\]/g, ""); else if (g) gap = g[1]; else if (show) { if (out.length) Object.assign(out.at(-1), { show: claims.get(Number(show[1])), pic: show[2] }); }
    else out.push({ title: head, text: l.replace(/^(?:[-*]|\d+\.)\s+/, ""), ids: idsIn(l) });
  }
  const told = new Set(out.flatMap((c) => c.ids));
  if (!q) for (const c of t.claims.filter((c) => c.support > 1 && c.level === "strong" && !c.disputed && !told.has(c.id)).slice(0, 2)) out.push({ title: `${c.support} sources agree`, text: `${c.text} [c${c.id}]`, ids: [c.id] });
  const k = t.conflicts.find((k) => { const [a, b] = [claims.get(k.a), claims.get(k.b)]; return a && b && (!q || a.q === q.id || b.q === q.id); });
  if (k) out.push({ title: "Here they disagree", pair: [claims.get(k.a), claims.get(k.b)], ids: [k.a, k.b] });
  return { cards: out, gap };
}

function deck(t, q, claims, { cards, gap }, next) {
  const key = place(t, q), was = store.get(key), words = cards.map((c) => (c.title + (c.text ?? "") + (c.pair ?? []).map((p) => p.text).join(" ")).split(/\s+/).length);
  let i = Math.min(was?.at ?? 0, cards.length), top = Math.max(was?.top ?? 0, i); // top: how far you have been
  const spot = el("div", { class: "spot", "aria-live": "polite" }), bar = el("div", { class: "steps" });
  const left = () => { const n = words.slice(i).reduce((a, b) => a + b, 0); return i >= cards.length ? `All ${cards.length} read` : `${i + 1} of ${cards.length}, ${n > 260 ? `about ${Math.round(n / 200)} min left` : "under a minute left"}`; };
  const face = (c) => (c.pair ? [el("h2", {}, c.title), c.pair.map((p, n) => [n ? el("small", { class: "but" }, "but") : null, el("p", { class: "side" }, p.text), el("div", { class: "srcs" }, p.proof.slice(0, 1).map((s) => source(s, p)))])]
    : [c.title && el("h2", {}, c.title), para(c.title ? "p" : "lead", c.text, claims), c.show && !c.pic && moment(c.show)]);
  const last = () => [el("h2", {}, "That is the whole drop."), gap && el("p", { class: "gap" }, el("b", {}, "Still not known"), gap), q ? next && el("a", { class: "next", href: `#/${t.run.id}/${next.id}` }, el("small", {}, "Next question"), next.text) : [el("p", { class: "gap" }, "Pick what to open next."), toc(t)]];
  const show = (dir) => {
    stage.close(); top = Math.max(top, i); store.set(key, { at: i, top, done: was?.done || top >= cards.length });
    const c = cards[i];
    spot.replaceChildren(el("div", { class: `card ${dir > 0 ? "up" : dir < 0 ? "down" : ""}` }, c ? face(c) : last()));
    bar.replaceChildren(el("button", { class: "back", disabled: i === 0 ? "" : null, onclick: () => go(-1) }, "Back"), c ? el("button", { class: "go", onclick: () => go(1) }, i === cards.length - 1 ? "Finish" : "Next", el("kbd", {}, "space")) : el("button", { class: "back", onclick: () => { i = 0; show(-1); } }, "Start over"));
    const p = c?.show?.proof[0], cover = t.run.cover;
    stage.wear(c?.pic && p ? (p.play ? el("button", { class: "plate still", "aria-label": `Play the moment: ${p.quote}`, onclick: () => stage.show(p, c.show) }, frame(p.play.id, c.pic)) : p.pics[c.pic - 1] ? plate(p.pics[c.pic - 1], `${p.title}, ${p.by}`, p.url) : null) : !i && cover && !q ? plate(cover.url, cover.credit, cover.page, cover.x, cover.y) : null);
    for (const x of [c, cards[i + 1]]) if (x?.show?.proof[0]?.play) clipOf(x.show.proof[0]); // have the clip ready before it is wanted
    stage.fill(cards.slice(0, Math.max(top, i + 1)).flatMap((x) => x.ids), c?.ids ?? []); stage.say(left());
  };
  const go = (d) => { const n = Math.max(0, Math.min(cards.length, i + d)); if (n !== i) { i = n; show(d); if (innerWidth <= 860) spot.scrollIntoView({ block: "nearest" }); } };
  let x0 = null, y0 = 0;
  const node = el("div", { class: "deck", ontouchstart: (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, ontouchend: (e) => { const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 55 && Math.abs(dx) > 2 * Math.abs(e.changedTouches[0].clientY - y0)) go(dx < 0 ? 1 : -1); } }, spot, bar);
  return { node, go, left, start: () => show(0) };
}

const toc = (t) => el("nav", { class: "toc", "aria-label": "Questions" }, t.questions.filter((x) => x.status !== "dead").map((x) => el("a", { href: `#/${t.run.id}/${x.id}` }, x.text, !x.body ? el("small", {}, "not answered yet") : store.get(place(t, x))?.done && el("small", {}, drop(true), "read"))));

const seek = () => el("button", { class: "seek", onclick: openFind }, "Search", el("kbd", {}, "/"));

function makeStage(t, order, claims, resting) {
  const canvas = el("canvas", { "aria-hidden": "true" }), said = el("div", { class: "said" }), body = el("div", { class: "hold" }, canvas), rest = `${plural(t.run.claims, "claim")} from ${plural(t.run.sources, "source")}`;
  const node = el("aside", { class: "stage" }, el("header", {}, el("a", { href: "#/", "aria-label": "All research" }, logo()), seek()), body, said), { ink, hot } = paint(node, t.run.color);
  const caption = (id) => { const c = claims.get(id); said.replaceChildren(...(c ? [el("p", {}, c.text), el("small", {}, `${c.proof[0]?.by ?? ""} ${c.proof[0]?.at ?? ""}`)] : [el("small", {}, resting?.() ?? rest)])); };
  let opened = null, face = canvas;
  /** What the left side shows when nothing is playing: the drop, or a picture. */
  const wear = (n) => { face = n ?? canvas; node.classList.toggle("pictured", !!n); body.replaceChildren(face); };
  const close = () => { opened?.classList.remove("on"); opened = null; node.classList.remove("playing"); body.replaceChildren(face); caption(null); };
  const show = (p, c, from) => {
    if (from && from === opened) return close();
    close(); opened = from ?? null; from?.classList.add("on"); node.classList.add("playing");
    let play = p.play && player(p, true);
    body.replaceChildren(el("div", { class: "moment" }, play, el("blockquote", {}, `\u201c${p.quote}\u201d`), el("p", {}, [p.by, p.title, p.reach || (!p.play && p.from)].filter(Boolean).join(", ")),
      el("div", { class: "acts" }, el("a", { href: p.url, target: "_blank", rel: "noreferrer" }, p.play ? "Open the video" : "Open the page"), p.play && el("button", { onclick: (e) => { const on = player(p, false); play.replaceWith(on); play = on; e.target.remove(); } }, "Keep watching"), el("button", { onclick: (e) => keep(e.target, c, p) }, "Add to my page"), el("button", { onclick: close }, "Close"))));
    said.replaceChildren();
  };
  let d; const ready = makeDrop(canvas, order, { ink, hot, onpoint: caption, onpick: (id) => { const c = claims.get(id); if (c?.proof[0]) show(c.proof[0], c); } }).then((x) => (d = x));
  caption(null);
  return { node, show, close, ready, wear, light: (ids) => d?.light(ids), fill: (ids, now) => ready.then(() => d.fill(ids, now)), say: (text) => said.replaceChildren(el("small", {}, text)), busy: () => node.classList.contains("playing") };
}

/** A claim as it lands on a page: the sentence with its source, and the moment itself when it is a video. */
const pulled = (text, p) => [{ type: "p", runs: [{ t: `${text} ` }, { t: [p.by, p.at].filter(Boolean).join(" ") || "source", href: p.url }] }, ...(p.at ? [{ type: "embed", src: `${p.url}${p.play ? `&end=${endOf(p)}` : ""}`, alt: p.title }] : [])];
/** Goes to the page you wrote on last. */
async function keep(button, c, p) {
  try {
    const n = (await get("/api/notes"))[0] ?? (await send("POST", "/api/notes"));
    await send("PUT", `/api/note/${n.id}`, { title: n.title, rev: n.rev, body: [n.body, write(pulled(c.text, p))].filter(Boolean).join("\n\n") });
    button.replaceWith(el("a", { href: `#/n/${n.id}` }, `Added to ${n.title || "Untitled"}`));
  } catch (e) { button.textContent = `Not added: ${e.message}`; }
}
const plain = (md) => md.replace(/^!\[.*$/gm, "").replace(/\[(?:\\.|[^\\\]])*\]\(\S+?\)/g, "").replace(/^(?:#+|-|>)\s/gm, "").replace(/[\\*[\]]/g, "").trim();
const asText = (n) => plain(n.body).split(/\n+/).filter(Boolean).map((text, id) => ({ id, text }));
const newPage = async () => { location.hash = `#/n/${(await send("POST", "/api/notes")).id}`; };

/** Your page on the right; on the left a drop of your own words, and everything kap read, one search away. */
function desk(n) {
  let rev = n.rev, saved = n.title + "\0" + n.body, timer, busy = null, d;
  const canvas = el("canvas", { "aria-hidden": "true" }), body = el("div", { class: "hold" }, canvas), state = el("span", { class: "state", role: "status" }, "Saved");
  const ask = el("input", { type: "search", placeholder: "Pull in something it read", "aria-label": "Search everything kap read", autocomplete: "off", spellcheck: "false" });
  const node = el("aside", { class: "stage desk" }, el("header", {}, el("a", { href: "#/", "aria-label": "Everything" }, logo()), state), body, ask), { ink, hot } = paint(node, 0);
  const title = el("textarea", { class: "title", rows: 1, placeholder: "Untitled", "aria-label": "Title", maxlength: 300 }); title.value = n.title;
  const save = async (last = false) => {
    clearTimeout(timer);
    if (busy) { await busy; }
    const now = { title: title.value.replace(/\s+/g, " ").trim(), body: ed.text(), rev }, key = now.title + "\0" + now.body;
    if (key === saved) return;
    busy = send("PUT", `/api/note/${n.id}`, now, { keepalive: last && key.length < 6e4 }).then((r) => { rev = r.rev; saved = key; state.textContent = "Saved"; }, (e) => { state.textContent = e.status === 409 ? "Changed in another tab. Copy your text, then reload." : `Not saved: ${e.message}`; if (e.status !== 409) timer = setTimeout(save, 3000); }).finally(() => { busy = null; });
    await busy;
  };
  const touch = () => { state.textContent = "Writing"; clearTimeout(timer); timer = setTimeout(async () => { d?.set(asText({ body: ed.text() })); await save(); }, 700); };
  const ed = makeEditor(el, { md: n.body, onchange: touch, onslash: () => ask.focus(), onfiles: async (fs) => { const out = []; for (const f of fs) try { out.push((await send("POST", "/api/files", f)).url); } catch (e) { state.textContent = `Picture not added: ${e.message}`; } return out; } });
  const grow = () => { title.style.height = "auto"; title.style.height = `${title.scrollHeight}px`; };
  title.addEventListener("input", () => { grow(); touch(); });
  title.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); ed.root.focus(); } });
  let turn = 0;
  const reset = () => { ask.value = ""; turn++; body.replaceChildren(canvas); };
  ask.addEventListener("input", async () => {
    const mine = ++turn, q = ask.value.trim(); if (q.length < 2) return void body.replaceChildren(canvas);
    const hits = (await get(`/api/search?q=${encodeURIComponent(q)}`).catch(() => [])).filter((h) => h.kind !== "question" && h.url);
    if (mine !== turn) return;
    const shots = el("div", { class: "shots" });
    body.replaceChildren(el("div", { class: "finds" }, shots, hits.length ? hits.map((h) => el("button", { onclick: () => { ed.insert(pulled(h.kind === "said" ? `\u201c${h.text.trim()}\u201d` : h.text, h)); reset(); } }, h.text, el("small", {}, `${h.by} ${h.at}`))) : el("p", {}, "Nothing read about this yet.")));
    await new Promise((r) => setTimeout(r, 500)); if (mine !== turn) return; // pictures come from outside, so only once the typing stops
    const found = await get(`/api/pictures?q=${encodeURIComponent(q)}`).catch(() => []);
    if (mine === turn) shots.replaceChildren(...found.map((p) => el("button", { title: p.credit, "aria-label": `Add picture: ${p.credit}`, onclick: () => { ed.insert([{ type: "embed", src: p.src, alt: p.credit }]); reset(); } }, el("img", { src: p.thumb, alt: "", loading: "lazy" }))));
  });
  ask.addEventListener("keydown", (e) => { if (e.key === "Escape") { reset(); ed.root.focus(); } if (e.key === "Enter") { e.preventDefault(); body.querySelector(".finds > button")?.click(); } });
  makeDrop(canvas, asText(n), { ink, hot }).then((x) => (d = x));
  const gone = el("button", { onclick: async () => { if (!confirm("Delete this page?")) return; clearTimeout(timer); if (busy) await busy; saved = null; leave = null; await send("DELETE", `/api/note/${n.id}`); location.hash = "#/"; } }, "Delete page");
  const wrap = el("div", { class: "book" }, node, el("main", { class: "page" }, el("article", {}, title, ed.root, el("footer", {}, gone))));
  paint(wrap, 0); leave = () => save(true);
  document.title = `${n.title || "Untitled"} \u00b7 kap`;
  setTimeout(() => { grow(); if (!n.title) title.focus(); });
  return wrap;
}

/** A poster says what was found and how much stands behind it. With a picture it is set in one of four ways, without one the claims themselves are the picture. */
const CUTS = ["whole", "solid", "close"], SETS = ["top", "lens", "low", "low", "top", "lens"];
function poster(t, i) {
  const hours = Math.round(t.seconds / 3600), pic = t.cover, cut = pic ? (i ? SETS[(i - 1) % SETS.length] : "wide") : i ? CUTS[(i - 1) % 3] : "close";
  const c = pic ? null : el("canvas", { "aria-hidden": "true" }), img = pic && el("img", { src: i ? pic.small : pic.url, alt: "", referrerpolicy: "no-referrer", decoding: "async", ...(i > 8 ? { loading: "lazy" } : {}) });
  const a = el("a", { href: `#/${t.id}`, class: `poster ${pic ? `pic ${cut}` : cut}` }, el("div", { class: "says" }, el("h2", {}, t.title || t.seed), t.answer && el("p", {}, t.answer)), el("div", { class: "ink", title: pic ? pic.credit : null }, c ?? img),
    el("small", {}, t.claims ? [plural(t.claims, "finding"), plural(t.sources, "source"), hours > 0 && `${plural(hours, "hour")} of video`, t.strong > 0 && `${t.strong} strong`].filter(Boolean).map((x) => el("span", {}, x)) : "Just started"));
  const { two, ground, hot } = paint(a, t.color), text = (canvas) => { if (t.top.length) makeDrop(canvas, t.top, { ink: cut === "solid" ? ground : two, under: cut === "solid" ? two : "", hot, max: Math.min(cut === "close" ? 6000 : 2300, 500 + t.claims * (cut === "close" ? 18 : 7)) }); }; // the more is known, the finer the text
  if (c) text(c);
  else { img.style.objectPosition = `${pic.x}% ${pic.y}%`; img.addEventListener("error", () => { const c = el("canvas", { "aria-hidden": "true" }); a.className = "poster whole"; img.replaceWith(c); text(c); }, { once: true }); }
  return a;
}

function shelf([list, mine]) {
  document.title = "kap";
  const dark = matchMedia("(prefers-color-scheme: dark)").matches, deep = [...list].sort((a, b) => (b.claims > 0) - (a.claims > 0) || b.id - a.id);
  return el("main", { class: "shelf" }, el("header", {}, el("a", { href: "#/", "aria-label": "kap, home" }, logo()), el("nav", {}, el("button", { class: "seek new", onclick: newPage }, "Write"), seek())),
    list.length ? el("div", { class: "posters" }, deep.map(poster)) : el("section", { class: "empty" }, el("p", {}, "Nothing here yet. Give it a seed:"), el("code", {}, 'bun kap dig "why sourdough bread fails"')),
    mine.length > 0 && el("div", { class: "sheets" }, mine.map((n) => {
      const c = el("canvas", { "aria-hidden": "true" }), a = el("a", { href: `#/n/${n.id}`, class: "poster sheet" }, el("h2", {}, n.title || "Untitled"), c);
      paint(a, 0); const text = asText(n); if (text.length) makeDrop(c, text, { ink: dark ? "oklch(0.78 0.12 266)" : "oklch(0.45 0.25 266)", hot: "", max: 700 });
      return a;
    })));
}

function book(t, qid) {
  const torn = new Set(t.conflicts.flatMap((k) => [k.a, k.b]));
  for (const c of t.claims) c.disputed = torn.has(c.id);
  const claims = new Map(t.claims.map((c) => [c.id, c])), q = t.questions.find((x) => x.id === qid), name = t.run.title || t.run.seed, live = t.questions.filter((x) => x.status !== "dead");
  document.title = `${q ? q.text : name} \u00b7 kap`;
  const md = q ? q.body : t.index, cited = new Set([...md.matchAll(/\[c(\d+)\]/g)].map((m) => Number(m[1]))), mine = q ? t.claims.filter((c) => c.q === q.id || cited.has(c.id)) : t.claims;
  const next = q && live[live.indexOf(q) + 1], one = md && store.get("kap view") !== "all", set = one ? cardsOf(t, q, claims) : null;
  document.body.classList.toggle("one", !!one);
  const view = el("button", { class: "view", onclick: () => { store.set("kap view", one ? "all" : "one"); shown = ""; render(true); } }, one ? "Read it all" : "One at a time");
  const crumb = el("header", { class: "crumb" }, q ? el("a", { href: `#/${t.run.id}` }, name) : el("span", {}), md && view);
  if (one) {
    let d; const order = [...new Set(set.cards.flatMap((c) => c.ids))].reverse().map((id) => claims.get(id)).filter(Boolean); // the first fact lies at the bottom, so the drop fills upwards
    stage = makeStage(t, order, claims, () => d?.left());
    d = deck(t, q, claims, set, next); steps = d.go; d.start();
    const wrap = el("div", { class: "book single" }, stage.node, el("main", { class: "page" }, crumb, el("h1", { class: "topic" }, q ? q.text : name), d.node));
    paint(wrap, t.run.color);
    return wrap;
  }
  steps = null;
  stage = makeStage(t, [...mine].sort((a, b) => cited.has(b.id) - cited.has(a.id)), claims); // what this page says comes first in the drop
  const text = q
    ? [el("h1", { class: "q" }, q.text), !md && q.note && el("p", { class: "note" }, q.note),
      md ? prose(md, claims) : mine.length ? mine.map((c) => para("li", `${c.text} [c${c.id}]`, claims)) : el("p", { class: "note" }, "Nothing found yet."), clash(t, claims, q.id),
      next && el("a", { class: "next", href: `#/${t.run.id}/${next.id}` }, el("small", {}, "Next question"), next.text)]
    : [el("h1", {}, name), md ? prose(md, claims) : el("p", { class: "brief" }, t.run.brief), agreed(t), clash(t, claims), el("h2", { class: "part" }, "Go deeper"), toc(t)];
  const page = el("main", { class: "page" }, crumb, el("article", {}, text, el("footer", {}, el("span", {}, level(0.9), "strong"), el("span", {}, level(0.6), "fair"), el("span", {}, level(0.25), "thin"), el("span", {}, "by who says it, how recently, and how many agree independently"))));
  if (!q && t.run.cover) stage.wear(plate(t.run.cover.url, t.run.cover.credit, t.run.cover.page, t.run.cover.x, t.run.cover.y));
  const wrap = el("div", { class: "book" }, stage.node, page);
  paint(wrap, t.run.color);
  return wrap;
}

let shown = "", stamp = "", leave = null; // leave: saves the open page before it goes away
let shelfY = 0, steps = null; // steps: moves through single facts
/** The cover that grows into the left side of the book, and shrinks back. */
const mark = (id) => { for (const n of document.querySelectorAll(".poster, .stage")) n.style.viewTransitionName = id && (n.matches(".stage") || n.getAttribute("href") === `#/${id}`) ? "cover" : ""; };
/** The newest click always wins: nothing older, slow or stuck may keep a page from opening. */
let nav = 0, moving = null, moved = null;
// While a cover moves the browser gives every click to the bare page. End the movement and pass the click on to what is under it.
addEventListener("click", (e) => { if (!moved || e.target !== document.documentElement) return; const v = moved; moved = null; v.skipTransition(); v.finished.catch(() => {}).then(() => document.elementFromPoint(e.clientX, e.clientY)?.closest("a, button")?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))); }, true);
const render = (e) => { if (e || !moving) return redraw(++nav); };
async function redraw(my) {
  const mine = location.hash.match(/^#\/n\/(\d+)/)?.[1], old = () => my !== nav, done = () => { if (moving === my) moving = null; };
  moving = my;
  try {
    if (/^#\/?$/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search); // home is just the address itself
    if (mine || !/^#\/\d/.test(location.hash)) { steps = null; document.body.classList.remove("one"); }
    if (mine && shown === `n${mine}`) return; // never redraw under someone who is typing
    if (leave && shown !== (mine ? `n${mine}` : shown[0] === "n" ? "" : shown)) { const f = leave; leave = null; await Promise.race([f(), new Promise((r) => setTimeout(r, 3000))]); if (old()) return; }
    if (mine) {
      let node; try { node = desk(await get(`/api/note/${mine}`)); } catch (e) { node = el("main", { class: "shelf empty" }, el("p", {}, `${e.message}.`), el("a", { href: "#/" }, "Everything")); }
      if (old()) return; shown = `n${mine}`; stage = null; app.replaceChildren(node);
      return scrollTo(0, 0);
    }
    const [, id, q] = location.hash.match(/^#\/(\d+)(?:\/(\d+))?/) ?? [], here = `${id ?? ""}/${q ?? ""}`;
    try {
      if (stale && !document.querySelector("iframe, video")) return location.reload();
      const data = await (id ? get(`/api/task/${id}`) : Promise.all([get("/api/tasks"), get("/api/notes")])), now = JSON.stringify(data), same = here === shown, was = shown.match(/^\d+/)?.[0], first = !shown;
      if (old() || (same && (now === stamp || stage?.busy() || document.querySelector(".book iframe, .book video")))) return; // nothing new, or a video is playing
      const y = scrollY;
      [shown, stamp] = [here, now]; if (!id) stage = null;
      const swap = async () => { if (old()) return; app.replaceChildren(id ? book(data, q ? Number(q) : 0) : shelf(data)); if (id) await Promise.race([stage.ready, new Promise((r) => setTimeout(r, 400))]); mark(id || was); scrollTo(0, same ? y : id ? 0 : shelfY); };
      if (same || first || !was === !id || !document.startViewTransition || document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches) await swap(); // only opening and closing a cover moves
      else { if (!was) shelfY = y; mark(id || was); const v = moved = document.startViewTransition(swap); v.finished.catch(() => {}).then(() => { if (!old()) mark(null); }); await v.updateCallbackDone.catch(() => {}); return; }
      mark(null);
    } catch (e) {
      if (old() || shown === here) return; // keep what is on screen if kap was stopped
      shown = here; stamp = "";
      app.replaceChildren(el("main", { class: "shelf empty" }, el("p", {}, `${e.message}.`), el("a", { href: "#/" }, "All research")));
    }
  } finally { done(); }
}

const find = $("#find"), input = $("#q"), hits = $("#hits");
function openFind() { find.showModal(); input.select(); }
let turn = 0;
input.addEventListener("input", async () => {
  const mine = ++turn, q = input.value.trim(), r = q.length > 1 ? await get(`/api/search?q=${encodeURIComponent(q)}`).catch(() => []) : [];
  if (mine !== turn) return;
  hits.replaceChildren(...(q.length > 2 ? [el("button", { class: "asks", onclick: answer }, "Answer this", el("kbd", {}, "enter"))] : []), ...r.map((h) => (h.kind === "said" ? el("a", { href: h.url, target: "_blank", rel: "noreferrer", onclick: (e) => { if (h.play && !e.metaKey && !e.ctrlKey) { e.preventDefault(); watch(e.currentTarget, h); } } }, el("small", {}, `${h.by} ${h.at}`), el("q", {}, h.text)) : el("a", { href: `#/${h.task}${h.q ? `/${h.q}` : ""}`, class: h.kind, onclick: () => find.close() }, h.text))),
    ...(q.length > 1 && !r.length ? [el("p", {}, "No match.")] : []));
});
/** Plays a moment right where it was found. */
function watch(at, p) { const on = at.nextElementSibling?.classList.contains("player"); for (const x of hits.querySelectorAll(".player")) x.remove(); if (!on) { const box = player(p, true); at.after(box); box.scrollIntoView({ block: "nearest", behavior: "smooth" }); } }
/** Enter asks: a short answer from what kap has read, above the plain matches. */
async function answer() {
  const q = input.value.trim(), box = el("div", { class: "answer", role: "status" }, el("p", {}, "Reading what kap knows\u2026"));
  if (q.length < 3) return;
  turn++; // results still on their way must not replace the answer
  hits.querySelector(".answer")?.remove(); hits.prepend(box); hits.scrollTop = 0;
  try {
    const a = await send("POST", "/api/ask", { q }), known = new Map(a.claims.map((c) => [c.id, c]));
    if (!a.answer) return box.replaceChildren(el("p", {}, "kap has not read an answer to that yet."), el("code", {}, `bun kap dig "${q.replace(/["\\$`]/g, "")}"`));
    const out = el("p", { class: "text" });
    for (const part of a.answer.split(/((?:\s*\[c\d+\])+)/)) { const cs = idsIn(part).map((id) => known.get(id)).filter(Boolean); if (cs.length) out.append(solid(cs)); else out.append(...inline(part)); }
    const seen = a.claims.flatMap((c) => c.proof.filter((p) => p.play).slice(0, 1)).filter((p, i, all) => all.findIndex((o) => o.play.id === p.play.id) === i).slice(0, 3);
    for (const p of seen) clipOf(p);
    const reel = seen.length > 0 && el("div", { class: "reel" }, seen.map((p) => el("button", { "aria-label": `Play: ${p.quote}`, onclick: () => watch(reel, p) }, p.play.at === "youtube" ? el("span", { class: "still" }, el("img", { src: `https://i.ytimg.com/vi/${encodeURIComponent(p.play.id)}/mqdefault.jpg`, alt: "" })) : null, el("small", {}, `${p.by} ${p.at}`))));
    box.replaceChildren(out, reel || "", el("div", { class: "from" }, a.claims.slice(0, 5).map((c) => { const p = c.proof[0]; return p && el("a", { href: p.url, target: "_blank", rel: "noreferrer", title: p.quote }, `${p.by} ${p.at}`); })));
  } catch (e) { box.replaceChildren(el("p", {}, `${e.message}.`)); }
}
find.addEventListener("click", (e) => { if (e.target === find) find.close(); });
addEventListener("keydown", (e) => {
  if (steps && !find.open && !e.metaKey && !e.ctrlKey && !e.altKey && !e.target.closest?.("input, textarea, a, button:not(.go):not(.back)")) {
    const d = { " ": e.shiftKey ? -1 : 1, ArrowRight: 1, ArrowDown: 1, Enter: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (d) { e.preventDefault(); return steps(d); }
  }
  if (e.key === "Escape" && !find.open) stage?.close();
  if ((e.key === "/" && !find.open && !e.metaKey && !e.ctrlKey && !e.target.closest?.("input, textarea, [contenteditable]")) || (e.key === "k" && (e.metaKey || e.ctrlKey))) { e.preventDefault(); if (!find.open) openFind(); }
  if (find.open && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); const all = [input, ...hits.querySelectorAll("a")]; all[Math.max(0, Math.min(all.length - 1, all.indexOf(document.activeElement) + (e.key === "ArrowDown" ? 1 : -1)))]?.focus(); }
  if (find.open && e.key === "Enter" && document.activeElement === input) { e.preventDefault(); answer(); }
});
addEventListener("hashchange", () => render(true));
addEventListener("popstate", () => render(true));
addEventListener("pagehide", () => leave?.());
setInterval(() => { if (!document.hidden) render(); }, 4000); // grows while a dig is running
render(true);
