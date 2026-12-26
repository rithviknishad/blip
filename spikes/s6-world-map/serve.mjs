// Throwaway: static files with Range. node serve.mjs <port> <folder with .pmtiles>
import { createReadStream, existsSync, statSync } from "node:fs"; import { createServer } from "node:http"; import { extname, join } from "node:path";
const [port, data] = [process.argv[2], process.argv[3]], here = import.meta.dirname, root = join(here, "../..");
const at = { nm: join(root, "frontend/node_modules"), style: join(root, "docs/design"), data };
createServer((q, s) => { const [, a, ...b] = decodeURI(q.url.split("?")[0]).split("/"); const f = at[a] ? join(at[a], ...b) : join(here, "index.html");
  if (!existsSync(f)) return s.writeHead(404).end(); const n = statSync(f).size, m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? ""), i = m ? +m[1] : 0, j = Math.min(m?.[2] ? +m[2] : n - 1, n - 1);
  s.writeHead(m ? 206 : 200, { "content-type": { ".html": "text/html", ".css": "text/css", ".json": "application/json", ".mjs": "text/javascript", ".js": "text/javascript" }[extname(f)] ?? "application/octet-stream", "content-length": j - i + 1, etag: `"${n}"`, "accept-ranges": "bytes", ...(m && { "content-range": `bytes ${i}-${j}/${n}` }) });
  createReadStream(f, { start: i, end: j }).pipe(s); }).listen(+port, "127.0.0.1");
