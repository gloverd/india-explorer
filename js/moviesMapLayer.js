// Movies Map Pin Layer — mutually exclusive with YouTube Videos layer so the map stays clean.
// Mounts inside #layer-section-media and renders into getOverlayGroup('movies').

const CLUSTER_SCREEN_PX = 24;
const SHOW_LABEL_ZOOM = 2.6;

export async function initMoviesMapLayer(app) {
  const ctx = app.getMapContext();
  if (!ctx) return;

  const movies = await app.loadJSON('data/movies.json');
  const layerGroup = ctx.getOverlayGroup('movies');
  const pinsGroup = layerGroup.append('g').attr('class', 'movies-pins-group');
  const pulseGroup = layerGroup.append('g').attr('class', 'movies-pulse-group');
  const tooltipEl = document.getElementById('map-tooltip');
  const d3 = window.d3;

  const mappedMovies = (Array.isArray(movies) ? movies : [])
    .filter((m) => typeof m.lat === 'number' && typeof m.lon === 'number')
    .map((m) => {
      const [px, py] = ctx.projection([m.lon, m.lat]);
      return { ...m, px, py };
    });

  let moviesVisible = false;
  let movieLabels = false;
  let filterAllowedIds = null;
  let previewMovie = null;
  let hoveredKey = null;
  let rafPending = false;
  let cbMovRef = null;
  let cbLblRef = null;

  function buildClusters(items, k) {
    const clusters = [];
    for (const m of items) {
      let target = null;
      for (const cl of clusters) {
        if (Math.hypot((cl.px - m.px) * k, (cl.py - m.py) * k) < CLUSTER_SCREEN_PX) {
          target = cl;
          break;
        }
      }
      if (target) {
        const n = target.items.length;
        target.px = (target.px * n + m.px) / (n + 1);
        target.py = (target.py * n + m.py) / (n + 1);
        target.items.push(m);
      } else {
        clusters.push({ px: m.px, py: m.py, items: [m] });
      }
    }
    return clusters;
  }

  function showTooltip(text) {
    if (!tooltipEl || app.getState().quizActive) return;
    tooltipEl.textContent = text;
    tooltipEl.hidden = false;
  }

  function hideTooltip() {
    if (!tooltipEl) return;
    tooltipEl.hidden = true;
  }

  function renderPulse() {
    pulseGroup.selectAll('*').remove();
    if (!previewMovie || app.getState().mode === '1911') return;
    if (typeof previewMovie.lat !== 'number' || typeof previewMovie.lon !== 'number') return;

    const k = ctx.getTransform().k || 1;
    const invScale = 1 / Math.pow(k, 0.75);
    const labelScale = 1 / Math.pow(k, 0.72);
    const [px, py] = ctx.projection([previewMovie.lon, previewMovie.lat]);
    const r = 8 * invScale;

    const g = pulseGroup
      .append('g')
      .attr('transform', `translate(${px}, ${py})`)
      .style('pointer-events', 'none');

    g.append('circle')
      .attr('class', 'movie-radar-ring')
      .attr('r', 18 * invScale);

    g.append('circle')
      .attr('class', 'movie-pin-circle')
      .attr('r', r);

    g.append('text')
      .attr('class', 'movie-pin-label is-pulse-label')
      .attr('y', r + 11 * labelScale)
      .style('font-size', `${(10.4 * labelScale).toFixed(2)}px`)
      .text(`${previewMovie.title} (${previewMovie.year})`);
  }

  function publishActivePins() {
    if (!app.setActiveMediaPins) return;
    if (moviesVisible) {
      const activeList = filterAllowedIds ? mappedMovies.filter((m) => filterAllowedIds.has(m.id)) : mappedMovies;
      app.setActiveMediaPins('movies', activeList);
    } else if (app.getActiveMediaPins?.().type === 'movies') {
      app.setActiveMediaPins(null, []);
    }
  }

  function render(shouldPublish = false) {
    pinsGroup.selectAll('*').remove();
    if (shouldPublish) publishActivePins();

    // When a Landmarks layer is active, landmarksLayer renders unified merged clusters
    if (!moviesVisible || app.getState().mode === '1911' || app.isLandmarksLayerOn?.()) return;

    const activeList = filterAllowedIds
      ? mappedMovies.filter((m) => filterAllowedIds.has(m.id))
      : mappedMovies;
    if (!activeList.length) return;

    const k = ctx.getTransform().k || 1;
    const invScale = 1 / Math.pow(k, 0.75);
    const labelScale = 1 / Math.pow(k, 0.72);
    const clusters = buildClusters(activeList, k);

    const nodes = pinsGroup
      .selectAll('g.movie-map-node')
      .data(clusters)
      .join('g')
      .attr('class', 'movie-map-pin')
      .attr('transform', (d) => `translate(${d.px}, ${d.py})`);

    nodes.each(function (d) {
      const g = d3.select(this);
      const count = d.items.length;
      const key = d.items.map((i) => i.id).join('|');

      if (count > 1) {
        g.append('circle')
          .attr('class', 'movie-cluster-circle')
          .attr('r', (count >= 4 ? 11.5 : 10) * invScale);

        g.append('text')
          .attr('class', 'video-cluster-count')
          .style('font-size', `${(9.8 * labelScale).toFixed(2)}px`)
          .text(String(count));

        g.on('pointerenter', () => {
          hoveredKey = key;
          showTooltip(`Movies (${count}): ${d.items.map((i) => i.title).join(' · ')}`);
        })
          .on('pointerleave', () => {
            if (hoveredKey === key) hoveredKey = null;
            hideTooltip();
          })
          .on('click', (event) => {
            event.stopPropagation();
            app.emit('cluster:open', {
              title: `${count} Movies`,
              movies: d.items,
            });
          });
      } else {
        const m = d.items[0];
        const r = 7.2 * invScale;
        g.append('circle')
          .attr('class', 'movie-pin-circle')
          .attr('r', r);
        g.append('text')
          .attr('class', 'movie-pin-glyph')
          .style('font-size', `${(8 * labelScale).toFixed(2)}px`)
          .text('M');

        const shouldLabel = movieLabels && k >= SHOW_LABEL_ZOOM;
        const lbl = g.append('text')
          .attr('class', 'movie-pin-label')
          .attr('y', r + 10 * labelScale)
          .style('font-size', `${(9.2 * labelScale).toFixed(2)}px`)
          .style('display', shouldLabel ? null : 'none')
          .text(m.title);

        g.on('pointerenter', () => {
          hoveredKey = key;
          lbl.style('display', null);
          showTooltip(`🎬 ${m.title} (${m.year}) · ${m.locationLabel || ''}`);
        })
          .on('pointerleave', () => {
            if (hoveredKey === key) hoveredKey = null;
            if (!shouldLabel) lbl.style('display', 'none');
            hideTooltip();
          })
          .on('click', (event) => {
            event.stopPropagation();
            app.emit('sidebar:openTab', { tab: 'movies', clusterMovieIds: [m.id] });
          });
      }
    });
  }

  // Mount "Movies" row inside the shared #layer-section-media created by videosMapLayer.js
  const mediaSection = document.getElementById('layer-section-media');
  if (mediaSection) {
    const cbLbl = app.el('input', {
      type: 'checkbox',
      checked: movieLabels,
      disabled: !moviesVisible,
      title: 'Show Movie labels',
      onChange: (e) => {
        movieLabels = e.target.checked;
        render();
      },
    });
    const cbMov = app.el('input', {
      type: 'checkbox',
      checked: moviesVisible,
      onChange: (e) => {
        moviesVisible = e.target.checked;
        cbLbl.disabled = !moviesVisible;
        if (moviesVisible) app.emit('mediaLayer:active', { layer: 'movies' });
        render(true);
      },
    });
    cbMovRef = cbMov;
    cbLblRef = cbLbl;

    mediaSection.append(
      app.el('div', { className: 'layer-row-split' },
        app.el('label', { className: 'layer-row' },
          cbMov,
          app.el('span', { className: 'pin-swatch', style: 'background:#6d28d9;' }),
          `Movies (${mappedMovies.length})`
        ),
        cbLbl
      )
    );
  }

  let lastZoomK = ctx.getTransform().k || 1;
  app.on('map:zoomChanged', ({ k }) => {
    const nextK = k || ctx.getTransform().k || 1;
    if (Math.abs(nextK - lastZoomK) < 0.001) return;
    lastZoomK = nextK;
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      render(false);
      renderPulse();
    });
  });
  app.on('movies:filterChanged', ({ visibleIds, isFiltered }) => {
    filterAllowedIds = isFiltered ? new Set(visibleIds) : null;
    if (moviesVisible) render(true);
  });
  app.on('mediaLayer:active', ({ layer }) => {
    if (layer !== 'movies' && moviesVisible) {
      moviesVisible = false;
      if (cbMovRef) cbMovRef.checked = false;
      if (cbLblRef) cbLblRef.disabled = true;
      render(true);
    }
  });
  app.on('preview:movie', (m) => {
    previewMovie = m || null;
    renderPulse();
  });
  app.on('landmarksLayer:toggled', () => render(false));
  app.on('mode:changed', () => {
    hoveredKey = null;
    previewMovie = null;
    render();
    renderPulse();
  });
}
