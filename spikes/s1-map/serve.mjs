// Tiny static server with Range support. node serve.mjs <port> <tilesDir>
import { createServer } from "node:http"; import { createReadStream, statSync } from "node:fs"; import { extname, join, normalize, resolve } from "node:path";
const [port, tiles] = [Number(process.argv[2]), resolve(process.argv[3])]; const here = import.meta.dirname; const design = resolve(here, "../../docs/design");
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".woff2": "font/woff2", ".svg": "image/svg+xml" };
createServer((q, s) => { const u = decodeURIComponent(new URL(q.url, "http://x").pathname);
  const [root, rel] = u.startsWith("/tiles/") ? [tiles, u.slice(6)] : u.startsWith("/design/") ? [design, u.slice(7)] : [here, u === "/" ? "/index.html" : u];
  const f = join(root, normalize(rel)); if (!f.startsWith(root)) return s.writeHead(403).end();
  let st; try { st = statSync(f); } catch { return s.writeHead(404).end(); }
  const h = { "content-type": types[extname(f)] ?? "application/octet-stream", "accept-ranges": "bytes" }; const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? "");
  if (m) { const a = +m[1], b = m[2] ? Math.min(+m[2], st.size - 1) : st.size - 1; s.writeHead(206, { ...h, "content-range": `bytes ${a}-${b}/${st.size}`, "content-length": b - a + 1 }); createReadStream(f, { start: a, end: b }).pipe(s); }
  else { s.writeHead(200, { ...h, "content-length": st.size }); createReadStream(f).pipe(s); }
}).listen(port, "127.0.0.1", () => console.log("up", port));
