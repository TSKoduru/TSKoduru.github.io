// Dev server that behaves like GitHub Pages: unknown paths get 404.html. Env: PORT (8000), HOST (127.0.0.1).
import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const port = Number(process.env.PORT || 8000);
const host = process.env.HOST || "127.0.0.1";
const types = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".txt": "text/plain; charset=utf-8",
  ".png": "image/png", ".jpg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".woff2": "font/woff2", ".ttf": "font/ttf", ".pdf": "application/pdf",
  ".mp4": "video/mp4", ".m4v": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime",
};

function resolve(url) {
  try {
    let file = join(root, normalize(`/${decodeURIComponent(url.split("?")[0])}`));
    if (statSync(file).isDirectory()) file = join(file, "index.html");
    statSync(file);
    return file;
  } catch {}
}

createServer((req, res) => {
  const file = resolve(req.url);
  const path = file || join(root, "404.html");
  const headers = { "Content-Type": types[extname(path)] || "application/octet-stream", "Cache-Control": "no-cache" };
  // Byte ranges, which Safari needs before it will play a video.
  const range = file && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
  if (range) {
    const { size } = statSync(file);
    const [, from, to] = range;
    const start = from ? +from : Math.max(0, size - to);
    const end = from && to ? Math.min(+to, size - 1) : size - 1;
    if (start > end || start >= size) return res.writeHead(416, { "Content-Range": `bytes */${size}` }).end();
    res.writeHead(206, { ...headers, "Accept-Ranges": "bytes", "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": end - start + 1 });
    return createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(file ? 200 : 404, { ...headers, ...(file && { "Accept-Ranges": "bytes" }) });
  createReadStream(path).pipe(res);
}).listen(port, host, () => console.log(`serving ${root} on http://${host}:${port}/`));
