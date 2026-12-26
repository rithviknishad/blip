// Original marker art. `markerSvg` is the single source for the app, mockups and prototype.
// Browser-safe. `node docs/design/write-assets.mjs` writes one SVG per kind and state into docs/design/markers/.
// Shape = kind. Badge, fill and ring = state. Colour only repeats what those already say.
export const KINDS = { main: "#ffb020", chore: "#3ddc97", exploration: "#b18cff", suggestion: "#5ad7f2" };
export const STATES = ["available", "upcoming", "active", "locked", "overdue", "missed", "done"];
const INK = "#1b1430", PLATE = "#140d26", WHITE = "#fbf7ff";
// 64 x 64 box, shape centred on 32,30
const shapes = {
  main: (r) => `M32 ${30 - r} L${32 + r} 30 L32 ${30 + r} L${32 - r} 30 Z`,
  chore: (r) => { const a = r * 0.84, q = r * 0.3; return `M${32 - a + q} ${30 - a} H${32 + a - q} Q${32 + a} ${30 - a} ${32 + a} ${30 - a + q} V${30 + a - q} Q${32 + a} ${30 + a} ${32 + a - q} ${30 + a} H${32 - a + q} Q${32 - a} ${30 + a} ${32 - a} ${30 + a - q} V${30 - a + q} Q${32 - a} ${30 - a} ${32 - a + q} ${30 - a} Z`; },
  exploration: (r) => { const n = r * 0.34; const y = 30 - Math.sqrt(r * r - n * n); return `M${32 + n} ${y} A${r} ${r} 0 1 1 ${32 - n} ${y} L32 ${30 - r * 1.32} Z`; }, // compass notch points north
};
shapes.suggestion = shapes.exploration;
const badge = (body, fill) => `<g transform="translate(47 45)"><circle r="10" fill="${fill}" stroke="${PLATE}" stroke-width="2.5"/>${body}</g>`;
const badges = {
  upcoming: (c) => badge(`<path d="M0 -5 V0 L3.6 2.4" fill="none" stroke="${INK}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`, WHITE),
  locked: () => badge(`<rect x="-4.6" y="-1" width="9.2" height="6.6" rx="1.4" fill="${INK}"/><path d="M-2.8 -1 V-3 a2.8 2.8 0 0 1 5.6 0 V-1" fill="none" stroke="${INK}" stroke-width="1.9"/>`, "#cbbfe8"),
  overdue: () => badge(`<path d="M0 -5.2 V1.2" stroke="${INK}" stroke-width="3" stroke-linecap="round"/><circle cy="5" r="1.7" fill="${INK}"/>`, "#ff8fa3"),
  missed: () => badge(`<path d="M-3.4 -3.4 L3.4 3.4 M3.4 -3.4 L-3.4 3.4" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>`, "#cbbfe8"),
  done: () => badge(`<path d="M-4.4 0.4 L-1.2 3.6 L4.6 -3.4" fill="none" stroke="${INK}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`, "#fbf7ff"),
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
export function markerSvg({ kind, state, letter = "", size = 64, title = "" }) {
  const c = KINDS[kind], d = shapes[kind], solid = ["available", "active", "overdue"].includes(state), R = kind === "main" ? 25 : 21;
  const glyph = kind === "suggestion" ? "?" : letter.toUpperCase();
  const ring = state === "active" ? `<path class="mk-ring" d="${d(R + 4.5)}" fill="none" stroke="${WHITE}" stroke-width="3" stroke-linejoin="round"/>` : "";
  const dash = state === "missed" ? ' stroke-dasharray="5 4"' : "";
  const dim = state === "locked" ? 0.5 : state === "missed" ? 0.75 : 1;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}" role="img" aria-label="${esc(title || `${kind}, ${state}`)}">
<path d="${d(R + 3)}" fill="${PLATE}" stroke="${PLATE}" stroke-width="4" stroke-linejoin="round"/>${ring}
<path d="${d(R)}" fill="${solid ? c : PLATE}" fill-opacity="${solid ? 1 : 0.92}" stroke="${c}" stroke-opacity="${dim}" stroke-width="${solid ? 0 : 3}" stroke-linejoin="round"${dash}/>
${glyph ? `<text x="32" y="37.6" text-anchor="middle" font-family="'Barlow Condensed','Malayalam Sangam MN',sans-serif" font-weight="700" font-size="22" fill="${solid ? INK : state === "locked" ? "#9f91c4" : c}">${esc(glyph)}</text>` : ""}
${(badges[state]?.(c)) ?? ""}</svg>`;
}
