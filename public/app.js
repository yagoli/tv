(() => {
  'use strict';

  const pageUrl = new URL('./', window.location.href);
  const manifestUrl = new URL('manifest.json', pageUrl).href;
  const fallbackLogo = new URL('logos/_fallback.svg', pageUrl).href;
  const stremioInstallUrl = manifestUrl.replace(/^https?:\/\//, 'stremio://');
  const stremioWebUrl = `https://web.stremio.com/#/addons?addon=${encodeURIComponent(manifestUrl)}`;

  const $ = (selector) => document.querySelector(selector);
  const manifestEl = $('#manifest-url');
  const copyButton = $('#copy-manifest');
  const copyStatus = $('#copy-status');
  const grid = $('#channel-grid');
  const chips = $('#group-chips');
  const resultsCount = $('#results-count');
  const emptyState = $('#empty-state');
  const searchInput = $('#search-input');
  const statusSelect = $('#status-select');
  const clearButton = $('#clear-filters');

  manifestEl.textContent = manifestUrl;

  for (const link of document.querySelectorAll('[data-install]')) link.href = stremioInstallUrl;
  for (const link of document.querySelectorAll('[data-web]')) link.href = stremioWebUrl;

  const normalize = (value) =>
    String(value ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const helper = document.createElement('textarea');
    helper.value = text;
    helper.setAttribute('readonly', '');
    helper.style.position = 'fixed';
    helper.style.opacity = '0';
    document.body.appendChild(helper);
    helper.select();
    const ok = document.execCommand('copy');
    helper.remove();
    if (!ok) throw new Error('copy_failed');
  }

  copyButton.addEventListener('click', async () => {
    try {
      await copyText(manifestUrl);
      copyButton.textContent = 'Copiado!';
      copyStatus.textContent = 'URL copiada. Cole em Addons → Install from URL no Stremio.';
    } catch {
      copyStatus.textContent = 'Não foi possível copiar automaticamente. Selecione a URL acima e copie.';
    }
    window.setTimeout(() => {
      copyButton.textContent = 'Copiar';
    }, 2200);
  });

  let channels = [];
  let activeGroup = 'all';
  let searchIndex = new Map();

  function makeChip(label, count, value) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chip';
    button.dataset.group = value;
    button.setAttribute('aria-pressed', String(value === activeGroup));
    const text = document.createElement('span');
    text.textContent = label;
    const badge = document.createElement('small');
    badge.textContent = String(count);
    button.append(text, badge);
    button.addEventListener('click', () => {
      activeGroup = value;
      for (const chip of chips.querySelectorAll('.chip')) {
        const active = chip.dataset.group === activeGroup;
        chip.classList.toggle('is-active', active);
        chip.setAttribute('aria-pressed', String(active));
      }
      applyFilters();
    });
    return button;
  }

  function buildCard(channel) {
    const card = document.createElement('article');
    card.className = 'channel-card';
    card.dataset.id = channel.id;

    const thumb = document.createElement('div');
    thumb.className = 'channel-thumb';
    const img = document.createElement('img');
    img.src = channel.logo;
    img.alt = `Logo do canal ${channel.name}`;
    img.width = 320;
    img.height = 180;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.addEventListener('error', () => {
      if (img.src !== fallbackLogo) img.src = fallbackLogo;
    });
    const badge = document.createElement('span');
    badge.className = `status-badge${channel.status === 'unstable' ? ' is-unstable' : ''}`;
    badge.textContent = channel.status === 'unstable' ? 'Instável' : 'Estável';
    thumb.append(img, badge);

    const body = document.createElement('div');
    body.className = 'channel-body';
    const meta = document.createElement('span');
    meta.className = 'channel-meta';
    meta.textContent = `${String(channel.num).padStart(3, '0')} · ${channel.group}`;
    const title = document.createElement('h3');
    title.className = 'channel-name';
    title.textContent = channel.name;
    title.title = channel.name;
    const open = document.createElement('a');
    open.className = 'channel-open';
    open.href = `stremio:///detail/tv/${encodeURIComponent(channel.id)}`;
    open.textContent = 'Abrir no Stremio';
    open.setAttribute('aria-label', `Abrir ${channel.name} no Stremio`);
    body.append(meta, title, open);

    card.append(thumb, body);
    return card;
  }

  function applyFilters() {
    if (!channels.length) return;
    const tokens = normalize(searchInput.value).split(' ').filter(Boolean);
    const status = statusSelect.value;

    const filtered = channels.filter((channel) => {
      if (activeGroup !== 'all' && channel.groupSlug !== activeGroup) return false;
      if (status !== 'all' && channel.status !== status) return false;
      if (!tokens.length) return true;
      const haystack = searchIndex.get(channel.id);
      return tokens.every((token) => haystack.includes(token));
    });

    const fragment = document.createDocumentFragment();
    for (const channel of filtered) fragment.appendChild(buildCard(channel));
    grid.replaceChildren(fragment);

    const total = channels.length;
    resultsCount.textContent =
      filtered.length === total
        ? `Mostrando todos os ${total} canais`
        : `Mostrando ${filtered.length} de ${total} canais`;
    emptyState.hidden = filtered.length !== 0;
    grid.hidden = filtered.length === 0;
  }

  function clearFilters() {
    searchInput.value = '';
    statusSelect.value = 'all';
    activeGroup = 'all';
    for (const chip of chips.querySelectorAll('.chip')) {
      const active = chip.dataset.group === 'all';
      chip.classList.toggle('is-active', active);
      chip.setAttribute('aria-pressed', String(active));
    }
    applyFilters();
    searchInput.focus();
  }

  clearButton.addEventListener('click', clearFilters);
  let searchTimer = 0;
  searchInput.addEventListener('input', () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(applyFilters, 90);
  });
  statusSelect.addEventListener('change', applyFilters);

  function setStat(id, value) {
    const el = document.getElementById(id);
    if (el && Number.isFinite(value)) el.textContent = String(value);
  }

  async function init() {
    try {
      const response = await fetch(new URL('api/channels.json', pageUrl), { cache: 'no-cache' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      channels = Array.isArray(data.channels) ? data.channels : [];
      for (const channel of channels) {
        searchIndex.set(
          channel.id,
          normalize(`${channel.num} ${channel.name} ${channel.group} ${channel.slug}`),
        );
      }

      const allChip = makeChip('Todos', channels.length, 'all');
      allChip.classList.add('is-active');
      chips.replaceChildren(allChip);
      for (const group of data.groups || []) {
        chips.appendChild(makeChip(group.name, group.count, group.slug));
      }

      const stable = channels.filter((channel) => channel.status === 'live').length;
      const unstable = channels.filter((channel) => channel.status === 'unstable').length;
      setStat('stat-channels', channels.length);
      setStat('stat-groups', (data.groups || []).length);
      setStat('stat-stable', stable);
      setStat('stat-unstable', unstable);

      applyFilters();
    } catch (error) {
      console.error('[canaisbr] falha ao carregar canais:', error);
      resultsCount.textContent = 'Não foi possível carregar a lista de canais.';
      emptyState.hidden = false;
      emptyState.querySelector('strong').textContent = 'Falha ao carregar o catálogo.';
      emptyState.querySelector('span').textContent =
        'Recarregue a página. Se o problema continuar, verifique se o arquivo api/channels.json está publicado.';
      clearButton.hidden = true;
    }
  }

  init();
})();
