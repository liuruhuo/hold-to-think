const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const root = path.resolve(__dirname, '../extension');
const tests = path.resolve(__dirname, '../tests');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8' };
const port = Number(process.env.PORT || 4186);
http.createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const base = pathname.startsWith('/tests/') ? tests : root;
    const relative = base === tests ? pathname.slice('/tests'.length) : pathname;
    const target = path.resolve(base, '.' + (relative === '/' ? '/index.html' : relative));
    if (!target.startsWith(base + path.sep)) { response.writeHead(403).end(); return; }
    const content = await fs.readFile(target);
    response.writeHead(200, { 'Content-Type': types[path.extname(target)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    response.end(content);
  } catch { response.writeHead(404).end('Not found'); }
}).listen(port, '127.0.0.1', () => console.log(`Hold to Think → http://127.0.0.1:${port}`));
