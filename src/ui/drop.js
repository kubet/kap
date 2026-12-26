/** Sets claims as one body of text in the shape of a drop, bent as if seen through water.
 *  Little knowledge gives large letters; the more kap learns, the finer the text gets. */
const ARC = 1.2, SANS = '500 100px "Barlow Condensed", "Arial Narrow", sans-serif';
const widths = new Map();
const pen = document.createElement("canvas").getContext("2d");
const adv = (c) => { let w = widths.get(c); if (w === undefined) { pen.font = SANS; widths.set(c, (w = pen.measureText(c).width / 100)); } return w; };

export async function makeDrop(canvas, claims, { ink, hot, under = "", max = 3000, onpoint, onpick }) {
  await document.fonts.load(SANS);
  let words = [], lines = [], lit = new Set(), read = null, frame = 0, scale = 1, size0 = "";
  let heavy = new Map(); // how strongly a claim is set: what is reliable stands out, what is thin recedes
  const load = (list) => { heavy = new Map(list.map((c) => [c.id, c.weight === undefined ? 1 : 0.38 + 0.62 * Math.min(1, c.weight / 0.85) ** 1.3])); words = []; let used = 0; for (const c of list) { if (used && used + c.text.length > max) break; used += c.text.length; for (const w of c.text.split(/\s+/)) words.push({ w, id: c.id, a: [...w].reduce((n, ch) => n + adv(ch), 0) }); } };
  load(claims);

  /** `pad` leaves room between the letters and the edge of a filled drop. */
  function shape(W, H, pad = 0) {
    const O = Math.min(W / 2 - 4, H * 0.345), R = O * (1 - pad), cx = W / 2, cy = H / 2 + O * 0.44, tip = cy - R * 1.88, end = cy + R;
    return { R, cx, tip, cy, end, half: (y) => (y >= cy ? Math.sqrt(Math.max(0, R * R - (y - cy) ** 2)) : y > tip ? R * Math.sin((Math.PI / 2) * ((y - tip) / (cy - tip))) ** 1.75 : 0) };
  }
  function body(g, W, H, d) {
    const { cx, tip, end, half } = shape(W, H), n = 240, at = (i) => tip + ((end - tip) * (1 - Math.cos((Math.PI * i) / n))) / 2;
    g.setTransform(d, 0, 0, d, 0, 0); g.beginPath(); g.moveTo(cx, tip);
    for (let i = 1; i <= n; i++) g.lineTo(cx + half(at(i)), at(i));
    for (let i = n; i > 0; i--) g.lineTo(cx - half(at(i)), at(i));
    g.closePath(); g.fillStyle = under; g.fill(); g.setTransform(1, 0, 0, 1, 0, 0);
  }

  function layout(W, H, mult, keep) {
    const { R, cx, tip, cy, end, half } = shape(W, H, under ? 0.07 : 0);
    const size = (y) => mult * (0.34 + 0.66 * (Math.max(0, half(y)) / R) ** 1.4);
    let y = tip + R * 0.1, k = 0;
    const out = [];
    while (y < end - 1 && k < words.length) {
      const fs = size(y), h = half(y - fs * 0.33) - 1;
      if (h < fs * 0.55) { y += fs * 0.5; continue; }
      const flat = ((2 * h * ARC) / Math.sin(ARC)) * 0.93, line = [];
      let len = 0;
      while (k < words.length) { // break where the line fits best
        const a = words[k].a * fs, sp = line.length ? 0.22 * fs : 0;
        if (line.length && Math.abs(len + sp + a - flat) > Math.abs(flat - len)) break;
        line.push(words[k++]); len += sp + a;
      }
      if (keep) {
        const st = k === words.length ? Math.min(1.3, flat / len) : flat / len, at = (q) => cx + (h * Math.sin(ARC * Math.max(-1, Math.min(1, (2 * q) / flat)))) / Math.sin(ARC);
        let p = (-len * st) / 2;
        const glyphs = [];
        for (const { w, id } of line) {
          for (const c of w) { const g = adv(c) * fs * st, x0 = at(p), x1 = at(p + g); glyphs.push({ c, id, x: x0, r: x1, s: (x1 - x0) / adv(c) / 100 }); p += g; }
          p += 0.22 * fs * st;
        }
        out.push({ y, fs, glyphs });
      }
      y += size(y + fs * 0.4) * 0.95;
    }
    return keep ? out : k < words.length ? 1 : y < end - mult * 0.34 ? -1 : 0; // 1: letters too large, -1: too small
  }

  /** All letters are drawn once, off screen. Lighting some up only redraws those. */
  const base = document.createElement("canvas");
  const letters = (g, d, color, want, faint) => {
    g.font = SANS; g.fillStyle = color;
    for (const l of lines) for (const c of l.glyphs) if (want(c.id)) { if (faint) g.globalAlpha = heavy.get(c.id) ?? 1; g.setTransform(d * c.s, 0, 0, (d * l.fs) / 100, d * c.x, d * l.y); g.fillText(c.c, 0, 0); }
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1;
  };
  function draw() {
    const g = canvas.getContext("2d");
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height);
    if (!base.width || !base.height) return;
    g.globalAlpha = read ? 0.24 : lit.size ? 0.3 : 1; g.drawImage(base, 0, 0); g.globalAlpha = 1;
    if (read) letters(g, scale, ink, (id) => read.has(id) && !lit.has(id));
    if (lit.size) letters(g, scale, hot, (id) => lit.has(id));
  }

  function fit() {
    const { width: W, height: H } = canvas.getBoundingClientRect(), d = (scale = Math.min(2, devicePixelRatio || 1));
    if (!W || !H) return;
    size0 = `${W}x${H}`; canvas.width = base.width = W * d; canvas.height = base.height = H * d;
    if (!words.length) { lines = []; return; }
    let lo = 3, hi = H / 5;
    for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; layout(W, H, m) > 0 ? (hi = m) : (lo = m); }
    lines = layout(W, H, lo, true); if (under) body(base.getContext("2d"), W, H, d); letters(base.getContext("2d"), d, ink, () => true, !under); draw();
  }

  const hit = (e) => {
    const b = canvas.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, l = lines.find((l) => y <= l.y + l.fs * 0.2 && y > l.y - l.fs * 0.8);
    return l?.glyphs.find((g) => x >= g.x - l.fs * 0.25 && x <= g.r + l.fs * 0.25)?.id ?? null;
  };
  let over = null;
  const point = (id) => { if (id === over) return; over = id; canvas.style.cursor = id === null ? "" : "pointer"; light(id === null ? [] : [id]); onpoint?.(id); };
  const light = (ids) => { lit = new Set(ids.filter((id) => words.some((w) => w.id === id))); cancelAnimationFrame(frame); frame = requestAnimationFrame(draw); };
  if (onpoint) {
    canvas.addEventListener("pointermove", (e) => point(hit(e)));
    canvas.addEventListener("pointerleave", () => point(null));
    canvas.addEventListener("click", (e) => { const id = hit(e); if (id !== null) onpick(id); });
  }
  fit();
  let wait; // a resize in progress stretches the picture; it is set again once the size settles
  new ResizeObserver(() => { const b = canvas.getBoundingClientRect(); if (`${b.width}x${b.height}` === size0) return; clearTimeout(wait); wait = setTimeout(fit, size0 ? 120 : 0); }).observe(canvas);
  /** From here on only what was read is at full strength; the rest waits. */
  const fill = (ids, now) => { read = new Set(ids); light(now); };
  return { light, fill, set: (list) => { load(list); fit(); } };
}
