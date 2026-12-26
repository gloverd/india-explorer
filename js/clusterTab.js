// Unified Cluster Renderer — displays clicked Landmark, YouTube Video, or Movie clusters
// directly inside the Overview tab (#sidebar-info), followed by the anchored City Overview below
// (no cramped 4th Cluster tab).

export async function initClusterTab(app) {
  const panel = document.getElementById('sidebar-info');
  if (!panel) return;

  const places = await app.loadJSON('data/places.json');
  const cityById = new Map(places.cities.map((c) => [c.id, c]));
  const el = app.el;

  function findClosestCity(items) {
    // First prefer explicit cityId on the clustered items
    for (const item of items) {
      if (item.cityId && cityById.has(item.cityId)) return cityById.get(item.cityId);
      if (item.placeId && cityById.has(item.placeId)) return cityById.get(item.placeId);
    }
    // Otherwise check coordinate proximity (~0.45 deg)
    const sample = items.find((i) => typeof i.lat === 'number' && typeof i.lon === 'number');
    if (!sample) return null;
    let best = null;
    let bestDist = 0.45;
    for (const c of places.cities) {
      const d = Math.hypot(c.lat - sample.lat, c.lon - sample.lon);
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    return best;
  }

  function renderCluster({ title = 'Cluster', landmarks = [], videos = [], movies = [], cityId = null }) {
    const allItems = [...landmarks, ...videos, ...movies];
    const total = allItems.length;
    const city = cityId ? cityById.get(cityId) : findClosestCity(allItems);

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
          m.coverImage
            ? el('img', { className: 'cluster-card-img', src: m.coverImage, alt: m.title, loading: 'lazy' })
            : el('div', { className: 'cluster-card-fallback' }, '🎬'),
          el('div', { className: 'cluster-card-body' },
            el('span', { className: 'video-tag' }, `Movie · ${m.year || ''}`),
            el('strong', { className: 'cluster-card-title' }, m.title)
          )
        )
      );
    }

    const cityNode = city && app.buildCityOverviewNode
      ? el('div', { className: 'cluster-city-divider' }, app.buildCityOverviewNode(city.id))
      : null;

    const heading = city ? `${city.name} · ${total} Clustered` : title;

    app.setActiveTab('info');
    panel.replaceChildren(
      el('div', { className: 'info-article' },
        el('header', { className: 'info-header' },
          el('div', { className: 'info-title-row' },
            el('h2', { className: 'info-title' }, heading),
            city
              ? el('div', { className: 'info-badges' },
                  city.category
                    ? el('span', { className: `info-badge site-badge cat-${city.category}` }, 'SITES')
                    : el('span', { className: `info-badge tier-badge tier-${city.tier}` }, `Tier ${city.tier}`)
                )
              : null
          ),
          el('p', { className: 'selection-meta' }, 'Click any item below to open it, or scroll down for the city overview.')
        ),
        el('div', { className: 'cluster-grid-2' }, ...cards),
        cityNode
      )
    );
    panel.scrollTop = 0;
  }

  app.on('cluster:open', renderCluster);
  app.on('landmark:clusterSelected', () => {
    app.setActiveTab('info');
  });
}
