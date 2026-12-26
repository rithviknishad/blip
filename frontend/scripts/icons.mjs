// npm run icons : draws public/icons/ from the shape below and the design
// tokens. Run it again when either changes, and commit the result.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const folder = join(import.meta.dirname, "../public/icons");
const css = readFileSync(
  join(import.meta.dirname, "../../docs/design/tokens.css"),
  "utf8",
);
const token = (name) => new RegExp(`--${name}:\\s*(#\\w+)`).exec(css)[1];

/** A diamond marker over its spot on the ground. `scale` is its share of the square. */
const icon = ({
  scale,
  corner,
}) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="${corner}" fill="${token("hud")}"/>
  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
    <ellipse cx="256" cy="446" rx="92" ry="26" fill="${token("hud-press")}"/>
    <path d="M256 40 448 232 256 424 64 232Z" fill="${token("route")}" stroke="${token("route")}" stroke-width="24" stroke-linejoin="round"/>
    <circle cx="256" cy="232" r="66" fill="${token("ink")}"/>
  </g>
</svg>
`;

const rounded = icon({ scale: 0.78, corner: 112 });
// iOS cuts its own corners, Android any shape inside the middle 80 percent.
const square = icon({ scale: 0.74, corner: 0 });
const maskable = icon({ scale: 0.6, corner: 0 });

mkdirSync(folder, { recursive: true });
writeFileSync(join(folder, "icon.svg"), rounded);

const browser = await chromium.launch();
for (const [name, svg, size] of [
  ["icon-192.png", rounded, 192],
  ["icon-512.png", rounded, 512],
  ["icon-maskable-512.png", maskable, 512],
  ["apple-touch-icon.png", square, 180],
]) {
  const page = await browser.newPage({
    viewport: { width: size, height: size },
  });
  await page.setContent(
    `<style>body{margin:0}svg{display:block}</style>${svg}`,
  );
  await page.screenshot({ path: join(folder, name), omitBackground: true });
  await page.close();
}
await browser.close();
console.log("public/icons is up to date");
