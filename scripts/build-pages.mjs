#!/usr/bin/env node
/**
 * Gera o site estático para GitHub Pages (ou qualquer hospedagem de arquivos).
 * Uso: BASE_URL="https://usuario.github.io/repo/" npm run build:pages
 */
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadAddonData } from '../src/data.js';
import {
  CONTENT_TYPE,
  MAIN_CATALOG_ID,
  buildCatalogResponse,
  buildChannelsApi,
  buildManifest,
  buildMetaResponse,
  buildStreamResponse,
  getCatalogDefinitions,
  normalizeBaseUrl,
} from '../src/addon.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const PUBLIC_DIR = path.join(ROOT, 'public');
const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
const baseUrl = normalizeBaseUrl(
  process.env.BASE_URL ||
    (vercelHost ? `https://${vercelHost}/` : 'http://127.0.0.1:4173/'),
);

const data = await loadAddonData(ROOT);
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const written = [];

async function writeJson(relativePath, value) {
  const target = path.join(DIST, relativePath);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, json(value), 'utf8');
  written.push(relativePath);
}

await rm(DIST, { recursive: true, force: true });
await cp(PUBLIC_DIR, DIST, { recursive: true });
await mkdir(DIST, { recursive: true });

await writeJson('manifest.json', buildManifest(data, { baseUrl, dynamic: false }));
await writeJson('api/channels.json', buildChannelsApi(data, { baseUrl }));

const definitions = getCatalogDefinitions(data);
for (const catalog of definitions) {
  const payload = buildCatalogResponse(data, catalog.id, {
    baseUrl,
    paginate: false,
    dynamic: false,
  });
  if (!payload) throw new Error(`Catálogo não gerado: ${catalog.id}`);
  await writeJson(`catalog/${CONTENT_TYPE}/${catalog.id}.json`, payload);
}

for (const channel of data.channels) {
  const meta = buildMetaResponse(data, CONTENT_TYPE, channel.id, baseUrl);
  const stream = buildStreamResponse(data, CONTENT_TYPE, channel.id, baseUrl);
  if (!meta || !stream) throw new Error(`Canal sem meta/stream: ${channel.id}`);
  await writeJson(`meta/${CONTENT_TYPE}/${channel.id}.json`, meta);
  await writeJson(`stream/${CONTENT_TYPE}/${channel.id}.json`, stream);
}

await writeFile(path.join(DIST, '.nojekyll'), '', 'utf8');

const latin1Count = written.filter((file) => file.startsWith('catalog/')).length;
console.log(`[build-pages] base: ${baseUrl}`);
console.log(`[build-pages] catálogos: ${latin1Count} (${MAIN_CATALOG_ID} + ${definitions.length - 1} grupos)`);
console.log(`[build-pages] meta: ${data.channels.length}, stream: ${data.channels.length}, api: 1`);
console.log(`[build-pages] ${written.length + 1} arquivos JSON/estáticos gravados em ${DIST}`);
