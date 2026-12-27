/**
 * `node docs/evidence/phase-3/3e/sounds.mjs [folder]`: calculates the five sounds in
 * both engines, says how long, loud and soft they are, and draws them. With a folder,
 * it writes each one there as a WAV file, to listen to. Those don't belong in the repo.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const folder = process.argv[2] && resolve(process.argv[2]);
const root = join(import.meta.dirname, "../../../..");
const frontend = join(root, "frontend");
const require = createRequire(join(frontend, "package.json"));
process.env.BLIP_FIXTURES = "1";
process.chdir(frontend);
const { webkit, chromium } = require("@playwright/test");
const { preview } = await import(
  pathToFileURL(join(frontend, "node_modules/vite/dist/node/index.js"))
);
const server = await preview({
  root: frontend,
  mode: "mock",
  logLevel: "error",
  build: { outDir: "dist-mock" },
  preview: { port: 0 },
});
const url = `${server.resolvedUrls.local[0]}tests/pages/sounds.html`;
const RATE = 48_000;

/** 16 bits, two sides. */
function wav([left, right]) {
  const file = Buffer.alloc(44 + left.length * 4);
  file.write("RIFF", 0);
  file.writeUInt32LE(file.length - 8, 4);
  file.write("WAVEfmt ", 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(2, 22);
  file.writeUInt32LE(RATE, 24);
  file.writeUInt32LE(RATE * 4, 28);
  file.writeUInt16LE(4, 32);
  file.writeUInt16LE(16, 34);
  file.write("data", 36);
  file.writeUInt32LE(left.length * 4, 40);
  for (let i = 0; i < left.length; i++) {
    file.writeInt16LE(Math.round(left[i] * 32_767), 44 + i * 4);
    file.writeInt16LE(Math.round(right[i] * 32_767), 46 + i * 4);
  }
  return file;
}

/** How loud each frequency is over the whole sound, in dB, by 50 Hz. */
function spectrum(side) {
  const size = side.length;
  const levels = [];
  for (let hz = 50; hz <= 8_000; hz += 50) {
    // Goertzel: one frequency at a time is quick enough here.
    const turn = 2 * Math.cos((2 * Math.PI * hz) / RATE);
    let one = 0;
    let two = 0;
    for (let i = 0; i < size; i++) {
      // A soft window, or the edges of the sound count as a high part.
      const next =
        side[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size)) +
        turn * one -
        two;
      two = one;
      one = next;
    }
    levels.push([
      hz,
      10 * Math.log10(one * one + two * two - turn * one * two + 1e-12),
    ]);
  }
  return levels;
}

const drawn = [];
for (const [engine, type] of Object.entries({ webkit, chromium })) {
  const browser = await type.launch();
  const page = await browser.newPage();
  await page.goto(url);
  await page.waitForFunction(() => window.sounds);
  console.log(engine);
  for (const { name, ms, peak, first, last, step, high } of await page.evaluate(
    () => window.sounds.measure(),
  )) {
    console.log(
      `  ${name.padEnd(9)} ${String(ms).padStart(5)} ms, peak ${peak} dBFS, ` +
        `starts at ${first.toFixed(5)}, ends at ${last.toFixed(5)}, ` +
        `largest step ${step.toFixed(4)}, above 4 kHz ${high} dB`,
    );
    if (engine !== "webkit") continue;
    const sides = await page.evaluate(
      async (which) =>
        (await window.sounds.render(which)).map((side) => [...side]),
      name,
    );
    const end = Math.ceil(((ms + 60) / 1000) * RATE);
    const cut = sides.map((side) => side.slice(0, end));
    drawn.push({
      name,
      ms,
      peak,
      high,
      side: cut[0],
      levels: spectrum(cut[0]),
    });
    if (folder) {
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, `${name}.wav`), wav(cut));
    }
  }
  await browser.close();
}
server.httpServer.close();

const WIDE = 420;
const HIGH = 96;
const rows = drawn.map(({ name, ms, peak, high, side, levels }) => {
  const most = Math.max(...levels.map(([, level]) => level));
  const seconds = side.length / RATE;
  const wave = Array.from({ length: WIDE * 2 }, (_, x) => {
    const each = side.length / (WIDE * 2);
    const part = side.slice(Math.floor(x * each), Math.floor((x + 1) * each));
    const at = (value) => (HIGH / 2 - (value / 0.26) * (HIGH / 2)).toFixed(1);
    return `M${x / 2},${at(Math.max(...part))}V${at(Math.min(...part))}`;
  }).join("");
  const curve = levels
    .map(([hz, level], i) => {
      const x = (Math.log2(hz / 50) / Math.log2(8_000 / 50)) * WIDE;
      const y = Math.min(HIGH, ((most - level) / 80) * HIGH);
      return `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join("");
  const mark = (hz) => {
    const x = (Math.log2(hz / 50) / Math.log2(8_000 / 50)) * WIDE;
    return `<path d="M${x},0V${HIGH}" class="grid"/><text x="${x + 3}" y="10">${hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`}</text>`;
  };
  return `<section><h2>${name}</h2><p>${ms} ms, ${peak} dBFS, above 4 kHz ${high} dB</p>
<svg viewBox="0 0 ${WIDE} ${HIGH}"><path d="M0,${HIGH / 2}H${WIDE}" class="grid"/><path d="${wave}" class="wave"/><text x="${WIDE - 4}" y="${HIGH - 4}" text-anchor="end">${Math.round(seconds * 1000)} ms</text></svg>
<svg viewBox="0 0 ${WIDE} ${HIGH}">${[200, 1000, 4000].map(mark).join("")}<path d="${curve}" class="curve"/></svg></section>`;
});
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1060, height: 100 } });
await page.setContent(`<style>
body{margin:0;padding:16px;font:13px system-ui;background:#fff;color:#222}
section{display:grid;grid-template-columns:150px 1fr 1fr;gap:4px 14px;align-items:center;margin-bottom:12px}
h2{font-size:15px;margin:0;align-self:end}p{margin:0;grid-column:1;align-self:start;color:#555}
svg{grid-row:1/3;border:1px solid #ddd;border-radius:6px;display:block;width:100%}
svg:nth-of-type(1){grid-column:2}svg:nth-of-type(2){grid-column:3}
.wave{stroke:#e0563f;fill:none;stroke-width:.6}.curve{stroke:#2f6db5;fill:none;stroke-width:1.4}
.grid{stroke:#ddd}text{font-size:9px;fill:#777}</style>
<p style="margin-bottom:10px">Left: the wave, from -0.26 to 0.26 (-12 dBFS is 0.25). Right: how loud each pitch is, 80 dB from top to bottom.</p>${rows.join("")}`);
await page.screenshot({
  path: join(root, "docs/evidence/phase-3/img/3e-sounds.png"),
  fullPage: true,
});
await browser.close();
