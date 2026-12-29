import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tsvPath = path.join(root, 'data', 'channels.tsv');
const outPath = path.join(root, 'data', 'channels.json');

export const GROUP_INFO = [
  { code: 'A', name: 'TV Aberta & Regionais', slug: 'tv-aberta-regionais', short: 'TV Aberta', count: 114 },
  { code: 'F', name: 'Filmes & Séries', slug: 'filmes-series', short: 'Filmes', count: 51 },
  { code: 'V', name: 'Variedades & Estilo de Vida', slug: 'variedades', short: 'Variedades', count: 45 },
  { code: 'M', name: 'Música', slug: 'musica', short: 'Música', count: 36 },
  { code: 'G', name: 'Gospel & Religiosos', slug: 'gospel', short: 'Gospel', count: 31 },
  { code: 'E', name: 'Esportes', slug: 'esportes', short: 'Esportes', count: 27 },
  { code: 'D', name: 'Documentários', slug: 'documentarios', short: 'Docs', count: 20 },
  { code: 'I', name: 'Infantil & Animação', slug: 'infantil', short: 'Infantil', count: 16 },
  { code: 'N', name: 'Notícias', slug: 'noticias', short: 'Notícias', count: 14 },
];

const byCode = new Map(GROUP_INFO.map((g) => [g.code, g]));
const streamHost = 'https://rdcso.cc';
const logoTemplate = (etv) =>
  `https://www.redecanais.am/canais-de-tv/assets/imgs-videos/Canais/nv-${etv}.jpg`;

const raw = (await readFile(tsvPath, 'utf8')).replace(/^\uFEFF/, '').trim();
const lines = raw.split(/\r?\n/);
const header = lines.shift()?.split('\t');
if (header?.join(',') !== 'num,status,group,etv,name') {
  throw new Error(`Cabeçalho inesperado em channels.tsv: ${header?.join(',')}`);
}

const channels = [];
const seenNums = new Set();
const seenEtv = new Set();
const seenSlug = new Set();
const groupCounts = Object.fromEntries(GROUP_INFO.map((g) => [g.name, 0]));

for (const [index, line] of lines.entries()) {
  if (!line.trim()) continue;
  const cols = line.split('\t');
  if (cols.length !== 5) {
    throw new Error(`Linha ${index + 2} com ${cols.length} colunas: ${line}`);
  }
  const [numRaw, statusRaw, code, etv, name] = cols.map((v) => v.trim());
  const num = Number(numRaw);
  const group = byCode.get(code);
  if (!Number.isInteger(num) || num < 1) throw new Error(`Número inválido na linha ${index + 2}: ${numRaw}`);
  if (!group) throw new Error(`Grupo inválido na linha ${index + 2}: ${code}`);
  if (!['L', 'U'].includes(statusRaw)) throw new Error(`Status inválido na linha ${index + 2}: ${statusRaw}`);
  if (!/^[a-z0-9_]+$/.test(etv)) throw new Error(`etv inválido na linha ${index + 2}: ${etv}`);
  const slug = etv.replaceAll('_', '-');
  if (seenNums.has(num)) throw new Error(`Número duplicado: ${num}`);
  if (seenEtv.has(etv)) throw new Error(`etv duplicado: ${etv}`);
  if (seenSlug.has(slug)) throw new Error(`slug duplicado: ${slug}`);
  seenNums.add(num);
  seenEtv.add(etv);
  seenSlug.add(slug);
  groupCounts[group.name] += 1;

  const stable = statusRaw === 'L';
  channels.push({
    id: `rdc-${num}`,
    num,
    name,
    group: group.name,
    groupSlug: group.slug,
    etv,
    slug,
    status: stable ? 'live' : 'unstable',
    playback_ok: stable,
    m3u8: `${streamHost}/${slug}.m3u8`,
    logo_source: logoTemplate(etv),
  });
}

channels.sort((a, b) => a.num - b.num);

const errors = [];
for (const group of GROUP_INFO) {
  const actual = groupCounts[group.name];
  if (actual !== group.count) errors.push(`${group.name}: esperado ${group.count}, encontrado ${actual}`);
}
const expectedNums = Array.from({ length: 355 }, (_, i) => i + 1).filter((n) => n !== 184);
const missingNums = expectedNums.filter((n) => !seenNums.has(n));
const extraNums = [...seenNums].filter((n) => n < 1 || n > 355 || n === 184);
const unstableNums = channels.filter((c) => c.status === 'unstable').map((c) => c.num);
const expectedUnstable = [19, 42, 130, 138, 150, 151, 161, 239, 252];
if (channels.length !== 354) errors.push(`Total: esperado 354, encontrado ${channels.length}`);
if (missingNums.length) errors.push(`Números ausentes: ${missingNums.join(', ')}`);
if (extraNums.length) errors.push(`Números inesperados: ${extraNums.join(', ')}`);
if (unstableNums.join(',') !== expectedUnstable.join(',')) {
  errors.push(`Instáveis: esperado ${expectedUnstable.join(',')}, encontrado ${unstableNums.join(',')}`);
}
if (errors.length) {
  throw new Error(`Falha na importação:\n- ${errors.join('\n- ')}`);
}

const payload = {
  schema_version: 1,
  generated_at: '2026-12-29T19:16:04+00:00',
  source: 'https://www.redecanais.am/canais-de-tv/',
  stream_host: streamHost,
  counts: {
    total: 355,
    valid_endpoint: 354,
    listed: 354,
    live: 345,
    unstable: 9,
    offline: 1,
  },
  groups: groupCounts,
  group_order: GROUP_INFO.map((g) => g.name),
  channels,
  offline: [
    {
      id: 'rdc-184',
      num: 184,
      name: 'Canal N',
      group: 'TV Aberta & Regionais',
      groupSlug: 'tv-aberta-regionais',
      etv: 'canal_n',
      slug: 'canal-n',
      status: 'offline',
      detail: 'http_404',
      m3u8: `${streamHost}/canal-n.m3u8`,
      logo_source: logoTemplate('canal_n'),
    },
  ],
};

await writeFile(outPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
console.log(`OK: ${channels.length} canais importados (${channels.filter((c) => c.status === 'live').length} estáveis, ${unstableNums.length} instáveis).`);
console.log('Grupos:', Object.entries(groupCounts).map(([name, count]) => `${name}=${count}`).join(' | '));
console.log(`Arquivo: ${outPath}`);
