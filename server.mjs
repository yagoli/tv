#!/usr/bin/env node
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadAddonData } from './src/data.js';
import {
  ADDON_NAME,
  ADDON_VERSION,
  CONTENT_TYPE,
  buildCatalogResponse,
  buildChannelsApi,
  buildManifest,
  buildMetaResponse,
  buildStreamResponse,
  normalizeBaseUrl,
  parseExtraSegment,
} from './src/addon.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const PORT = Number.parseInt(process.env.PORT ?? '7000', 10) || 7000;
const HOST = process.env.HOST || '0.0.0.0';
const CONFIGURED_BASE = process.env.PUBLIC_BASE_URL
  ? normalizeBaseUrl(process.env.PUBLIC_BASE_URL)
  : null;

const data = await loadAddonData(ROOT);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept',
  'Access-Control-Max-Age': '86400',
};

function baseUrlFor(req) {
  if (CONFIGURED_BASE) return CONFIGURED_BASE;
  const forwardedProto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim();
  const proto = /^https?$/.test(forwardedProto)
    ? forwardedProto
    : req.socket.encrypted
      ? 'https'
      : 'http';
  const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '')
    .split(',')[0]
    .trim();
  if (!host || !/^[a-z0-9.\-:[\]]+$/i.test(host)) return `http://127.0.0.1:${PORT}/`;
  return normalizeBaseUrl(`${proto}://${host}/`);
}

function sendJson(req, res, status, payload, cacheControl = 'no-cache', extraHeaders = {}) {
  const body = Buffer.from(`${JSON.stringify(payload)}\n`, 'utf8');
  res.writeHead(status, {
    ...CORS_HEADERS,
    ...extraHeaders,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

function sendBuffer(req, res, status, body, contentType, cacheControl) {
  res.writeHead(status, {
    ...CORS_HEADERS,
    'Content-Type': contentType,
    'Content-Length': body.length,
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

async function serveStatic(req, res, rawPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    sendJson(req, res, 400, { error: 'bad_request' });
    return;
  }
  if (decoded.includes('\0')) {
    sendJson(req, res, 400, { error: 'bad_request' });
    return;
  }

  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const resolved = path.resolve(PUBLIC_DIR, relative);
  if (resolved !== PUBLIC_DIR && !resolved.startsWith(PUBLIC_DIR + path.sep)) {
    sendJson(req, res, 403, { error: 'forbidden' });
    return;
  }

  let info;
  try {
    info = await stat(resolved);
  } catch {
    sendJson(req, res, 404, { error: 'not_found' });
    return;
  }
  if (!info.isFile()) {
    sendJson(req, res, 404, { error: 'not_found' });
    return;
  }

  const ext = path.extname(resolved).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  let cacheControl = 'public, max-age=86400';
  if (ext === '.html') cacheControl = 'no-cache';
  else if (relative.startsWith('logos/')) cacheControl = 'public, max-age=604800';

  const body = await readFile(resolved);
  sendBuffer(req, res, 200, body, contentType, cacheControl);
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(req, res, 405, { error: 'method_not_allowed' }, 'no-store', { Allow: 'GET, HEAD, OPTIONS' });
    return;
  }

  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const rawPath = url.pathname;
    const rawParts = rawPath.split('/').filter(Boolean);
    const baseUrl = baseUrlFor(req);

    if (rawPath === '/health') {
      sendJson(req, res, 200, {
        status: 'ok',
        name: ADDON_NAME,
        version: ADDON_VERSION,
        channels: data.channels.length,
        catalogs: 10,
        dynamic: true,
      });
      return;
    }

    if (rawPath === '/manifest.json') {
      sendJson(req, res, 200, buildManifest(data, { baseUrl, dynamic: true }), 'public, max-age=300');
      return;
    }

    if (rawPath === '/api/channels.json') {
      sendJson(req, res, 200, buildChannelsApi(data, { baseUrl }), 'public, max-age=300');
      return;
    }

    if (rawParts[0] === 'catalog' && rawParts[1] === CONTENT_TYPE) {
      let catalogId = null;
      let extra = {};
      if (rawParts.length === 3 && rawParts[2].endsWith('.json')) {
        catalogId = decodeURIComponent(rawParts[2].slice(0, -5));
      } else if (rawParts.length === 4 && rawParts[3].endsWith('.json')) {
        catalogId = decodeURIComponent(rawParts[2]);
        extra = parseExtraSegment(rawParts[3]);
      }
      if (catalogId !== null) {
        const payload = buildCatalogResponse(data, catalogId, {
          baseUrl,
          extra,
          paginate: true,
          dynamic: true,
        });
        if (!payload) sendJson(req, res, 404, { error: 'catalog_not_found' });
        else sendJson(req, res, 200, payload, 'public, max-age=300');
        return;
      }
    }

    if (rawParts[0] === 'meta' && rawParts.length === 3 && rawParts[2].endsWith('.json')) {
      const type = rawParts[1];
      const id = decodeURIComponent(rawParts[2].slice(0, -5));
      const payload = buildMetaResponse(data, type, id, baseUrl);
      if (!payload) sendJson(req, res, 404, { error: 'meta_not_found' });
      else sendJson(req, res, 200, payload, 'public, max-age=300');
      return;
    }

    if (rawParts[0] === 'stream' && rawParts.length === 3 && rawParts[2].endsWith('.json')) {
      const type = rawParts[1];
      const id = decodeURIComponent(rawParts[2].slice(0, -5));
      const payload = buildStreamResponse(data, type, id, baseUrlFor(req));
      if (!payload) sendJson(req, res, 404, { error: 'stream_not_found' });
      else sendJson(req, res, 200, payload, 'public, max-age=300');
      return;
    }

    await serveStatic(req, res, rawPath);
  } catch (error) {
    if (error instanceof URIError) {
      sendJson(req, res, 400, { error: 'bad_request' });
      return;
    }
    console.error('[canaisbr] erro inesperado:', error);
    if (!res.headersSent) sendJson(req, res, 500, { error: 'internal_error' });
    else res.end();
  }
});

server.on('error', (error) => {
  console.error('[canaisbr] falha ao iniciar servidor:', error.message);
  process.exitCode = 1;
});

server.listen(PORT, HOST, () => {
  console.log(`[canaisbr] ${ADDON_NAME} v${ADDON_VERSION} em http://localhost:${PORT}/`);
  console.log(`[canaisbr] manifest: http://localhost:${PORT}/manifest.json`);
  console.log(`[canaisbr] ${data.channels.length} canais carregados (dinâmico: busca, gênero e paginação)`);
});
