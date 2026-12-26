/** Color pairs like those of printed posters: a ground, its ink, a second ink for the drop, and the light that marks a fact. Deep and pale grounds alternate on the shelf. */
export const SCHEMES = [
  { h: 266, ground: "0.45 0.25 266", ink: "0.96 0.02 266", two: "0.86 0.09 45", hot: "0.88 0.15 90" }, // cobalt, peach
  { h: 92, ground: "0.87 0.145 92", ink: "0.29 0.07 40", two: "0.5 0.17 30", hot: "0.47 0.2 25", pale: true }, // butter, rust
  { h: 165, ground: "0.4 0.085 165", ink: "0.95 0.04 110", two: "0.9 0.13 105", hot: "0.88 0.16 90" }, // forest, lime
  { h: 5, ground: "0.83 0.095 5", ink: "0.32 0.12 15", two: "0.45 0.18 20", hot: "0.42 0.2 285", pale: true }, // rose, wine
  { h: 38, ground: "0.55 0.19 35", ink: "0.97 0.03 80", two: "0.9 0.08 85", hot: "0.93 0.14 98" }, // vermilion, cream
  { h: 230, ground: "0.86 0.065 230", ink: "0.3 0.1 262", two: "0.45 0.2 264", hot: "0.5 0.21 28", pale: true }, // sky, ink blue
  { h: 325, ground: "0.36 0.13 325", ink: "0.95 0.03 340", two: "0.82 0.12 350", hot: "0.86 0.15 75" }, // plum, pink
  { h: 145, ground: "0.86 0.1 150", ink: "0.3 0.07 165", two: "0.43 0.11 160", hot: "0.48 0.2 28", pale: true }, // mint, bottle green
  { h: 75, ground: "0.27 0.03 60", ink: "0.94 0.035 85", two: "0.8 0.13 65", hot: "0.86 0.15 80" }, // umber, amber
  { h: 205, ground: "0.42 0.085 215", ink: "0.95 0.03 190", two: "0.9 0.1 165", hot: "0.87 0.15 75" }, // teal, mint
];
/** Gives every topic, in the order they were made, the colors nearest to its picture that the others have used least. A topic keeps them for life. */
export function assign(topics) {
  const used = SCHEMES.map(() => 0), out = new Map(); let last = -1;
  for (const { id, hue } of topics) {
    let best = 0, low = Infinity;
    SCHEMES.forEach((s, i) => { const far = hue == null ? 0 : Math.min(Math.abs(s.h - hue), 360 - Math.abs(s.h - hue)), cost = far + used[i] * 130 + (last >= 0 && !!SCHEMES[last].pale === !!s.pale ? 45 : 0) + (hue == null ? (i * 7 + id * 3) % 10 : 0); if (cost < low) { low = cost; best = i; } });
    used[best]++; last = best; out.set(id, best);
  }
  return out;
}
