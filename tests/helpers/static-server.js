import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';

const dist = path.resolve('dist'),
  baseline = process.env.MINIVE_BASELINE_DIR ? path.resolve(process.env.MINIVE_BASELINE_DIR) : null;
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.ktx2': 'image/ktx2',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
};
const server = http.createServer(async (req, res) => {
  try {
    let pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname),
      root = dist;
    if (pathname.startsWith('/baseline/')) {
      if (!baseline) {
        res.writeHead(404).end();
        return;
      }
      root = baseline;
      pathname = pathname.slice('/baseline'.length);
    }
    if (pathname.startsWith('/minive-room/')) pathname = pathname.slice('/minive-room'.length);
    if (pathname.endsWith('/')) pathname += 'index.html';
    const file = path.resolve(root, '.' + pathname);
    if (file !== root && !file.startsWith(root + path.sep)) {
      res.writeHead(403).end();
      return;
    }
    const bytes = await fs.readFile(file),
      headers = {
        'Content-Type': mime[path.extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-store',
        'Accept-Ranges': 'bytes',
      };
    const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    if (range) {
      const start = Number(range[1]),
        end = Math.min(range[2] ? Number(range[2]) : bytes.length - 1, bytes.length - 1);
      if (start >= bytes.length || start > end) {
        res.writeHead(416).end();
        return;
      }
      res.writeHead(206, {
        ...headers,
        'Content-Range': `bytes ${start}-${end}/${bytes.length}`,
        'Content-Length': end - start + 1,
      });
      res.end(bytes.subarray(start, end + 1));
    } else {
      res.writeHead(200, { ...headers, 'Content-Length': bytes.length });
      res.end(bytes);
    }
  } catch {
    res.writeHead(404).end('Not found');
  }
});
server.listen(Number(process.env.TEST_PORT || 4188), '127.0.0.1');
for (const signal of ['SIGTERM', 'SIGINT'])
  process.on(signal, () => server.close(() => process.exit(0)));
