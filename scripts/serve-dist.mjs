// Serves dist/ locally with the same headers the host will send.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, normalize, extname, sep } from 'node:path';
const dist = fileURLToPath(new URL('../dist', import.meta.url));
const headers = Object.fromEntries(readFileSync(join(dist, '_headers'), 'utf8').split('\n').slice(1).filter(Boolean).map(l => { const i = l.indexOf(':'); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
createServer(async (q, s) => {
  let p = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  const f = normalize(join(dist, p));
  try { if (!f.startsWith(dist + sep)) throw 0; const b = await readFile(f); s.writeHead(200, { ...headers, 'Content-Type': types[extname(f)] || 'text/plain' }); s.end(b); }
  catch { s.writeHead(404, { ...headers, 'Content-Type': 'text/html' }); s.end(await readFile(join(dist, '404.html'))); }
}).listen(8131, '127.0.0.1', () => console.log('http://127.0.0.1:8131'));
