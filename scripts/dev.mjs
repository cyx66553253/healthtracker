// Minimal local dev server that mimics Vercel: serves public/ as static files
// and routes /api/<name> to the matching api/<name>.js handler.
// Reads environment variables from .env.local if present.
//
//   npm run dev            → http://localhost:3000
//   PORT=4000 npm run dev  → custom port

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const publicDir = join(root, 'public');
const apiDir = join(root, 'api');
const port = Number(process.env.PORT) || 3000;

loadEnvFile(join(root, '.env.local'));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else {
      await handleStatic(res, url);
    }
  } catch (err) {
    console.error(err);
    res.writeHead(500, { 'Content-Type': 'text/plain' }).end('Internal error');
  }
}).listen(port, () => {
  const mode = process.env.WEIGHT_API_URL ? 'real API' : 'mock mode (WEIGHT_API_URL not set)';
  console.log(`Health Tracker dev server: http://localhost:${port}  [${mode}]`);
});

async function handleApi(req, res, url) {
  const name = url.pathname.slice('/api/'.length).replace(/\/$/, '');
  const file = join(apiDir, `${name}.js`);
  if (!/^[\w-]+$/.test(name) || !existsSync(file)) {
    res.writeHead(404, { 'Content-Type': 'application/json' }).end('{"error":"not found"}');
    return;
  }

  // Re-import on every request so edits apply without restarting.
  const mod = await import(`${pathToFileURL(file).href}?t=${Date.now()}`);
  const handler = mod[req.method];
  if (typeof handler !== 'function') {
    res.writeHead(405, { 'Content-Type': 'application/json' }).end('{"error":"method not allowed"}');
    return;
  }

  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;

  const request = new Request(url, {
    method: req.method,
    headers: req.headers,
    body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
  });
  const response = await handler(request);

  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
  console.log(`${req.method} ${url.pathname} → ${response.status}`);
}

async function handleStatic(res, url) {
  let pathname = decodeURIComponent(url.pathname);
  if (pathname.endsWith('/')) pathname += 'index.html';
  const file = normalize(join(publicDir, pathname));
  if (!file.startsWith(publicDir)) {
    res.writeHead(403).end();
    return;
  }

  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
    return;
  }

  res.writeHead(200, {
    'Content-Type': MIME[extname(file)] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
  res.end(await readFile(file));
}

function loadEnvFile(path) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/);
    if (!match || line.trim().startsWith('#')) continue;
    const [, key, raw] = match;
    if (process.env[key] === undefined) {
      process.env[key] = raw.replace(/^(['"])(.*)\1$/, '$2');
    }
  }
}
