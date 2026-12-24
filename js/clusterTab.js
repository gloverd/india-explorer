// Temporary "Cluster" Tab — displays 2-wide cards for any clicked landmark, video, or movie cluster.
// Hides cleanly when closed or when navigating away.

export async function initClusterTab(app) {
  const panel = document.getElementById('sidebar-cluster');
  const tabBtn = document.getElementById('tab-btn-cluster');
  const badge = document.getElementById('cluster-count-badge');
  if (!panel || !tabBtn) return;

  const places = await app.loadJSON('data/places.json');
  const cityById = new Map(places.cities.map((c) => [c.id, c]));
  const el = app.el;

  function closeClusterTab() {
    tabBtn.hidden = true;
    panel.hidden = true;
    panel.classList.remove('active');
    app.setActiveTab('info');
  }

  function renderCluster({ title = 'Cluster', landmarks = [], videos = [], movies = [], cityId = null }) {
    const total = landmarks.length + videos.length + movies.length;
    if (badge) badge.textContent = String(total);
    tabBtn.hidden = false;

    const city = cityId ? cityById.get(cityId) : null;
    const cards = [];

    for (const lm of landmarks) {
      cards.push(
        el('article', {
          className: `cluster-card${lm.unesco ? ' is-unesco' : ''}`,
          onClick: () => app.emit('landmark:focus', lm),
        },
          lm.image
            ? el('img', { className: 'cluster-card-img', src: lm.image, alt: lm.name, loading: 'lazy' })
            : el('div', { className: 'cluster-card-fallback' }, lm.unesco ? '◆' : '■'),
          el('div', { className: 'cluster-card-body' },
            el('span', { className: 'video-tag' }, lm.unesco ? 'UNESCO' : 'Landmark'),
            el('strong', { className: 'cluster-card-title' }, lm.name)
          )
        )
      );
    }

    for (const v of videos) {
      cards.push(
        el('article', {
          className: 'cluster-card',
          onClick: () => app.emit('sidebar:openTab', { tab: 'videos', highlightVideoId: v.id }),
        },
          el('img', {
            className: 'cluster-card-img',
            src: `https://i.ytimg.com/vi/${encodeURIComponent(v.id)}/hqdefault.jpg`,
            alt: v.title,
            loading: 'lazy',
          }),
          el('div', { className: 'cluster-card-body' },
            el('span', { className: 'video-tag' }, 'Video'),
            el('strong', { className: 'cluster-card-title' }, v.title)
          )
        )
      );
    }

    for (const m of movies) {
      cards.push(
        el('article', {
          className: 'cluster-card',
          onClick: () => app.emit('sidebar:openTab', { tab: 'movies', clusterMovieIds: [m.id] }),
        },
          el('div', { className: 'cluster-card-fallback' }, '🎬'),
          el('div', { className: 'cluster-card-body' },
            el('span', { className: 'video-tag' }, `Movie · ${m.year || ''}`),
            el('strong', { className: 'cluster-card-title' }, m.title)
          )
        )
      );
    }

    panel.replaceChildren(
      el('div', { className: 'info-article' },
        el('div', { className: 'videos-header' },
          el('div', {},
            el('h3', { className: 'videos-scope-title' }, title),
            el('p', { className: 'selection-meta' }, `${total} item${total === 1 ? '' : 's'} clustered`)
          ),
          el('button', { type: 'button', className: 'section-toggle-chip', onClick: closeClusterTab }, '× Close')
        ),
        city
          ? el('button', {
              type: 'button',
              className: 'pill-btn active',
              style: 'align-self:flex-start;',
              onClick: () => app.emit('map:focusPlace', { type: 'city', id: city.id, zoom: true }),
            }, `View ${city.name} Overview →`)
          : null,
        el('div', { className: 'cluster-grid-2' }, ...cards)
      )
    );

    app.setActiveTab('cluster');
  }

  app.on('cluster:open', renderCluster);
  // Also mirror landmark clusters into the clean 2-wide Cluster tab
  app.on('landmark:clusterSelected', ({ items, cityId }) => {
    const city = cityId ? cityById.get(cityId) : null;
    renderCluster({
      title: city ? `${city.name} (${items.length})` : `${items.length} Clustered Sites`,
      landmarks: items,
      cityId,
    });
  });
}
