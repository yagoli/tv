import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadAddonData } from '../src/data.js';
import {
  ADDON_ID,
  CONTENT_TYPE,
  LAST_TEST_LABEL,
  MAIN_CATALOG_ID,
  PAGE_SIZE,
  buildCatalogResponse,
  buildChannelsApi,
  buildManifest,
  buildMetaResponse,
  buildStreamResponse,
  getCatalogDefinitions,
  normalizeBaseUrl,
  normalizeSearchText,
  parseExtraSegment,
} from '../src/addon.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'https://example.github.io/canaisbr/';
const data = await loadAddonData(ROOT);

const EXPECTED_GROUPS = {
  'TV Aberta & Regionais': 114,
  'Filmes & Séries': 51,
  'Variedades & Estilo de Vida': 45,
  'Música': 36,
  'Gospel & Religiosos': 31,
  'Esportes': 27,
  'Documentários': 20,
  'Infantil & Animação': 16,
  'Notícias': 14,
};

test('base de canais bate com o JSON de origem', () => {
  assert.equal(data.channels.length, 354);
  assert.deepEqual(data.groups, EXPECTED_GROUPS);
  assert.equal(data.counts.valid_endpoint, 354);
  assert.equal(data.counts.live, 345);
  assert.equal(data.counts.unstable, 9);
  assert.equal(data.channels.filter((c) => c.status === 'live').length, 345);
  assert.equal(data.channels.filter((c) => c.status === 'unstable').length, 9);
  assert.deepEqual(
    data.channels.filter((c) => c.status === 'unstable').map((c) => c.num),
    [19, 42, 130, 138, 150, 151, 161, 239, 252],
  );
  assert.equal(data.offline.length, 1);
  assert.equal(data.offline[0].name, 'Canal N');
  assert.equal(data.offline[0].num, 184);
  assert.equal(new Set(data.channels.map((c) => c.id)).size, 354);
  assert.equal(new Set(data.channels.map((c) => c.etv)).size, 354);
  assert.equal(new Set(data.channels.map((c) => c.m3u8)).size, 354);
  assert.equal(data.channels.some((c) => c.num === 184), false);
});

test('todos os canais têm logo local válido', () => {
  for (const channel of data.channels) {
    assert.notEqual(channel.logo, '_fallback.svg', `logo ausente para ${channel.slug}`);
    const logoPath = path.join(ROOT, 'public', 'logos', channel.logo);
    assert.equal(existsSync(logoPath), true, `arquivo ausente: ${logoPath}`);
    assert.match(channel.logo, /\.(jpe?g|png|webp|gif)$/i);
  }
  assert.equal(existsSync(path.join(ROOT, 'public', 'logos', '_fallback.svg')), true);
});

test('manifest estático tem 10 catálogos e nenhum extra dinâmico', () => {
  const manifest = buildManifest(data, { baseUrl: BASE, dynamic: false });
  assert.equal(manifest.id, ADDON_ID);
  assert.equal(manifest.version, '1.0.0');
  assert.deepEqual(manifest.types, ['tv']);
  assert.deepEqual(manifest.resources, ['catalog', 'meta', 'stream']);
  assert.deepEqual(manifest.idPrefixes, ['rdc-']);
  assert.equal(manifest.catalogs.length, 10);
  assert.equal(manifest.catalogs[0].id, MAIN_CATALOG_ID);
  assert.equal(manifest.catalogs[0].type, CONTENT_TYPE);
  assert.equal(manifest.catalogs[0].name, 'CanaisBR · Todos os Canais');
  for (const catalog of manifest.catalogs) assert.equal('extra' in catalog, false);
  assert.equal(manifest.logo, `${BASE}assets/logo.png`);
  assert.equal(manifest.background, `${BASE}assets/background.png`);
  assert.match(manifest.description, /354 canais/);
  assert.match(manifest.description, new RegExp(LAST_TEST_LABEL.replaceAll('/', '\\/')));
});

test('manifest dinâmico adiciona busca, gênero e paginação', () => {
  const manifest = buildManifest(data, { baseUrl: BASE, dynamic: true });
  const main = manifest.catalogs.find((c) => c.id === MAIN_CATALOG_ID);
  assert.deepEqual(main.extra.map((e) => e.name), ['search', 'genre', 'skip']);
  const genre = main.extra.find((e) => e.name === 'genre');
  assert.deepEqual(genre.options, Object.keys(EXPECTED_GROUPS));
  const groups = manifest.catalogs.filter((c) => c.id !== MAIN_CATALOG_ID);
  assert.equal(groups.length, 9);
  for (const catalog of groups) assert.deepEqual(catalog.extra, [{ name: 'skip', isRequired: false }]);
});

test('catálogo estático principal traz os 354 canais e os de grupo batem com as contagens', () => {
  const definitions = getCatalogDefinitions(data);
  assert.equal(definitions.length, 10);

  const main = buildCatalogResponse(data, MAIN_CATALOG_ID, { baseUrl: BASE });
  assert.equal(main.metas.length, 354);
  assert.equal(new Set(main.metas.map((m) => m.id)).size, 354);
  assert.deepEqual(main.metas.map((m) => m.id).slice(0, 3), ['rdc-1', 'rdc-2', 'rdc-3']);
  assert.equal(main.metas.some((m) => m.id === 'rdc-184'), false);

  for (const catalog of definitions.slice(1)) {
    const response = buildCatalogResponse(data, catalog.id, { baseUrl: BASE });
    assert.equal(response.metas.length, EXPECTED_GROUPS[catalog.group], catalog.id);
    assert.equal(response.metas.every((m) => m.genres[0] === catalog.group), true);
  }

  for (const meta of main.metas) {
    assert.equal(meta.type, 'tv');
    assert.equal(meta.posterShape, 'regular');
    assert.equal(meta.behaviorHints.isLive, true);
    assert.ok(meta.poster.startsWith(`${BASE}logos/`), meta.poster);
    const rel = decodeURIComponent(new URL(meta.poster).pathname.replace('/canaisbr/logos/', ''));
    assert.equal(existsSync(path.join(ROOT, 'public', 'logos', rel)), true, rel);
  }
});

test('busca ignora acentos e maiúsculas e combina tokens', () => {
  assert.equal(normalizeSearchText('  Rádio   TEMAS de Novelas '), 'radio temas de novelas');
  const forro = buildCatalogResponse(data, MAIN_CATALOG_ID, { baseUrl: BASE, extra: { search: 'alfamusic forro' } });
  assert.deepEqual(forro.metas.map((m) => m.name), ['AlfaMusic Forró']);
  const radio = buildCatalogResponse(data, MAIN_CATALOG_ID, { baseUrl: BASE, extra: { search: 'radio temas' } });
  assert.deepEqual(radio.metas.map((m) => m.name), ['Rádio Temas de Novelas']);
  const canal38 = buildCatalogResponse(data, MAIN_CATALOG_ID, { baseUrl: BASE, extra: { search: 'canal 38' } });
  assert.deepEqual(canal38.metas.map((m) => m.name), ['Canal 38']);
  const globoRio = buildCatalogResponse(data, MAIN_CATALOG_ID, { baseUrl: BASE, extra: { search: 'globo rio' } });
  assert.deepEqual(globoRio.metas.map((m) => m.name), ['Globo Rio de Janeiro', 'Globo Rio Grande do Sul']);
  const none = buildCatalogResponse(data, MAIN_CATALOG_ID, { baseUrl: BASE, extra: { search: 'canal-inexistente-xyz' } });
  assert.equal(none.metas.length, 0);
});

test('filtro por gênero funciona com e sem acento e rejeita gênero inválido', () => {
  const noticias = buildCatalogResponse(data, MAIN_CATALOG_ID, { baseUrl: BASE, extra: { genre: 'Notícias' } });
  assert.equal(noticias.metas.length, 14);
  const semAcento = buildCatalogResponse(data, MAIN_CATALOG_ID, { baseUrl: BASE, extra: { genre: 'noticias' } });
  assert.deepEqual(semAcento.metas.map((m) => m.id), noticias.metas.map((m) => m.id));
  const invalido = buildCatalogResponse(data, MAIN_CATALOG_ID, { baseUrl: BASE, extra: { genre: 'Inexistente' } });
  assert.equal(invalido.metas.length, 0);
  const esportes = buildCatalogResponse(data, 'rdc-esportes', { baseUrl: BASE });
  assert.equal(esportes.metas.length, 27);
  assert.equal(esportes.metas.every((m) => m.genres[0] === 'Esportes'), true);
});

test('paginação dinâmica cobre os 354 canais sem duplicar', () => {
  const ids = [];
  for (let skip = 0; skip < 400; skip += PAGE_SIZE) {
    const page = buildCatalogResponse(data, MAIN_CATALOG_ID, {
      baseUrl: BASE,
      extra: { skip: String(skip) },
      paginate: true,
      dynamic: true,
    });
    assert.equal(page.cacheMaxAge, 300);
    ids.push(...page.metas.map((m) => m.id));
  }
  assert.equal(ids.length, 354);
  assert.equal(new Set(ids).size, 354);
  const first = buildCatalogResponse(data, MAIN_CATALOG_ID, { baseUrl: BASE, paginate: true });
  assert.equal(first.metas.length, 100);
  const last = buildCatalogResponse(data, MAIN_CATALOG_ID, {
    baseUrl: BASE,
    extra: { skip: '350' },
    paginate: true,
  });
  assert.deepEqual(last.metas.map((m) => m.id), ['rdc-352', 'rdc-353', 'rdc-354', 'rdc-355']);
  const beyond = buildCatalogResponse(data, MAIN_CATALOG_ID, {
    baseUrl: BASE,
    extra: { skip: '999' },
    paginate: true,
  });
  assert.equal(beyond.metas.length, 0);
});

test('meta e stream respondem para canais estáveis e instáveis', () => {
  const meta = buildMetaResponse(data, 'tv', 'rdc-1', BASE);
  assert.equal(meta.meta.id, 'rdc-1');
  assert.equal(meta.meta.name, 'Band');
  assert.deepEqual(meta.meta.genres, ['TV Aberta & Regionais']);
  assert.equal(meta.meta.behaviorHints.isLive, true);
  assert.equal(meta.meta.background, `${BASE}assets/background.png`);
  assert.match(meta.meta.description, /Band/);
  assert.match(meta.meta.description, /estável/);

  const stream = buildStreamResponse(data, 'tv', 'rdc-1');
  assert.equal(stream.streams.length, 1);
  assert.equal(stream.streams[0].url, 'https://rdcso.cc/band.m3u8');
  assert.equal(stream.streams[0].name, 'Ao Vivo');
  assert.match(stream.streams[0].title, /Band · Canal 1/);
  assert.match(stream.streams[0].title, /Sinal estável/);

  const unstableMeta = buildMetaResponse(data, 'tv', 'rdc-19', BASE);
  assert.match(unstableMeta.meta.description, /instável/);
  const unstableStream = buildStreamResponse(data, 'tv', 'rdc-19');
  assert.equal(unstableStream.streams[0].name, 'Ao Vivo · Instável');
  assert.match(unstableStream.streams[0].title, /instável/);
  assert.equal(unstableStream.streams[0].url, 'https://rdcso.cc/premiere-6.m3u8');

  const special = buildStreamResponse(data, 'tv', 'rdc-292');
  assert.equal(special.streams[0].url, 'https://rdcso.cc/entreten-do.m3u8');
});

test('recursos inválidos retornam null', () => {
  assert.equal(buildCatalogResponse(data, 'nao-existe', { baseUrl: BASE }), null);
  assert.equal(buildMetaResponse(data, 'movie', 'rdc-1', BASE), null);
  assert.equal(buildMetaResponse(data, 'tv', 'rdc-184', BASE), null);
  assert.equal(buildMetaResponse(data, 'tv', 'rdc-999', BASE), null);
  assert.equal(buildStreamResponse(data, 'series', 'rdc-1'), null);
  assert.equal(buildStreamResponse(data, 'tv', 'rdc-184'), null);
});

test('parseExtraSegment decodifica o formato de query do protocolo Stremio', () => {
  assert.deepEqual(parseExtraSegment('search=band%20news&skip=100.json'), { search: 'band news', skip: '100' });
  assert.deepEqual(parseExtraSegment('genre=Not%C3%ADcias.json'), { genre: 'Notícias' });
  assert.deepEqual(parseExtraSegment('search=globo%20%26%20sbt.json'), { search: 'globo & sbt' });
  assert.deepEqual(parseExtraSegment('search=band+news.json'), { search: 'band news' });
  assert.deepEqual(parseExtraSegment('lixo&x=1.json'), { x: '1' });
  assert.deepEqual(parseExtraSegment('.json'), {});
});

test('normalizeBaseUrl preserva subdiretório do GitHub Pages', () => {
  assert.equal(normalizeBaseUrl('https://user.github.io/repo'), 'https://user.github.io/repo/');
  assert.equal(normalizeBaseUrl('https://user.github.io/repo/'), 'https://user.github.io/repo/');
  assert.equal(normalizeBaseUrl('http://localhost:7000'), 'http://localhost:7000/');
  assert.throws(() => normalizeBaseUrl('ftp://example.com'));
  assert.throws(() => normalizeBaseUrl('não é url'));
});

test('API de canais para a landing page reflete a base', () => {
  const api = buildChannelsApi(data, { baseUrl: BASE });
  assert.equal(api.channels.length, 354);
  assert.equal(api.groups.length, 9);
  assert.equal(api.groups.reduce((sum, g) => sum + g.count, 0), 354);
  assert.equal(api.groups.find((g) => g.slug === 'noticias').count, 14);
  assert.equal(api.offline.length, 1);
  assert.equal(api.channels.filter((c) => c.status === 'unstable').length, 9);
  assert.ok(api.channels[0].logo.startsWith(`${BASE}logos/`));
  assert.equal('m3u8' in api.channels[0], false);
});
