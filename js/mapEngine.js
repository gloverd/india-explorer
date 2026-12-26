// [LOCK AFTER PHASE 1]
// Core D3 + TopoJSON SVG Map Engine for India Explorer.
// Communicates exclusively through js/app.js event bus & state store.

const WIDTH = 900;
const HEIGHT = 920;
const HOVER_DEBOUNCE_MS = 70;

const QUICK_ZOOMS = [
  { id: 'all', label: 'All', lon: null, lat: null, scale: 1 },
  { id: 'north', label: 'North', lon: 77.2, lat: 29.2, scale: 2.3 },
  { id: 'south', label: 'South', lon: 77.8, lat: 12.6, scale: 2.6 },
  { id: 'east', label: 'East', lon: 86.2, lat: 23.0, scale: 3.1 },
  { id: 'west', label: 'West', lon: 73.8, lat: 20.2, scale: 2.8 },
  { id: 'central', label: 'Central', lon: 79.4, lat: 22.8, scale: 3.2 },
  { id: 'northeast', label: 'NE', lon: 92.6, lat: 25.8, scale: 4.0 },
  { id: 'delhi', label: 'Delhi', lon: 77.21, lat: 28.61, scale: 8.5 },
];

export async function initMapEngine(app) {
  const d3 = window.d3;
  const topojson = window.topojson;
  if (!d3 || !topojson) {
    throw new Error('d3 or topojson-client failed to load from js/vendor/.');
  }

  const [topology, places] = await Promise.all([
    app.loadJSON('data/india_states.topo.json'),
    app.loadJSON('data/places.json'),
  ]);

  const statesGeo = topojson.feature(topology, topology.objects.states);
  const stateById = new Map(places.states.map((s) => [s.id, s]));
  const cityById = new Map(places.cities.map((c) => [c.id, c]));
  const regionColors = Object.fromEntries(
    Object.entries(places.regions).map(([k, v]) => [k, v.color])
  );

  // Calibrate projection to fit Modern India cleanly while keeping wide zoom bounds for 1911 mode
  const projection = d3.geoMercator().fitExtent(
    [[56, 48], [WIDTH - 56, HEIGHT - 48]],
    statesGeo
  );
  const path = d3.geoPath(projection);

  const canvasEl = document.getElementById('map-canvas');
  const tooltipEl = document.getElementById('map-tooltip');
  canvasEl.replaceChildren();

  const svg = d3
    .select(canvasEl)
    .append('svg')
    .attr('class', 'map-svg')
    .attr('viewBox', `0 0 ${WIDTH} ${HEIGHT}`)
    .attr('preserveAspectRatio', 'xMidYMid meet')
    .attr('role', 'img')
    .attr('aria-label', 'Interactive Map of India');

  // Background click target to deselect
  svg
    .append('rect')
    .attr('width', WIDTH)
    .attr('height', HEIGHT)
    .attr('fill', 'transparent')
    .on('click', () => {
      app.emit('map:click', { type: 'empty' });
    });

  const viewport = svg.append('g').attr('class', 'map-viewport');
  const modernLayer = viewport.append('g').attr('class', 'layer-modern');
  const overlaysRoot = viewport.append('g').attr('class', 'layer-overlays');
  const overlayMap = new Map();

  function getOverlayGroup(name) {
    if (!overlayMap.has(name)) {
      const g = overlaysRoot
        .append('g')
        .attr('class', `overlay-${name}`)
        .attr('data-overlay', name);
      overlayMap.set(name, g);
    }
    return overlayMap.get(name);
  }

  // --- Modern India Layers ---
  const statesGroup = modernLayer.append('g').attr('class', 'states-group');
  const stateLabelsGroup = modernLayer.append('g').attr('class', 'state-labels-group');
  const citiesGroup = modernLayer.append('g').attr('class', 'cities-group');

  // Debounced Hover Intent Controller (70ms)
  let hoverTimer = null;
  let clearTimer = null;
  let activeHover = null; // { type: 'state'|'city', id: string }

  function applyHoverVisuals(target) {
    activeHover = target;
    statesGroup
      .selectAll('.state-poly')
      .classed('is-hovered', (d) => target?.type === 'state' && d.properties.id === target.id);
    if (target?.type === 'state') {
      statesGroup
        .selectAll('.state-poly')
        .filter((d) => d.properties.id === target.id)
        .raise();
      const sel = app.getState().selected;
      const selStateId =
        sel?.mode === 'modern' ? (sel.type === 'state' ? sel.id : sel.parentStateId) : null;
      if (selStateId) {
        statesGroup
          .selectAll('.state-poly')
          .filter((d) => d.properties.id === selStateId)
          .raise();
      }
    }
    stateLabelsGroup
      .selectAll('.state-label')
      .classed('is-hovered', (d) => target?.type === 'state' && d.properties.id === target.id);
    citiesGroup
      .selectAll('.city-group')
      .classed('is-hovered', (d) => target?.type === 'city' && d.id === target.id);

    if (!tooltipEl) return;
    if (!target || app.getState().quizActive) {
      tooltipEl.hidden = true;
      return;
    }
    if (target.type === 'state') {
      const st = stateById.get(target.id);
      const reg = st ? places.regions[st.region]?.label : '';
      tooltipEl.textContent = st ? `${st.name} · ${reg}` : target.id;
      tooltipEl.hidden = false;
    } else if (target.type === 'city') {
      const city = cityById.get(target.id);
      const st = city ? stateById.get(city.stateId) : null;
      tooltipEl.textContent = city
        ? `${city.name}${st ? `, ${st.shortName || st.name}` : ''} (${city.category ? 'SITES' : `Tier ${city.tier}`})`
        : target.id;
      tooltipEl.hidden = false;
    }
  }

  function scheduleHover(type, id) {
    clearTimeout(clearTimer);
    if (activeHover && activeHover.type === type && activeHover.id === id) return;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => applyHoverVisuals({ type, id }), HOVER_DEBOUNCE_MS);
  }

  function scheduleHoverClear() {
    clearTimeout(hoverTimer);
    clearTimeout(clearTimer);
    clearTimer = setTimeout(() => applyHoverVisuals(null), HOVER_DEBOUNCE_MS);
  }

  // Render State Polygons
  const statePaths = statesGroup
    .selectAll('path.state-poly')
    .data(statesGeo.features)
    .join('path')
    .attr('class', 'state-poly')
    .attr('data-state-id', (d) => d.properties.id)
    .attr('data-region', (d) => d.properties.region)
    .attr('d', path)
    .attr('fill', (d) => regionColors[d.properties.region] || '#cbd5e1')
    .on('pointerenter', (_, d) => scheduleHover('state', d.properties.id))
    .on('pointerleave', scheduleHoverClear)
    .on('click', (event, d) => {
      event.stopPropagation();
      const st = stateById.get(d.properties.id);
      app.emit('map:click', {
        type: 'state',
        id: d.properties.id,
        name: st?.name || d.properties.name,
      });
    });

  // Render State Labels (positioned at largest-polygon centroid + optional fine offset)
  function getFeatureLabelPoint(feature) {
    const st = stateById.get(feature.properties.id);
    let targetGeom = feature;
    if (feature.geometry.type === 'MultiPolygon') {
      let bestPoly = feature.geometry.coordinates[0];
      let bestArea = -1;
      for (const coords of feature.geometry.coordinates) {
        const candidate = { type: 'Polygon', coordinates: coords };
        const area = path.area(candidate);
        if (area > bestArea) {
          bestArea = area;
          bestPoly = coords;
        }
      }
      targetGeom = { type: 'Polygon', coordinates: bestPoly };
    }
    const [cx, cy] = path.centroid(targetGeom);
    const [ox, oy] = st?.labelOffset || [0, 0];
    return [cx + ox, cy + oy];
  }

  const stateLabels = stateLabelsGroup
    .selectAll('text.state-label')
    .data(statesGeo.features)
    .join('text')
    .attr('class', 'state-label')
    .attr('data-state-id', (d) => d.properties.id)
    .attr('data-region', (d) => d.properties.region)
    .attr('x', (d) => getFeatureLabelPoint(d)[0])
    .attr('y', (d) => getFeatureLabelPoint(d)[1])
    .text((d) => stateById.get(d.properties.id)?.shortName || d.properties.name)
    .on('pointerenter', (_, d) => scheduleHover('state', d.properties.id))
    .on('pointerleave', scheduleHoverClear)
    .on('click', (event, d) => {
      event.stopPropagation();
      const st = stateById.get(d.properties.id);
      app.emit('map:click', {
        type: 'state',
        id: d.properties.id,
        name: st?.name || d.properties.name,
      });
    });

  // Render City Pins & Labels
  const pinRadiusByTier = { 1: 6.2, 2: 4.8, 3: 3.8 };
  const fontSizeByTier = { 1: 13.2, 2: 11.8, 3: 10.6 };
  const STATE_LABEL_BASE_PX = 13.5;
  const mobileFontBoost = window.matchMedia('(max-width: 768px)').matches ? 1.95 : 1;

  const cityGroups = citiesGroup
    .selectAll('g.city-group')
    .data(places.cities)
    .join('g')
    .attr('class', (d) => d.category ? `city-group cat-${d.category}` : `city-group tier-${d.tier}`)
    .attr('data-city-id', (d) => d.id)
    .attr('data-state-id', (d) => d.stateId)
    .attr('transform', (d) => {
      const [x, y] = projection([d.lon, d.lat]);
      return `translate(${x}, ${y})`;
    })
    .on('pointerenter', (_, d) => scheduleHover('city', d.id))
    .on('pointerleave', scheduleHoverClear)
    .on('click', (event, d) => {
      event.stopPropagation();
      app.emit('map:click', {
        type: 'city',
        id: d.id,
        name: d.name,
        parentStateId: d.stateId,
      });
    });

  cityGroups
    .append('circle')
    .attr('class', 'city-dot')
    .attr('r', (d) => pinRadiusByTier[d.tier] || 3.2);

  cityGroups
    .append('text')
    .attr('class', 'city-label')
    .attr('x', (d) => (pinRadiusByTier[d.tier] || 3.2) + 4)
    .attr('y', 3)
    .text((d) => d.name);

  // --- Zoom & Pan Controller ---
  let currentTransform = d3.zoomIdentity;

  function applyZoomScale(k) {
    const labelScale = (1 / Math.pow(k, 0.72)) * mobileFontBoost;
    const pinScale = 1 / Math.pow(k, 0.75);
    stateLabels.style('font-size', `${(STATE_LABEL_BASE_PX * labelScale).toFixed(2)}px`);
    cityGroups.selectAll('.city-dot').attr('r', (d) => (pinRadiusByTier[d.tier] || 3.8) * pinScale);
    cityGroups
      .selectAll('.city-label')
      .style('font-size', (d) => `${((fontSizeByTier[d.tier] || 10.4) * labelScale).toFixed(2)}px`)
      .attr('x', (d) => ((pinRadiusByTier[d.tier] || 3.8) + 4) * pinScale);
  }

  const zoom = d3
    .zoom()
    .scaleExtent([0.85, 24])
    .translateExtent([[-350, -250], [WIDTH + 350, HEIGHT + 260]])
    .on('zoom', (event) => {
      currentTransform = event.transform;
      viewport.attr('transform', currentTransform);
      applyZoomScale(currentTransform.k);
      app.emit('map:zoomChanged', {
        k: currentTransform.k,
        x: currentTransform.x,
        y: currentTransform.y,
      });
    });

  svg.call(zoom);
  applyZoomScale(1);

  function zoomToCoords(lon, lat, scale = 4) {
    const [px, py] = projection([lon, lat]);
    const tx = WIDTH / 2 - px * scale;
    const ty = HEIGHT / 2 - py * scale;
    const target = d3.zoomIdentity.translate(tx, ty).scale(scale);
    svg.transition().duration(550).call(zoom.transform, target);
  }

  function resetZoom() {
    svg.transition().duration(550).call(zoom.transform, d3.zoomIdentity);
  }

  // --- Quick Zoom Pill Bar ---
  const quickZoomBar = document.getElementById('quick-zoom-bar');
  if (quickZoomBar) {
    quickZoomBar.replaceChildren();
    QUICK_ZOOMS.forEach((preset, idx) => {
      const btn = app.el(
        'button',
        {
          type: 'button',
          className: `pill-btn${idx === 0 ? ' active' : ''}`,
          dataset: { zoomId: preset.id },
          onClick: () => {
            quickZoomBar.querySelectorAll('.pill-btn').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            if (preset.lon === null) resetZoom();
            else zoomToCoords(preset.lon, preset.lat, preset.scale);
          },
        },
        preset.label
      );
      quickZoomBar.append(btn);
    });
  }

  // --- Layer Controls UI & Sync ---
  const layersBtn = document.getElementById('layers-toggle-btn');
  const layerPanel = document.getElementById('layer-panel');
  if (layersBtn && layerPanel) {
    layersBtn.addEventListener('click', () => {
      const nextHidden = !layerPanel.hidden;
      layerPanel.hidden = nextHidden;
      layersBtn.setAttribute('aria-expanded', String(!nextHidden));
    });
  }

  const layerCheckboxes = {
    regions: {},
    stateLabels: null,
    cityLabels: null,
    cityPins: {},
  };

  function buildLayerPanel(layers) {
    if (!layerPanel) return;
    layerPanel.replaceChildren();

    // Collapsed States section: single "State Colors" checkbox + right-aligned "State Labels" checkbox
    const allRegionsOn = Object.values(layers.regions).every(Boolean);
    const cbStateColors = app.el('input', {
      type: 'checkbox',
      checked: allRegionsOn,
      onChange: (e) => {
        const checked = e.target.checked;
        app.setLayers((prev) => {
          for (const key of Object.keys(prev.regions)) {
            prev.regions[key] = checked;
          }
          return prev;
        });
      },
    });
    const cbStateLabels = app.el('input', {
      type: 'checkbox',
      checked: layers.stateLabels,
      title: 'Show state labels',
      onChange: (e) => app.setLayers((p) => ({ ...p, stateLabels: e.target.checked })),
    });
    layerCheckboxes.regions = { __all: cbStateColors };
    layerCheckboxes.stateLabels = cbStateLabels;

    const statesSection = app.el(
      'div',
      { className: 'layer-section' },
      app.el('div', { className: 'layer-header-row' },
        app.el('h3', { className: 'layer-section-title' }, 'States'),
        app.el('span', { className: 'layer-col-label' }, 'Labels')
      ),
      app.el('div', { className: 'layer-row-split' },
        app.el('label', { className: 'layer-row' }, cbStateColors, 'State Colors'),
        cbStateLabels
      )
    );

    // City Pins section with counts (base Tier 1/2/3 cities only, excluding extra categorized cities)
    const tierCounts = { 1: 0, 2: 0, 3: 0 };
    for (const c of places.cities) {
      if (!c.category && tierCounts[c.tier] !== undefined) tierCounts[c.tier] += 1;
    }
    const tierMeta = [
      { tier: 1, label: `Tier 1 Metros (${tierCounts[1]})`, color: 'var(--pin-t1)' },
      { tier: 2, label: `Tier 2 Capitals & Hubs (${tierCounts[2]})`, color: 'var(--pin-t2)' },
      { tier: 3, label: `Tier 3 Cultural Towns (${tierCounts[3]})`, color: 'var(--pin-t3)' },
    ];
    const pinsSection = app.el(
      'div',
      { className: 'layer-section' },
      app.el('h3', { className: 'layer-section-title' }, 'City Pins')
    );
    for (const tm of tierMeta) {
      const cb = app.el('input', {
        type: 'checkbox',
        checked: Boolean(layers.cityPins[tm.tier]),
        onChange: (e) => {
          app.setLayers((prev) => {
            prev.cityPins[tm.tier] = e.target.checked;
            return prev;
          });
        },
      });
      layerCheckboxes.cityPins[tm.tier] = cb;
      pinsSection.append(
        app.el(
          'label',
          { className: 'layer-row' },
          cb,
          app.el('span', { className: 'pin-swatch', style: `background:${tm.color}` }),
          tm.label
        )
      );
    }

    layerPanel.append(statesSection, pinsSection);
  }

  function syncLayerPanel(layers) {
    if (layerCheckboxes.regions.__all) {
      layerCheckboxes.regions.__all.checked = Object.values(layers.regions).every(Boolean);
    }
    if (layerCheckboxes.stateLabels) layerCheckboxes.stateLabels.checked = Boolean(layers.stateLabels);
    for (const [tier, cb] of Object.entries(layerCheckboxes.cityPins)) {
      cb.checked = Boolean(layers.cityPins[tier]);
    }
  }

  function applyLayersAndSelection() {
    const { layers, selected } = app.getState();

    // Regional visibility
    statePaths.classed('is-hidden-region', (d) => !layers.regions[d.properties.region]);

    // State selection hierarchy
    const activeStateId =
      selected?.mode === 'modern'
        ? selected.type === 'state'
          ? selected.id
          : selected.parentStateId
        : null;
    const hasSelection = Boolean(activeStateId);

    statePaths
      .classed('is-selected', (d) => d.properties.id === activeStateId)
      .classed('is-dimmed', (d) => hasSelection && d.properties.id !== activeStateId);

    // Raise selected state polygon to front so its dark border is never occluded by neighbors
    if (activeStateId) {
      statePaths.filter((d) => d.properties.id === activeStateId).raise();
      stateLabels.filter((d) => d.properties.id === activeStateId).raise();
    }

    // State labels visibility
    stateLabels
      .classed('is-hidden-region', (d) => !layers.regions[d.properties.region])
      .classed('is-selected', (d) => d.properties.id === activeStateId)
      .classed('is-dimmed', (d) => hasSelection && d.properties.id !== activeStateId)
      .style('display', (d) => {
        if (!layers.stateLabels || !layers.regions[d.properties.region]) return 'none';
        const st = stateById.get(d.properties.id);
        if (st?.hideLabelAtDefault && d.properties.id !== activeStateId) return 'none';
        return null;
      });

    // City pins & labels visibility + selection hierarchy
    const selectedCityId = selected?.mode === 'modern' && selected.type === 'city' ? selected.id : null;

    cityGroups
      .classed('is-primary', (d) => d.id === selectedCityId)
      .classed('is-secondary', (d) => Boolean(activeStateId && d.stateId === activeStateId && d.id !== selectedCityId))
      .classed('is-dimmed', (d) => hasSelection && d.stateId !== activeStateId)
      .style('display', (d) => {
        const st = stateById.get(d.stateId);
        if (st && !layers.regions[st.region]) return 'none';
        const isInActiveState = Boolean(activeStateId && d.stateId === activeStateId);
        if (isInActiveState) return null;
        return layers.cityPins[d.tier] ? null : 'none';
      });

    cityGroups.selectAll('.city-label').style('display', (d) => {
      if (d.id === selectedCityId) return null;
      return layers.cityLabels ? null : 'none';
    });

    // Raise primary city to front so pin & label never hide behind siblings
    if (selectedCityId) {
      cityGroups.filter((d) => d.id === selectedCityId).raise();
    }
  }

  // Subscribe to central bus events
  app.on('layers:changed', (layers) => {
    syncLayerPanel(layers);
    applyLayersAndSelection();
  });

  app.on('place:selected', () => {
    applyLayersAndSelection();
  });

  app.on('mode:changed', () => {
    applyHoverVisuals(null);
    applyLayersAndSelection();
  });

  app.on('quiz:stateChanged', ({ active }) => {
    if (active && tooltipEl) tooltipEl.hidden = true;
  });

  app.on('map:focusPlace', ({ type, id, zoom: shouldZoom = true }) => {
    if (type === 'state') {
      const feature = statesGeo.features.find((f) => f.properties.id === id);
      const st = stateById.get(id);
      if (!feature) return;
      app.selectPlace({ mode: 'modern', type: 'state', id, name: st?.name || feature.properties.name });
      if (shouldZoom) {
        const [[x0, y0], [x1, y1]] = path.bounds(feature);
        const dx = Math.max(x1 - x0, 40);
        const dy = Math.max(y1 - y0, 40);
        const k = Math.min(7, 0.72 / Math.max(dx / WIDTH, dy / HEIGHT));
        const tx = WIDTH / 2 - (k * (x0 + x1)) / 2;
        const ty = HEIGHT / 2 - (k * (y0 + y1)) / 2;
        svg.transition().duration(550).call(zoom.transform, d3.zoomIdentity.translate(tx, ty).scale(k));
      }
    } else if (type === 'city') {
      const city = cityById.get(id);
      if (!city) return;
      app.selectPlace({
        mode: 'modern',
        type: 'city',
        id: city.id,
        name: city.name,
        parentStateId: city.stateId,
      });
      if (shouldZoom) zoomToCoords(city.lon, city.lat, 5.5);
    }
  });

  app.on('map:zoomToCoords', ({ lon, lat, scale = 4.5 }) => {
    if (typeof lon === 'number' && typeof lat === 'number') {
      zoomToCoords(lon, lat, scale);
    }
  });

  app.on('map:resetZoom', () => resetZoom());

  app.on('map:flashEntity', ({ type, id, status }) => {
    const cls = status === 'correct' ? 'flash-correct' : 'flash-wrong';
    const sel =
      type === 'state'
        ? statesGroup.selectAll('.state-poly').filter((d) => d.properties.id === id)
        : citiesGroup.selectAll('.city-group').filter((d) => d.id === id).select('.city-dot');
    sel.classed('flash-correct', false).classed('flash-wrong', false);
    // Force reflow so repeat flashes re-trigger cleanly
    sel.each(function () {
      void this.getBoundingClientRect();
    });
    sel.classed(cls, true);
    setTimeout(() => sel.classed(cls, false), 700);
  });

  // Expose map context for Phase 3 (1911) and future overlays (e.g., Video Map / Landmarks)
  app.registerMapContext({
    svg,
    viewport,
    getOverlayGroup,
    projection,
    path,
    getTransform: () => currentTransform,
    zoomToCoords,
    resetZoom,
  });

  // Initial UI render
  buildLayerPanel(app.getState().layers);
  applyLayersAndSelection();
}
