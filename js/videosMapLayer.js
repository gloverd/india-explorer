// Optional Video Map Pin Layer with independent clustering (separate from Landmarks layer).
// Mounts into app.getMapContext().getOverlayGroup('videos') with zero edits to locked modules.

const CLUSTER_SCREEN_PX = 24;
const SHOW_LABEL_ZOOM = 2.6;

export async function initVideosMapLayer(app) {
  const ctx = app.getMapContext();
  if (!ctx) return;

  const [videos, places] = await Promise.all([
    app.loadJSON('data/videos.json'),
    app.loadJSON('data/places.json'),
  ]);

  const layerGroup = ctx.getOverlayGroup('videos');
  const pinsGroup = layerGroup.append('g').attr('class', 'video-pins-group');
  const pulseGroup = layerGroup.append('g').attr('class', 'video-pulse-group');
  const tooltipEl = document.getElementById('map-tooltip');
  const layerPanel = document.getElementById('layer-panel');
  const d3 = window.d3;

  const cityById = new Map(places.cities.map((c) => [c.id, c]));
  const stateById = new Map(places.states.map((s) => [s.id, s]));

  // General India videos cluster cleanly over Nepal so Delhi stays uncluttered
  const GENERAL_INDIA_COORDS = { lat: 28.3949, lon: 84.1240 };

  function resolveCoords(v) {
    if (!v) return null;
    let lat = typeof v.lat === 'number' ? v.lat : null;
    let lon = typeof v.lon === 'number' ? v.lon : null;
    if (lat === null || lon === null) {
      if (v.scope === 'general' || v.placeId === 'india') {
        lat = GENERAL_INDIA_COORDS.lat;
        lon = GENERAL_INDIA_COORDS.lon;
      } else {
        const city = cityById.get(v.placeId);
        if (city) {
          lat = city.lat;
          lon = city.lon;
        } else {
          const st = stateById.get(v.stateId || v.placeId);
          const cap = st?.capital ? cityById.get(st.capital) : null;
          if (cap) {
            lat = cap.lat;
            lon = cap.lon;
          }
        }
      }
    }
    return lat !== null && lon !== null ? { lat, lon } : null;
  }

  // Build list of mappable videos
  const mappedVideos = [];
  for (const v of Array.isArray(videos) ? videos : []) {
    const coords = resolveCoords(v);
    if (!coords) continue;
    const [px, py] = ctx.projection([coords.lon, coords.lat]);
    mappedVideos.push({ ...v, lat: coords.lat, lon: coords.lon, px, py });
  }

  let videosVisible = false;
  let videoLabels = false;
  let filterAllowedIds = null; // null = no filter active (show all non-hidden)
  let hoveredKey = null;
  let previewVideo = null;
  let tooltipTimer = null;
  let rafPending = false;
  let cbVidRef = null;
  let cbLblRef = null;

  function buildClusters(items, k) {
    const clusters = [];
    for (const v of items) {
      let target = null;
      for (const cl of clusters) {
        if (Math.hypot((cl.px - v.px) * k, (cl.py - v.py) * k) < CLUSTER_SCREEN_PX) {
          target = cl;
          break;
        }
      }
      if (target) {
        const n = target.items.length;
        target.px = (target.px * n + v.px) / (n + 1);
        target.py = (target.py * n + v.py) / (n + 1);
        target.items.push(v);
      } else {
        clusters.push({ px: v.px, py: v.py, items: [v] });
      }
    }
    return clusters;
  }

  function showTooltip(text) {
    clearTimeout(tooltipTimer);
    if (!tooltipEl || app.getState().quizActive) return;
    tooltipEl.textContent = text;
    tooltipEl.hidden = false;
    tooltipTimer = setTimeout(() => {
      if (hoveredKey && !app.getState().quizActive) {
        tooltipEl.textContent = text;
        tooltipEl.hidden = false;
      }
    }, 85);
  }

  function hideTooltip() {
    clearTimeout(tooltipTimer);
    if (!tooltipEl) return;
    tooltipEl.hidden = true;
  }

  function renderPulse() {
    pulseGroup.selectAll('*').remove();
    if (!previewVideo || app.getState().mode === '1911') return;
    const coords = resolveCoords(previewVideo);
    if (!coords) return;

    const k = ctx.getTransform().k || 1;
    const invScale = 1 / Math.pow(k, 0.75);
    const labelScale = 1 / Math.pow(k, 0.72);
    const [px, py] = ctx.projection([coords.lon, coords.lat]);
    const r = 8.2 * invScale;
    const tri = r * 0.45;

    const g = pulseGroup
      .append('g')
      .attr('class', 'video-pulse-marker')
      .attr('transform', `translate(${px}, ${py})`)
      .style('pointer-events', 'none');

    // Animated radar ring shrinking inward toward the pin to draw the eye
    g.append('circle')
      .attr('class', 'video-radar-ring')
      .attr('r', 18 * invScale);

    g.append('circle')
      .attr('class', 'video-pin-circle is-pulse-pin')
      .attr('r', r);

    g.append('path')
      .attr('class', 'video-pin-play')
      .attr('d', `M ${-tri * 0.6} ${-tri} L ${tri * 1.15} 0 L ${-tri * 0.6} ${tri} Z`);

    const label = previewVideo.locationLabel || (previewVideo.title.length > 28 ? `${previewVideo.title.slice(0, 26)}…` : previewVideo.title);
    g.append('text')
      .attr('class', 'video-pin-label is-pulse-label')
      .attr('y', r + 11 * labelScale)
      .style('font-size', `${(10.5 * labelScale).toFixed(2)}px`)
      .text(label);
  }

  function publishActivePins() {
    if (!app.setActiveMediaPins) return;
    if (videosVisible) {
      const visibleVids = mappedVideos.filter((v) => {
        if (filterAllowedIds) return filterAllowedIds.has(v.id);
        return app.storage ? !app.storage.isHidden(v.id) : true;
      });
      app.setActiveMediaPins('youtube', visibleVids);
    } else if (app.getActiveMediaPins?.().type === 'youtube') {
      app.setActiveMediaPins(null, []);
    }
  }

  function render(shouldPublish = false) {
    pinsGroup.selectAll('*').remove();
    if (shouldPublish) publishActivePins();

    // When a Landmarks layer is active, landmarksLayer renders unified merged clusters
    if (!videosVisible || app.getState().mode === '1911' || app.isLandmarksLayerOn?.()) return;

    const visibleVids = mappedVideos.filter((v) => {
      if (filterAllowedIds) return filterAllowedIds.has(v.id);
      return app.storage ? !app.storage.isHidden(v.id) : true;
    });
    if (!visibleVids.length) return;

    const k = ctx.getTransform().k || 1;
    const invScale = 1 / Math.pow(k, 0.75);
    const labelScale = 1 / Math.pow(k, 0.72);
    const clusters = buildClusters(visibleVids, k);

    const nodes = pinsGroup
      .selectAll('g.video-map-node')
      .data(clusters)
      .join('g')
      .attr('class', 'video-map-pin')
      .attr('transform', (d) => `translate(${d.px}, ${d.py})`);

    nodes.each(function (d) {
      const g = d3.select(this);
      const count = d.items.length;
      const key = d.items.map((i) => i.id).join('|');

      if (count > 1) {
        g.append('circle')
          .attr('class', 'video-cluster-circle')
          .attr('r', (count >= 4 ? 11.5 : 10) * invScale);

        g.append('text')
          .attr('class', 'video-cluster-count')
          .style('font-size', `${(9.8 * labelScale).toFixed(2)}px`)
          .text(String(count));

        const tip = `Videos (${count}): ${d.items.map((i) => i.title).join(' · ')}`;
        g.on('pointerenter', () => {
          hoveredKey = key;
          showTooltip(tip);
        })
          .on('pointerleave', () => {
            if (hoveredKey === key) hoveredKey = null;
            hideTooltip();
          })
          .on('click', (event) => {
            event.stopPropagation();
            app.emit('cluster:open', {
              title: `${count} YouTube Videos`,
              videos: d.items,
            });
          });
      } else {
        const v = d.items[0];
        const r = 7.4 * invScale;

        g.append('circle')
          .attr('class', 'video-pin-circle')
          .attr('r', r);

        // Crisp play triangle centered inside the badge
        const tri = r * 0.45;
        g.append('path')
          .attr('class', 'video-pin-play')
          .attr('d', `M ${-tri * 0.6} ${-tri} L ${tri * 1.15} 0 L ${-tri * 0.6} ${tri} Z`);

        const shouldShowLabel = videoLabels && k >= SHOW_LABEL_ZOOM;
        const shortLabel = v.locationLabel || (v.title.length > 26 ? `${v.title.slice(0, 24)}…` : v.title);
        const labelEl = g
          .append('text')
          .attr('class', 'video-pin-label')
          .attr('y', r + 10 * labelScale)
          .style('font-size', `${(9.2 * labelScale).toFixed(2)}px`)
          .style('display', shouldShowLabel ? null : 'none')
          .text(shortLabel);

        g.on('pointerenter', () => {
          hoveredKey = key;
          labelEl.style('display', null);
          showTooltip(`▶ ${v.title}${v.channel ? ` · ${v.channel}` : ''}`);
        })
          .on('pointerleave', () => {
            if (hoveredKey === key) hoveredKey = null;
            if (!shouldShowLabel) labelEl.style('display', 'none');
            hideTooltip();
          })
          .on('click', (event) => {
            event.stopPropagation();
            app.emit('sidebar:openTab', { tab: 'videos', highlightVideoId: v.id });
          });
      }
    });
  }

  // Mount "Videos" section into #layer-panel
  if (layerPanel) {
    const cbLbl = app.el('input', {
      type: 'checkbox',
      checked: videoLabels,
      disabled: !videosVisible,
      title: 'Show YouTube video labels',
      onChange: (e) => {
        videoLabels = e.target.checked;
        render();
      },
    });
    const cbVid = app.el('input', {
      type: 'checkbox',
      checked: videosVisible,
      onChange: (e) => {
        videosVisible = e.target.checked;
        cbLbl.disabled = !videosVisible;
        if (videosVisible) app.emit('mediaLayer:active', { layer: 'youtube' });
        render(true);
      },
    });
    cbVidRef = cbVid;
    cbLblRef = cbLbl;

    layerPanel.append(
      app.el('div', { className: 'layer-section', id: 'layer-section-media' },
        app.el('div', { className: 'layer-header-row' },
          app.el('h3', { className: 'layer-section-title' }, 'Media'),
          app.el('span', { className: 'layer-col-label' }, 'Labels')
        ),
        app.el('div', { className: 'layer-row-split' },
          app.el('label', { className: 'layer-row' },
            cbVid,
            app.el('span', { className: 'pin-swatch', style: 'background:#be123c;' }),
            `YouTube Videos (${mappedVideos.length})`
          ),
          cbLbl
        )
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
  app.on('storage:changed', () => render(true));
  app.on('landmarksLayer:toggled', () => render(false));
  app.on('videos:filterChanged', ({ visibleIds, isFiltered }) => {
    filterAllowedIds = isFiltered ? new Set(visibleIds) : null;
    if (videosVisible) render(true);
  });
  app.on('mediaLayer:active', ({ layer }) => {
    if (layer !== 'youtube' && videosVisible) {
      videosVisible = false;
      if (cbVidRef) cbVidRef.checked = false;
      if (cbLblRef) cbLblRef.disabled = true;
      render(true);
    }
  });
  app.on('preview:video', (v) => {
    previewVideo = v || null;
    renderPulse();
  });
  app.on('mode:changed', () => {
    hoveredKey = null;
    previewVideo = null;
    render();
    renderPulse();
  });
}
