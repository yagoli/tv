export const ADDON_ID = 'community.canaisbr.aovivo';
export const ADDON_VERSION = '1.0.0';
export const ADDON_NAME = 'CanaisBR Ao Vivo';
export const CONTENT_TYPE = 'tv';
export const ID_PREFIX = 'rdc-';
export const MAIN_CATALOG_ID = 'rdc-todos';
export const PAGE_SIZE = 100;
export const LAST_TEST_LABEL = '29/12/2026';

const GROUP_CATALOG_NAMES = {
  'tv-aberta-regionais': 'TV Aberta & Regionais',
  'filmes-series': 'Filmes & Séries',
  variedades: 'Variedades & Estilo de Vida',
  musica: 'Música',
  gospel: 'Gospel & Religiosos',
  esportes: 'Esportes',
  documentarios: 'Documentários',
  infantil: 'Infantil & Animação',
  noticias: 'Notícias',
};

export function normalizeBaseUrl(baseUrl) {
  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new Error(`baseUrl inválida: ${baseUrl}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`baseUrl precisa usar http ou https: ${baseUrl}`);
  }
  url.search = '';
  url.hash = '';
  let href = url.href;
  if (!href.endsWith('/')) href += '/';
  return href;
}

export function normalizeSearchText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function channelLogoUrl(channel, baseUrl) {
  const base = normalizeBaseUrl(baseUrl);
  const file = encodeURIComponent(channel.logo || '_fallback.svg');
  return new URL(`logos/${file}`, base).href;
}

export function getCatalogDefinitions(data) {
  const slugByGroup = new Map();
  for (const channel of data.channels) {
    if (!slugByGroup.has(channel.group)) slugByGroup.set(channel.group, channel.groupSlug);
  }

  return [
    {
      id: MAIN_CATALOG_ID,
      name: 'CanaisBR · Todos os Canais',
      group: null,
      groupSlug: null,
    },
    ...data.group_order.map((group) => {
      const groupSlug = slugByGroup.get(group);
      if (!groupSlug) throw new Error(`Grupo sem slug: ${group}`);
      return {
        id: `rdc-${groupSlug}`,
        name: `CanaisBR · ${GROUP_CATALOG_NAMES[groupSlug] ?? group}`,
        group,
        groupSlug,
      };
    }),
  ];
}

export function buildManifest(data, { baseUrl, dynamic = false } = {}) {
  const base = normalizeBaseUrl(baseUrl);
  const groupNames = data.group_order;
  const featureText = dynamic
    ? 'com busca e filtro por categoria'
    : 'organizados em categorias';
  const description =
    `Canais ao vivo em português: ${data.counts.listed} canais ${featureText}. ` +
    `${data.counts.live} estáveis e ${data.counts.unstable} instáveis no teste de ${LAST_TEST_LABEL}; ` +
    'a disponibilidade dos sinais depende da fonte e pode mudar.';

  const catalogs = getCatalogDefinitions(data).map((catalog) => {
    const entry = { type: CONTENT_TYPE, id: catalog.id, name: catalog.name };
    if (!dynamic) return entry;

    if (catalog.id === MAIN_CATALOG_ID) {
      entry.extra = [
        { name: 'search', isRequired: false },
        { name: 'genre', isRequired: false, options: groupNames },
        { name: 'skip', isRequired: false },
      ];
    } else {
      entry.extra = [{ name: 'skip', isRequired: false }];
    }
    return entry;
  });

  return {
    id: ADDON_ID,
    version: ADDON_VERSION,
    name: ADDON_NAME,
    description,
    logo: new URL('assets/logo.png', base).href,
    background: new URL('assets/background.png', base).href,
    types: [CONTENT_TYPE],
    resources: ['catalog', 'meta', 'stream'],
    idPrefixes: [ID_PREFIX],
    catalogs,
  };
}

export function getChannel(data, id) {
  return data.channels.find((channel) => channel.id === id) ?? null;
}

export function toMetaPreview(data, channel, baseUrl) {
  const poster = channelLogoUrl(channel, baseUrl);
  return {
    id: channel.id,
    type: CONTENT_TYPE,
    name: channel.name,
    poster,
    posterShape: 'regular',
    logo: poster,
    genres: [channel.group],
    releaseInfo: `Canal ${channel.num}`,
    behaviorHints: { isLive: true },
  };
}

export function describeChannel(data, channel) {
  const stability =
    channel.status === 'live'
      ? 'O sinal estava estável no último teste.'
      : 'O sinal estava instável no último teste e pode falhar ao abrir.';
  return (
    `${channel.name} é o canal ${channel.num} da categoria ${channel.group} no ${ADDON_NAME}. ` +
    `Transmissão ao vivo contínua, sem programação guiada. ${stability} ` +
    `Disponibilidade verificada na fonte em ${LAST_TEST_LABEL}.`
  );
}

function buildStreams(channel, baseUrl) {
  const m3u8Path = new URL(channel.m3u8).pathname.replace(/^\//, '');
  const proxyUrl = new URL(`api/proxy?d=${encodeURIComponent(m3u8Path)}`, baseUrl).href;
  const label = channel.status === 'live' ? 'Ao Vivo' : 'Ao Vivo · Instável';
  return [
    {
      name: label,
      title: `${channel.name} · Canal ${channel.num}`,
      url: channel.m3u8,
      behaviorHints: {
        notWebReady: true,
        proxyHeaders: {
          request: {
            Referer: 'https://cdn.miakhalifa.shop/',
            Origin: 'https://cdn.miakhalifa.shop',
          },
        },
      },
    },
    {
      name: `${label} · Direto`,
      title: `${channel.name} · Canal ${channel.num}`,
      url: proxyUrl,
    },
  ];
}

export function buildMetaResponse(data, type, id, baseUrl) {
  if (type !== CONTENT_TYPE) return null;
  const channel = getChannel(data, id);
  if (!channel) return null;
  const base = normalizeBaseUrl(baseUrl);
  const poster = channelLogoUrl(channel, base);
  return {
    meta: {
      id: channel.id,
      type: CONTENT_TYPE,
      name: channel.name,
      poster,
      posterShape: 'regular',
      logo: poster,
      background: new URL('assets/background.png', base).href,
      description: describeChannel(data, channel),
      genres: [channel.group],
      releaseInfo: `Canal ${channel.num}`,
      behaviorHints: { isLive: true },
      videos: [
        {
          id: channel.id,
          title: channel.name,
          released: new Date().toISOString(),
          streams: buildStreams(channel, base),
        },
      ],
    },
  };
}

export function buildStreamResponse(data, type, id, baseUrl) {
  if (type !== CONTENT_TYPE) return null;
  const channel = getChannel(data, id);
  if (!channel) return null;
  const base = normalizeBaseUrl(baseUrl);
  const m3u8Path = new URL(channel.m3u8).pathname.replace(/^\//, '');
  const proxyUrl = new URL(`api/proxy?d=${encodeURIComponent(m3u8Path)}`, base).href;
  const stable = channel.status === 'live';
  const statusLabel = stable ? 'Sinal estável' : 'Sinal instável';
  return {
    streams: [
      {
        name: stable ? 'Ao Vivo' : 'Ao Vivo · Instável',
        title: `${channel.name} · Canal ${channel.num}\n${channel.group} · ${statusLabel}`,
        description: `${channel.group} · ${statusLabel} · Teste: ${LAST_TEST_LABEL}`,
        url: channel.m3u8,
        behaviorHints: {
          notWebReady: true,
          proxyHeaders: {
            request: {
              Referer: 'https://cdn.miakhalifa.shop/',
              Origin: 'https://cdn.miakhalifa.shop',
            },
          },
        },
      },
      {
        name: stable ? 'Ao Vivo · Direto' : 'Ao Vivo · Instável · Direto',
        title: `${channel.name} · Canal ${channel.num}\n${channel.group} · ${statusLabel}`,
        description: `${channel.group} · ${statusLabel} · Teste: ${LAST_TEST_LABEL}`,
        url: proxyUrl,
      },
    ],
  };
}

function filterChannels(data, channels, extra) {
  let list = channels;

  if (extra.genre) {
    const wanted = normalizeSearchText(extra.genre);
    const canonical = data.group_order.find((group) => normalizeSearchText(group) === wanted);
    if (!canonical) return [];
    list = list.filter((channel) => channel.group === canonical);
  }

  if (extra.search) {
    const tokens = normalizeSearchText(extra.search).split(' ').filter(Boolean);
    if (tokens.length) {
      list = list.filter((channel) => {
        const haystack = normalizeSearchText(
          `${channel.num} ${channel.name} ${channel.group} ${channel.etv} ${channel.slug}`,
        );
        return tokens.every((token) => haystack.includes(token));
      });
    }
  }

  return list;
}

export function buildCatalogResponse(
  data,
  catalogId,
  { baseUrl, extra = {}, paginate = false, pageSize = PAGE_SIZE, dynamic = false } = {},
) {
  const base = normalizeBaseUrl(baseUrl);
  const catalog = getCatalogDefinitions(data).find((item) => item.id === catalogId);
  if (!catalog) return null;

  let channels = catalog.group
    ? data.channels.filter((channel) => channel.group === catalog.group)
    : data.channels;
  channels = filterChannels(data, channels, extra);

  if (paginate) {
    const parsedSkip = Number.parseInt(extra.skip ?? '0', 10);
    const skip = Number.isFinite(parsedSkip) && parsedSkip > 0 ? parsedSkip : 0;
    channels = channels.slice(skip, skip + pageSize);
  }

  const response = { metas: channels.map((channel) => toMetaPreview(data, channel, base)) };
  if (dynamic) response.cacheMaxAge = 300;
  return response;
}

export function buildChannelsApi(data, { baseUrl } = {}) {
  const base = normalizeBaseUrl(baseUrl);
  const groupSlugs = new Map();
  for (const channel of data.channels) {
    if (!groupSlugs.has(channel.group)) groupSlugs.set(channel.group, channel.groupSlug);
  }

  return {
    schema_version: 1,
    generated_at: data.generated_at,
    last_test_label: LAST_TEST_LABEL,
    source: data.source,
    counts: data.counts,
    groups: data.group_order.map((name) => ({
      name,
      slug: groupSlugs.get(name),
      count: data.groups[name],
    })),
    channels: data.channels.map((channel) => ({
      id: channel.id,
      num: channel.num,
      name: channel.name,
      group: channel.group,
      groupSlug: channel.groupSlug,
      slug: channel.slug,
      status: channel.status,
      logo: channelLogoUrl(channel, base),
    })),
    offline: data.offline.map((channel) => ({
      id: channel.id,
      num: channel.num,
      name: channel.name,
      group: channel.group,
      status: channel.status,
      detail: channel.detail,
      logo: channelLogoUrl(channel, base),
    })),
  };
}

export function parseExtraSegment(segment) {
  let clean = String(segment ?? '');
  if (clean.endsWith('.json')) clean = clean.slice(0, -5);
  const extra = {};
  if (!clean) return extra;

  for (const part of clean.split('&')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    try {
      const key = decodeURIComponent(part.slice(0, eq).replace(/\+/g, ' '));
      const value = decodeURIComponent(part.slice(eq + 1).replace(/\+/g, ' '));
      if (key) extra[key] = value;
    } catch {
      // Ignora pares malformados em vez de derrubar o catálogo inteiro.
    }
  }
  return extra;
}
