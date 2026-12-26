import { embeddable, parse, write } from "./md.js";
import { own } from "./net.js";

/** A page you write. The browser does the typing; this keeps the page to a few block kinds, and handles embeds, undo and saving. */
export function makeEditor(el, { md, onchange, onfiles, onslash }) {
  const root = el("div", { class: "ed", contenteditable: "true", spellcheck: "true", role: "textbox", "aria-multiline": "true", "aria-label": "Page text" });
  const blank = () => el("p", {}, el("br"));
  const span = (r) => { let n = document.createTextNode(r.t); if (r.i) n = el("em", {}, n); if (r.b) n = el("strong", {}, n); return r.href ? el("a", { href: r.href, target: "_blank", rel: "noreferrer" }, n) : n; };
  const figure = (src, alt = "", side = false) => {
    const m = embeddable(src);
    return el("figure", { contenteditable: "false", "data-src": src, "data-alt": alt, class: `${m?.kind ?? "image"}${side ? " side" : ""}` },
      m?.kind === "video" ? el("button", { class: "play", "aria-label": `Play ${alt || "video"}` }, el("img", { src: `https://i.ytimg.com/vi/${m.id}/hq2.jpg`, alt: "" })) : el("img", { src: m ? own(src) : "", alt }),
      alt && el("figcaption", {}, alt), el("button", { class: "put" }, side ? "Full width" : "Beside text"), el("button", { class: "drop-it", "aria-label": "Remove", title: "Remove" }, "\u00d7"));
  };
  const build = (blocks) => {
    const out = [];
    for (const b of blocks) {
      if (b.type === "embed") out.push(figure(b.src, b.alt, b.side));
      else if (b.type === "li") { if (out.at(-1)?.tagName !== "UL") out.push(el("ul")); out.at(-1).append(el("li", {}, b.runs.map(span))); }
      else out.push(el({ p: "p", h2: "h2", quote: "blockquote" }[b.type], {}, b.runs.map(span)));
    }
    if (!out.length || out.at(-1).tagName !== "P") out.push(blank()); // always somewhere to type below an embed
    return out;
  };

  const runs = (n, b = false, i = false, href) => (n.nodeType === 3 ? [{ t: n.data.replace(/\u00a0/g, " "), b, i, href }] : n.tagName === "BR" ? [{ t: " ", b, i, href }]
    : [...n.childNodes].flatMap((c) => runs(c, b || /^(B|STRONG)$/.test(n.tagName), i || /^(I|EM)$/.test(n.tagName), n.tagName === "A" ? n.getAttribute("href") : href)));
  const read = () => [...root.childNodes].flatMap((n) => (n.tagName === "FIGURE" ? { type: "embed", src: n.dataset.src, alt: n.dataset.alt, ...(n.classList.contains("side") ? { side: true } : {}) } : n.tagName === "UL" || n.tagName === "OL" ? [...n.children].map((l) => ({ type: "li", runs: runs(l) }))
    : { type: { H2: "h2", BLOCKQUOTE: "quote" }[n.tagName] ?? "p", runs: runs(n) }));

  const top = (n) => { while (n && n.parentNode !== root) n = n.parentNode; return n; };
  const caret = () => { const s = getSelection(); return s.rangeCount && root.contains(s.anchorNode) ? s.getRangeAt(0) : null; };
  const put = (n, end = false) => { const r = document.createRange(); r.selectNodeContents(n); r.collapse(!end); const s = getSelection(); s.removeAllRanges(); s.addRange(r); };
  let spot = null; // the block last typed in, for things inserted from outside the page
  const mark = () => { const r = caret(); if (r) spot = top(r.startContainer) ?? spot; };

  // Undo is ours: the browser's own history breaks once a script adds an embed.
  const past = [], future = []; let timer, now;
  const snap = () => { const r = caret(); let at = null; if (r) { const p = document.createRange(); p.selectNodeContents(root); p.setEnd(r.startContainer, r.startOffset); at = p.toString().length; } return { md: write(read()), at }; };
  const restore = (s) => {
    root.replaceChildren(...build(parse(s.md))); now = s; root.focus();
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let left = s.at ?? 0, n;
    while ((n = w.nextNode())) { if (left <= n.length) { getSelection().collapse(n, left); break; } left -= n.length; }
    if (!n) put(root.lastChild, true);
    mark(); tell();
  };
  const commit = () => { clearTimeout(timer); timer = 0; const s = snap(); if (s.md === now.md) return; past.push(now); if (past.length > 300) past.shift(); future.length = 0; now = s; };
  const tell = () => { root.classList.toggle("blank", root.children.length === 1 && root.firstChild.tagName === "P" && !root.textContent); onchange(write(read())); };
  const changed = () => { tidy(); mark(); tell(); clearTimeout(timer); timer = setTimeout(commit, 350); };
  const step = (from, to) => { commit(); const s = from.pop(); if (s) { to.push(now); restore(s); } };

  function tidy() {
    if (!root.firstChild) { root.append(blank()); put(root.firstChild); }
    for (const n of [...root.childNodes]) {
      if (n.nodeType === 3 || /^(SPAN|B|STRONG|I|EM|A|BR)$/.test(n.tagName)) { const r = caret(), keep = r && [r.startContainer, r.startOffset], p = el("p"); n.replaceWith(p); p.append(n); if (keep && p.contains(keep[0])) getSelection().collapse(...keep); }
      else if (n.tagName === "DIV") { const p = el("p"); n.replaceWith(p); p.append(...n.childNodes); put(p, true); }
    }
    for (const n of root.querySelectorAll("[style]")) n.removeAttribute("style");
    if (root.lastChild.tagName === "FIGURE") root.append(blank());
  }
  const swap = (tag) => { const n = top(caret()?.startContainer); if (!n) return; const to = tag === "ul" ? el("ul", {}, el("li")) : el(tag), into = tag === "ul" ? to.firstChild : to; into.append(...n.childNodes); if (!into.textContent) into.replaceChildren(el("br")); n.replaceWith(to); put(into); };
  /** Adds blocks after the current one; an empty current line is replaced. */
  const insert = (blocks) => {
    commit();
    const at = spot?.isConnected ? spot : root.lastChild, made = build(blocks), after = at.nextSibling;
    if (made.at(-1).textContent === "" && made.at(-1).tagName === "P" && after?.tagName === "P") made.pop();
    at.after(...made); if (at.tagName === "P" && !at.textContent) at.remove();
    const last = made.at(-1), next = last.tagName === "P" && !last.textContent ? last : last.nextElementSibling ?? last;
    root.focus(); put(next, next === last && !!last.textContent); changed(); commit(); next.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };

  root.addEventListener("input", (e) => {
    const r = caret(), n = r && top(r.startContainer);
    if (e.inputType === "insertText" && e.data === " " && n?.tagName === "P" && !e.isComposing) {
      const m = r.startContainer.nodeType === 3 && r.startContainer.data.slice(0, r.startOffset).match(/^(#{1,3}|-|\*|>)[ \u00a0]$/);
      if (m && n.textContent.startsWith(m[0])) { r.startContainer.deleteData(0, m[0].length); swap(m[1][0] === "#" ? "h2" : m[1] === ">" ? "blockquote" : "ul"); }
    }
    changed();
  });
  root.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    const key = e.key.toLowerCase(), cmd = e.metaKey || e.ctrlKey, r = caret(), n = r && top(r.startContainer);
    if (cmd && key === "z") { e.preventDefault(); return e.shiftKey ? step(future, past) : step(past, future); }
    if (cmd && key === "y") { e.preventDefault(); return step(future, past); }
    if (!n || !r.collapsed || cmd) return;
    const before = document.createRange(); before.selectNodeContents(n); before.setEnd(r.startContainer, r.startOffset);
    const start = !before.toString(), end = before.toString().length === n.textContent.length;
    if (e.key === "/" && n.tagName === "P" && !n.textContent) { e.preventDefault(); mark(); onslash(); }
    else if (e.key === "Enter" && !e.shiftKey && end && /^(H2|BLOCKQUOTE)$/.test(n.tagName)) { e.preventDefault(); const p = blank(); n.after(p); put(p); changed(); }
    else if (e.key === "Backspace" && start && /^(H2|BLOCKQUOTE)$/.test(n.tagName)) { e.preventDefault(); swap("p"); changed(); }
    else if (e.key === "Backspace" && start && n.previousSibling?.tagName === "FIGURE" && n.tagName === "P") { e.preventDefault(); commit(); n.previousSibling.remove(); changed(); commit(); }
  });
  const files = (list) => { const f = [...list].filter((x) => x.type.startsWith("image/")); if (f.length) { mark(); onfiles(f).then((urls) => urls.length && insert(urls.map((src) => ({ type: "embed", src })))); } return f.length; };
  root.addEventListener("paste", (e) => {
    e.preventDefault();
    if (files(e.clipboardData.files)) return;
    const text = e.clipboardData.getData("text/plain"), t = text.trim();
    mark(); commit();
    if (!/\s/.test(t) && embeddable(t)) insert([{ type: "embed", src: t }]);
    else if (/\n/.test(t)) insert(parse(t));
    else document.execCommand("insertText", false, text);
  });
  root.addEventListener("dragover", (e) => e.preventDefault());
  root.addEventListener("drop", (e) => { e.preventDefault(); const n = top(e.target); if (n) spot = n; files(e.dataTransfer.files); });
  root.addEventListener("click", (e) => {
    const f = e.target.closest("figure"), a = e.target.closest("a");
    if (a && (e.metaKey || e.ctrlKey)) return void open(a.href, "_blank", "noreferrer");
    if (!f) return;
    if (e.target.closest(".put")) { commit(); e.target.closest(".put").textContent = f.classList.toggle("side") ? "Full width" : "Beside text"; changed(); commit(); return; }
    if (e.target.closest(".drop-it")) { commit(); f.remove(); changed(); commit(); }
    else if (e.target.closest(".play")) { const m = embeddable(f.dataset.src); f.querySelector(".play").replaceWith(el("iframe", { src: `https://www.youtube-nocookie.com/embed/${m.id}?start=${m.t}${m.end ? `&end=${m.end}` : ""}&autoplay=1&rel=0`, title: f.dataset.alt || "Video", allow: "autoplay; encrypted-media; fullscreen; picture-in-picture" })); }
  });
  root.addEventListener("keyup", mark); root.addEventListener("pointerup", mark);
  document.execCommand("defaultParagraphSeparator", false, "p");
  root.replaceChildren(...build(parse(md)));
  root.classList.toggle("blank", !md.trim());
  now = { md: write(read()), at: 0 };
  return { root, insert, text: () => write(read()) };
}
