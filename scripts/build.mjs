// Copies only what visitors need into dist/, ready to upload to any static host.
import { cpSync, rmSync, mkdirSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const root = fileURLToPath(new URL('..', import.meta.url)), out = join(root, 'dist');
rmSync(out, { recursive: true, force: true });
mkdirSync(out);
for (const f of ['index.html', 'style.css', 'favicon.svg', 'js', 'data', 'vendor']) cpSync(join(root, f), join(out, f), { recursive: true });

const DATA = 'https://nz-elevation.s3.ap-southeast-2.amazonaws.com https://nz-imagery.s3.ap-southeast-2.amazonaws.com https://photon.komoot.io';
const csp = ["default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self'", "font-src 'self'", "img-src 'self' data: blob:",
  `connect-src 'self' data: ${DATA}`, "worker-src 'self' blob:", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"].join('; ');
// Netlify and Cloudflare Pages both read this file.
writeFileSync(join(out, '_headers'), `/*
  Content-Security-Policy: ${csp}
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  Permissions-Policy: geolocation=(), camera=(), microphone=()
  X-Robots-Tag: noindex
  Cache-Control: no-cache
`);
writeFileSync(join(out, '404.html'), `<!DOCTYPE html><html lang="en-NZ"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Page not found: Plug-in Solar Preview</title><link rel="stylesheet" href="/style.css"><main><section class="hero"><div class="intro"><h1>Page not found</h1><p><a href="/">Go to the preview</a></p></div></section></main></html>\n`);
const size = d => readdirSync(d).reduce((n, f) => { const p = join(d, f), s = statSync(p); return n + (s.isDirectory() ? size(p) : s.size); }, 0);
console.log(`dist/ ready, ${(size(out) / 1e6).toFixed(1)} MB`);
