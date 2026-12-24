// Movies Sidebar Tab — Genre + Platform filters (separating Amazon Prime US vs IN),
// 1-wide / 2-wide density toggle, hover radar pulse, and live filter -> map sync.

const PLATFORM_OPTIONS = [
  'All',
  'New Theatre Release',
  'Netflix',
  'Amazon Prime US',
  'Amazon Prime IN',
  'Apple',
  'HBO / Max',
  'YouTube',
  'Unknown',
];

export async function initSidebarMovies(app) {
  const panel = document.getElementById('sidebar-movies');
  const badge = document.getElementById('movie-count-badge');
  if (!panel) return;

  const [movies, places] = await Promise.all([
    app.loadJSON('data/movies.json'),
    app.loadJSON('data/places.json'),
  ]);

  const el = app.el;
  const stateById = new Map(places.states.map((s) => [s.id, s]));

  let genreFilter = 'all';
  let platformFilter = 'All';
  let decadeFilter = 'all'; // 'all' | '1980' | '1990' | '2000' | '2010' | '2020'
  let density = 'grid'; // 'list' | 'grid'
  let clusterMovieIds = null;

  const allGenres = [...new Set(
    (Array.isArray(movies) ? movies : []).flatMap((m) => Array.isArray(m.genres) ? m.genres : [])
  )].sort();

  function getPlatformsList(m) {
    const p = m.platforms || {};
    const list = [...(p.us || []), ...(p.in || [])];
    return list.length ? [...new Set(list)] : ['Unknown'];
  }

  function applyFilters(list) {
    return list.filter((m) => {
      if (genreFilter !== 'all' && !(m.genres || []).includes(genreFilter)) return false;
      if (platformFilter !== 'All' && !getPlatformsList(m).includes(platformFilter)) return false;
      if (decadeFilter !== 'all') {
        const y = Number(m.year);
        const start = Number(decadeFilter);
        if (!Number.isFinite(y) || y < start || y >= start + 10) return false;
      }
      return true;
    });
  }

  function buildMovieCard(m) {
    const st = stateById.get(m.stateId);
    const plats = getPlatformsList(m);
    const thumbBox = el('div', { className: 'movie-poster-fallback' },
      el('span', { className: 'movie-poster-year' }, String(m.year || '')),
      el('span', { className: 'movie-poster-init' }, (m.title || '?').charAt(0).toUpperCase())
    );
    if (m.coverImage) {
      const img = el('img', { src: m.coverImage, alt: m.title, loading: 'lazy' });
      img.addEventListener('error', () => {
        img.replaceWith(thumbBox);
      }, { once: true });
    }

    return el('article', {
      className: 'video-card movie-card',
      onPointerenter: () => app.emit('preview:movie', m),
      onPointerleave: () => app.emit('preview:movie', null),
    },
      m.coverImage ? el('div', { className: 'movie-poster-wrap' }, el('img', { src: m.coverImage, alt: m.title, loading: 'lazy' })) : thumbBox,
      el('div', { className: 'video-card-body' },
        el('div', { className: 'movie-title-row' },
          el('strong', { className: 'video-title-btn', style: 'cursor:default;' }, m.title),
          m.rating ? el('span', { className: 'movie-rating' }, m.rating) : null
        ),
        el('div', { className: 'video-channel' },
          `${m.year || ''} · ${m.language || ''}${m.locationLabel ? ` · ${m.locationLabel}` : ''}`
        ),
        m.description ? el('p', { className: 'movie-desc' }, m.description) : null,
        Array.isArray(m.actors) && m.actors.length
          ? el('div', { className: 'selection-meta', style: 'font-size:0.72rem;' }, `Cast: ${m.actors.join(', ')}`)
          : null,
        el('div', { className: 'video-tags' },
          st
            ? el('button', {
                type: 'button',
                className: 'video-state-chip',
                onClick: () => app.emit('map:focusPlace', { type: 'state', id: st.id, zoom: true }),
              }, st.shortName || st.name)
            : null,
          ...(m.genres || []).map((g) => el('span', { className: 'video-tag' }, g))
        ),
        el('div', { className: 'video-tags' },
          ...plats.map((p) => el('span', { className: 'platform-chip' }, p))
        ),
        m.wikipedia
          ? el('div', { className: 'video-actions' },
              el('a', {
                href: m.wikipedia,
                target: '_blank',
                rel: 'noopener noreferrer',
                className: 'video-action-btn',
                style: 'text-decoration:none;',
              }, 'Wikipedia ↗')
            )
          : null
      )
    );
  }

  function render() {
    const sel = app.getState().selected;
    let baseList = movies;
    let heading = 'All Movies';

    if (Array.isArray(clusterMovieIds) && clusterMovieIds.length > 0) {
      const set = new Set(clusterMovieIds);
      baseList = movies.filter((m) => set.has(m.id));
      heading = `Movie Cluster (${baseList.length})`;
    } else if (sel?.mode === 'modern' && sel.type === 'state') {
      baseList = movies.filter((m) => m.stateId === sel.id);
      heading = stateById.get(sel.id)?.name || sel.id;
    } else if (sel?.mode === 'modern' && sel.type === 'city') {
      const cityHits = movies.filter((m) => m.cityId === sel.id);
      baseList = cityHits.length ? cityHits : movies.filter((m) => m.stateId === sel.parentStateId);
      heading = sel.name || sel.id;
    }

    const visible = applyFilters(baseList);
    if (badge) {
      badge.textContent = String(visible.length);
      badge.hidden = visible.length === 0;
    }

    // Live sync filtered movies to the Movies map layer
    app.emit('movies:filterChanged', {
      visibleIds: applyFilters(movies).map((m) => m.id),
      isFiltered: genreFilter !== 'all' || platformFilter !== 'All' || decadeFilter !== 'all',
    });

    const densityToggle = el('div', { className: 'density-toggle', role: 'group', 'aria-label': 'Movie layout' },
      el('button', {
        type: 'button',
        className: `density-btn${density === 'list' ? ' active' : ''}`,
        title: '1 column',
        onClick: () => { density = 'list'; render(); },
      }, '☰'),
      el('button', {
        type: 'button',
        className: `density-btn${density === 'grid' ? ' active' : ''}`,
        title: '2 columns',
        onClick: () => { density = 'grid'; render(); },
      }, '⊞')
    );

    const header = el('div', { className: 'videos-header' },
      el('div', {},
        el('h3', { className: 'videos-scope-title' }, heading),
        el('p', { className: 'selection-meta' }, `${visible.length} movie${visible.length === 1 ? '' : 's'}`)
      ),
      el('div', { style: 'display:flex; gap:5px; align-items:center;' },
        densityToggle,
        clusterMovieIds
          ? el('button', {
              type: 'button',
              className: 'section-toggle-chip',
              onClick: () => { clusterMovieIds = null; render(); },
            }, 'Show all')
          : null
      )
    );

    const genreBar = el('div', { className: 'videos-filter-bar' },
      el('button', {
        type: 'button',
        className: `section-toggle-chip${genreFilter === 'all' ? ' active' : ''}`,
        onClick: () => { genreFilter = 'all'; render(); },
      }, 'All Genres'),
      ...allGenres.map((g) => el('button', {
        type: 'button',
        className: `section-toggle-chip${genreFilter === g ? ' active' : ''}`,
        onClick: () => { genreFilter = g; render(); },
      }, g))
    );

    const decadeBar = el('div', { className: 'videos-filter-bar' },
      ...[['all', 'All Years'], ['1980', '80s'], ['1990', '90s'], ['2000', '00s'], ['2010', '10s'], ['2020', '20s']].map(([val, lbl]) =>
        el('button', {
          type: 'button',
          className: `section-toggle-chip${decadeFilter === val ? ' active' : ''}`,
          onClick: () => { decadeFilter = val; render(); },
        }, lbl)
      )
    );

    const platBar = el('div', { className: 'videos-filter-bar videos-tag-bar' },
      ...PLATFORM_OPTIONS.map((p) => el('button', {
        type: 'button',
        className: `section-toggle-chip${platformFilter === p ? ' active' : ''}`,
        onClick: () => { platformFilter = p; render(); },
      }, p))
    );

    panel.replaceChildren(
      header,
      decadeBar,
      genreBar,
      platBar,
      visible.length
        ? el('div', { className: `videos-list${density === 'grid' ? ' is-grid-2' : ''}` }, ...visible.map(buildMovieCard))
        : el('div', { className: 'sidebar-empty', style: 'margin-top:12px;' }, el('p', {}, 'No movies match the current filter.'))
    );
  }

  app.on('place:selected', () => { clusterMovieIds = null; render(); });
  app.on('mode:changed', render);
  app.on('sidebar:tabChanged', ({ tab, clusterMovieIds: incoming }) => {
    if (tab === 'movies' && Array.isArray(incoming) && incoming.length > 0) {
      clusterMovieIds = incoming;
      render();
    }
  });

  render();
}
