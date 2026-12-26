// [LOCK AFTER PHASE 5]
// Unified Search Bar querying Modern States/Cities, 1911 Historical Cities, and Curated Videos.
// Mounts into #search-mount; communicates exclusively via js/app.js event bus.

function normalizeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export async function initSearch(app) {
  const mount = document.getElementById('search-mount');
  if (!mount) return;

  const [places, cities1911, videos] = await Promise.all([
    app.loadJSON('data/places.json'),
    app.loadJSON('data/cities_1911.json'),
    app.loadJSON('data/videos.json'),
  ]);

  const el = app.el;
  const stateById = new Map(places.states.map((s) => [s.id, s]));
  const cityById = new Map(places.cities.map((c) => [c.id, c]));

  // Pre-build flat normalized indexes once for instant keystroke filtering
  const modernIndex = [
    ...places.states.map((s) => ({
      group: 'modern',
      type: 'state',
      id: s.id,
      title: s.name,
      sub: `${places.regions[s.region]?.label || ''} · State / UT`,
      haystack: normalizeText([
        s.name,
        s.shortName,
        s.transliteration,
        s.devanagari,
        s.localScript?.text,
        ...(s.historicalNames || []),
      ].join(' ')),
    })),
    ...places.cities.map((c) => {
      const st = stateById.get(c.stateId);
      return {
        group: 'modern',
        type: 'city',
        id: c.id,
        title: c.name,
        sub: `${st?.shortName || st?.name || ''} · ${c.category ? 'SITES' : `Tier ${c.tier}`}`,
        haystack: normalizeText([
          c.name,
          c.transliteration,
          c.devanagari,
          c.localScript?.text,
          st?.name,
          ...(c.historicalNames || []),
        ].join(' ')),
      };
    }),
  ];

  const histIndex = cities1911.map((c) => ({
    group: '1911',
    id: c.id,
    title: c.name1911,
    sub: c.name1911.toLowerCase() !== c.modernName.toLowerCase()
      ? `→ ${c.modernName} (${c.modernCountry})`
      : `${c.modernState}, ${c.modernCountry}`,
    haystack: normalizeText([
      c.name1911,
      c.modernName,
      c.modernState,
      c.modernCountry,
      c.region1911,
      c.industry1911,
    ].join(' ')),
  }));

  const videoIndex = (Array.isArray(videos) ? videos : []).map((v) => {
    const placeName = v.placeId === 'india'
      ? 'India'
      : (cityById.get(v.placeId)?.name || stateById.get(v.placeId)?.name || '');
    return {
      group: 'video',
      id: v.id,
      title: v.title,
      sub: `${v.channel}${v.duration ? ` · ${v.duration}` : ''}${placeName ? ` · ${placeName}` : ''}`,
      haystack: normalizeText([
        v.title,
        v.channel,
        v.locationLabel,
        placeName,
        ...(Array.isArray(v.tags) ? v.tags : []),
      ].join(' ')),
    };
  });

  let flatResults = [];
  let activeIdx = -1;

  const input = el('input', {
    type: 'search',
    className: 'search-input',
    placeholder: 'Search places, scripts, 1911, or videos… (/)',
    'aria-label': 'Search India Explorer',
    autocomplete: 'off',
  });

  const dropdown = el('div', {
    className: 'search-dropdown',
    role: 'listbox',
    hidden: true,
  });

  const wrapper = el('div', { className: 'search-box' }, input, dropdown);
  mount.replaceChildren(wrapper);

  function closeDropdown() {
    dropdown.hidden = true;
    activeIdx = -1;
  }

  function activateResult(item) {
    if (!item) return;
    closeDropdown();
    input.value = '';
    input.blur();

    if (item.group === 'modern') {
      if (app.getState().mode !== 'modern') app.emit('mode:set', 'modern');
      app.emit('sidebar:openTab', { tab: 'info' });
      app.emit('map:focusPlace', { type: item.type, id: item.id, zoom: true });
    } else if (item.group === '1911') {
      app.emit('sidebar:openTab', { tab: 'info' });
      app.emit('mode1911:focusCity', { id: item.id });
    } else if (item.group === 'video') {
      app.emit('sidebar:openTab', { tab: 'videos', highlightVideoId: item.id });
    }
  }

  function updateActiveHighlight() {
    dropdown.querySelectorAll('.search-item').forEach((node, idx) => {
      node.classList.toggle('is-active', idx === activeIdx);
      if (idx === activeIdx) node.scrollIntoView({ block: 'nearest' });
    });
  }

  function runSearch(rawQuery) {
    const q = normalizeText(rawQuery.trim());
    if (!q) {
      flatResults = [];
      closeDropdown();
      return;
    }

    const modernHits = modernIndex.filter((x) => x.haystack.includes(q)).slice(0, 6);
    const histHits = histIndex.filter((x) => x.haystack.includes(q)).slice(0, 5);
    const videoHits = videoIndex.filter((x) => x.haystack.includes(q)).slice(0, 6);

    flatResults = [...modernHits, ...histHits, ...videoHits];
    activeIdx = flatResults.length > 0 ? 0 : -1;

    if (flatResults.length === 0) {
      dropdown.replaceChildren(
        el('div', { className: 'search-empty' }, `No matches for "${rawQuery.trim()}"`)
      );
      dropdown.hidden = false;
      return;
    }

    const sections = [];
    let runningIdx = 0;

    const appendGroup = (label, items) => {
      if (!items.length) return;
      sections.push(el('div', { className: 'search-group-label' }, label));
      for (const item of items) {
        const idx = runningIdx++;
        sections.push(
          el('button', {
            type: 'button',
            className: `search-item${idx === activeIdx ? ' is-active' : ''}`,
            role: 'option',
            onMouseEnter: () => {
              activeIdx = idx;
              updateActiveHighlight();
            },
            onClick: () => activateResult(item),
          },
            el('span', { className: 'search-item-title' }, item.title),
            el('span', { className: 'search-item-sub' }, item.sub)
          )
        );
      }
    };

    appendGroup('Modern India', modernHits);
    appendGroup('1911 Historical Cities', histHits);
    appendGroup('Videos', videoHits);

    dropdown.replaceChildren(...sections);
    dropdown.hidden = false;
  }

  input.addEventListener('input', (e) => runSearch(e.target.value));
  input.addEventListener('focus', () => {
    if (input.value.trim()) runSearch(input.value);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeDropdown();
      input.blur();
    } else if (e.key === 'ArrowDown' && flatResults.length) {
      e.preventDefault();
      activeIdx = (activeIdx + 1) % flatResults.length;
      updateActiveHighlight();
    } else if (e.key === 'ArrowUp' && flatResults.length) {
      e.preventDefault();
      activeIdx = (activeIdx - 1 + flatResults.length) % flatResults.length;
      updateActiveHighlight();
    } else if (e.key === 'Enter' && flatResults.length && activeIdx >= 0) {
      e.preventDefault();
      activateResult(flatResults[activeIdx]);
    }
  });

  // Global "/" shortcut to jump to search
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    e.preventDefault();
    input.focus();
  });

  document.addEventListener('pointerdown', (e) => {
    if (!wrapper.contains(e.target)) closeDropdown();
  });
}
