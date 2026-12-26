// Optional Landmarks Overlay Layer (Unified Clustering: UNESCO Diamonds + State Landmark Squares + City-Anchored Clusters)
// Completely isolated from locked js/mapEngine.js — mounts into getOverlayGroup('landmarks')
// and appends its own "Landmarks" section into #layer-panel.

const CLUSTER_SCREEN_PX = 24;
const NEAR_CITY_PX = 20;
const SHOW_STANDALONE_LABEL_ZOOM = 2.0;
const SHOW_CITY_LABEL_ZOOM = 3.2;

const TIER_COLORS = {
  1: '#b91c1c',
  2: '#1d4ed8',
  3: '#0f766e',
};

const CAT_COLORS = {
  historic: '#64748b',
  hub: '#334155',
  nature: '#166534',
};

// Priority order matching Layers panel:
// T1 (1) > T2 (2) > T3 (3) > Historic+Temple (4) > Regional Hubs (5) > Nature & Scenic (6) > UNESCO (7) > State Landmark (8)
function getCityPriority(c) {
  if (c.category === 'historic') return 4;
  if (c.category === 'hub') return 5;
  if (c.category === 'nature') return 6;
  return c.tier || 3;
}

function getCityColor(c) {
  return c.category ? (CAT_COLORS[c.category] || '#64748b') : (TIER_COLORS[c.tier] || '#0f766e');
}

export async function initLandmarksLayer(app) {
  const ctx = app.getMapContext();
  if (!ctx) return;

  const places = await app.loadJSON('data/places.json');
  const layerGroup = ctx.getOverlayGroup('landmarks');
  const clusterGroup = layerGroup.append('g').attr('class', 'landmarks-cluster-group');
  const tempStateGroup = layerGroup.append('g').attr('class', 'temp-state-lm-group');
  const previewGroup = layerGroup.append('g').attr('class', 'preview-group');
  const focusGroup = layerGroup.append('g').attr('class', 'focused-landmark-group');

  const tooltipEl = document.getElementById('map-tooltip');
  const layerPanel = document.getElementById('layer-panel');
  const d3 = window.d3;

  let unescoVisible = false;
  let unescoLabels = true;
  let stateLmVisible = false;
  let stateLmLabels = false;
  let tempStateId = null;
  let hoveredKey = null;
  let activeFocus = null;
  let previewCityId = null;
  let previewLandmark = null;
  let tooltipTimer = null;

  const cityById = new Map(places.cities.map((c) => [c.id, c]));
  const unescoSites = [];
  const nonUnescoSites = [];
  const allByState = new Map();

  for (const st of places.states) {
    const list = [];
    for (const lm of st.landmarks || []) {
      if (typeof lm.lat !== 'number' || typeof lm.lon !== 'number') continue;
      const [px, py] = ctx.projection([lm.lon, lm.lat]);
      const obj = {
        id: `${st.id}:${lm.name}`,
        name: lm.name,
        description: lm.description || null,
        wikipedia: lm.wikipedia || null,
        image: lm.image || null,
        iconicIcon: lm.iconicIcon || null, // Phase 9 hook for modernist SVG/vector icons
        stateId: st.id,
        stateName: st.name,
        city: lm.city || null,
        cityId: lm.cityId || null,
        unesco: Boolean(lm.unesco),
        unescoYear: lm.unescoYear || null,
        lat: lm.lat,
        lon: lm.lon,
        px,
        py,
      };
      list.push(obj);
      if (obj.unesco) unescoSites.push(obj);
      else nonUnescoSites.push(obj);
    }
    allByState.set(st.id, list);
  }

  const cityPoints = places.cities.map((c) => {
    const [px, py] = ctx.projection([c.lon, c.lat]);
    return { ...c, px, py };
  });

  let visibleExtraCityIds = new Set();
  let rafZoomPending = false;

  function refreshVisibleExtraCities() {
    const next = new Set();
    document.querySelectorAll('.cities-group .city-group').forEach((node) => {
      if (node.style.display !== 'none') {
        const id = node.getAttribute('data-city-id');
        if (id) next.add(id);
      }
    });
    visibleExtraCityIds = next;
  }

  function findNearestVisibleCity(px, py, k) {
    const { layers } = app.getState();
    let best = null;
    let bestPrio = 999;
    let bestDist = NEAR_CITY_PX;
    for (const c of cityPoints) {
      if (!c.category && !layers.cityPins[c.tier]) continue;
      if (c.category && !visibleExtraCityIds.has(c.id)) continue;
      const d = Math.hypot((c.px - px) * k, (c.py - py) * k);
      if (d < NEAR_CITY_PX) {
        const prio = getCityPriority(c);
        if (prio < bestPrio || (prio === bestPrio && d < bestDist)) {
          bestPrio = prio;
          bestDist = d;
          best = c;
        }
      }
    }
    return best;
  }

  function isNearMappedCity(px, py, k) {
    return cityPoints.some((c) => Math.hypot((c.px - px) * k, (c.py - py) * k) < NEAR_CITY_PX);
  }

  // Unified greedy screen-space clustering across ALL active landmark subcategories
  function buildClusters(items, k) {
    const clusters = [];
    for (const s of items) {
      let target = null;
      for (const cl of clusters) {
        if (Math.hypot((cl.px - s.px) * k, (cl.py - s.py) * k) < CLUSTER_SCREEN_PX) {
          target = cl;
          break;
        }
      }
      if (target) {
        const n = target.items.length;
        target.px = (target.px * n + s.px) / (n + 1);
        target.py = (target.py * n + s.py) / (n + 1);
        target.items.push(s);
      } else {
        clusters.push({ px: s.px, py: s.py, items: [s] });
      }
    }

    // If a cluster overlaps a visible mapped city, snap it to that city's position & tier color
    for (const cl of clusters) {
      const city = findNearestVisibleCity(cl.px, cl.py, k);
      if (city) {
        cl.city = city;
        cl.px = city.px;
        cl.py = city.py;
      } else {
        cl.city = null;
      }
    }
    return clusters;
  }

  function drawLandmarkShape(g, isUnesco, size, extraClass = '') {
    if (isUnesco) {
      g.append('path')
        .attr('class', `unesco-diamond ${extraClass}`.trim())
        .attr('d', `M 0 ${-size} L ${size} 0 L 0 ${size} L ${-size} 0 Z`);
    } else {
      const side = size * 1.48;
      g.append('rect')
        .attr('class', `state-lm-square ${extraClass}`.trim())
        .attr('x', -side / 2)
        .attr('y', -side / 2)
        .attr('width', side)
        .attr('height', side)
        .attr('rx', size * 0.2);
    }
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

  function renderUnifiedLandmarks() {
    clusterGroup.selectAll('*').remove();
    const landmarksOn = unescoVisible || stateLmVisible;
    if (app.setLandmarksLayerOn) app.setLandmarksLayerOn(landmarksOn);
    if (!landmarksOn || app.getState().mode === '1911') return;

    const activeItems = [];
    if (unescoVisible) activeItems.push(...unescoSites.map((s) => ({ ...s, _kind: 'landmark' })));
    if (stateLmVisible) activeItems.push(...nonUnescoSites.map((s) => ({ ...s, _kind: 'landmark' })));

    // Merge active Media pins (YouTube OR Movies) into the same cluster pass so nothing overlaps!
    const media = app.getActiveMediaPins ? app.getActiveMediaPins() : { type: null, items: [] };
    if (media && Array.isArray(media.items) && media.items.length > 0) {
      for (const m of media.items) {
        activeItems.push({ ...m, _kind: media.type });
      }
    }
    if (!activeItems.length) return;

    const k = ctx.getTransform().k || 1;
    const invScale = 1 / Math.pow(k, 0.75);
    const mobileFontBoost = window.matchMedia('(max-width: 768px)').matches ? 1.85 : 1;
    const labelScale = (1 / Math.pow(k, 0.72)) * mobileFontBoost;
    const cityLabelsOn = Boolean(app.getState().layers.cityLabels);
    const clusters = buildClusters(activeItems, k);

    const nodes = clusterGroup
      .selectAll('g.landmark-cluster-node')
      .data(clusters)
      .join('g')
      .attr('class', 'unesco-pin')
      .attr('transform', (d) => `translate(${d.px}, ${d.py})`);

    nodes.each(function (d) {
      const g = d3.select(this);
      const count = d.items.length;
      const key = d.items.map((i) => i.id).join('|');
      const hasCityAnchor = Boolean(d.city);

      const iconicItems = d.items.filter((i) => i._kind === 'landmark' && i.iconicIcon);
      const singleIconSite = iconicItems.length === 1 ? iconicItems[0] : null;

      if (singleIconSite && k >= 2.2) {
        // Show the sole iconic landmark SVG instead of a generic cluster dot!
        const iconSz = 26 * invScale;
        g.append('image')
          .attr('href', singleIconSite.iconicIcon)
          .attr('x', -iconSz / 2)
          .attr('y', -iconSz / 2)
          .attr('width', iconSz)
          .attr('height', iconSz);

        // If additional items share this cluster, show a tiny count badge on the corner
        if (count > 1) {
          g.append('circle')
            .attr('class', 'iconic-corner-badge')
            .attr('cx', iconSz * 0.36)
            .attr('cy', -iconSz * 0.34)
            .attr('r', 6.2 * invScale)
            .style('fill', hasCityAnchor ? getCityColor(d.city) : '#b45309');
          g.append('text')
            .attr('class', 'unesco-cluster-count')
            .attr('x', iconSz * 0.36)
            .attr('y', -iconSz * 0.34)
            .style('font-size', `${(7.8 * labelScale).toFixed(2)}px`)
            .text(String(count));
        }

        const labelEnabled = singleIconSite.unesco ? unescoLabels : stateLmLabels;
        const nearCity = hasCityAnchor || isNearMappedCity(singleIconSite.px, singleIconSite.py, k);
        const shouldShowLabel =
          labelEnabled &&
          (nearCity
            ? (!cityLabelsOn && k >= SHOW_STANDALONE_LABEL_ZOOM) || k >= SHOW_CITY_LABEL_ZOOM
            : k >= SHOW_STANDALONE_LABEL_ZOOM);

        const iconLabelEl = g
          .append('text')
          .attr('class', singleIconSite.unesco ? 'unesco-label' : 'state-lm-label')
          .attr('y', iconSz / 2 + 9.5 * labelScale)
          .style('font-size', `${(9.4 * labelScale).toFixed(2)}px`)
          .style('display', shouldShowLabel ? null : 'none')
          .text(singleIconSite.name.replace(/ Group of Monuments| Complex| National Park/g, ''));

        const lmsInCluster = d.items.filter((i) => i._kind === 'landmark');
        const vidsInCluster = d.items.filter((i) => i._kind === 'youtube');
        const movsInCluster = d.items.filter((i) => i._kind === 'movies');
        const tipText = count > 1
          ? `${hasCityAnchor ? d.city.name : singleIconSite.name} (${count}): ${d.items.map((i) => i.name || i.title).join(' · ')}`
          : `${singleIconSite.unesco ? 'UNESCO: ' : ''}${singleIconSite.name} · ${singleIconSite.stateName}`;

        g.on('pointerenter', () => {
          hoveredKey = key;
          iconLabelEl.style('display', null);
          showTooltip(tipText);
        })
          .on('pointerleave', () => {
            if (hoveredKey === key) hoveredKey = null;
            if (!shouldShowLabel) iconLabelEl.style('display', 'none');
            hideTooltip();
          })
          .on('click', (event) => {
            event.stopPropagation();
            activeFocus = null;
            renderFocusedPin();
            if (count === 1 && !hasCityAnchor) {
              app.emit('landmark:focus', singleIconSite);
            } else if (vidsInCluster.length > 0 || movsInCluster.length > 0) {
              app.emit('cluster:open', {
                title: hasCityAnchor ? `${d.city.name} (${count})` : `${count} Clustered Items`,
                landmarks: lmsInCluster,
                videos: vidsInCluster,
                movies: movsInCluster,
                cityId: d.city?.id || null,
              });
            } else {
              const [lon, lat] = ctx.projection.invert([d.px, d.py]);
              app.emit('landmark:clusterSelected', {
                items: lmsInCluster,
                cityId: d.city?.id || null,
                lon,
                lat,
                nextScale: Math.min(12, Math.max(k * 2.1, 4.8)),
              });
            }
          });
      } else if (count > 1 || hasCityAnchor) {
        const lmsInCluster = d.items.filter((i) => i._kind === 'landmark');
        const vidsInCluster = d.items.filter((i) => i._kind === 'youtube');
        const movsInCluster = d.items.filter((i) => i._kind === 'movies');

        // Priority color: City > UNESCO > State Landmark > YouTube > Movie
        const badgeFill = hasCityAnchor
          ? getCityColor(d.city)
          : lmsInCluster.some((i) => i.unesco)
            ? '#b45309'
            : lmsInCluster.length > 0
              ? '#0f766e'
              : vidsInCluster.length > 0
                ? '#9f1239'
                : '#5b21b6';

        g.append('circle')
          .attr('class', 'unesco-cluster-circle')
          .attr('r', (count >= 4 ? 11.8 : count > 1 ? 10.2 : 8.8) * invScale)
          .style('fill', badgeFill);

        g.append('text')
          .attr('class', 'unesco-cluster-count')
          .style('font-size', `${(10 * labelScale).toFixed(2)}px`)
          .text(String(count));

        const tipPrefix = hasCityAnchor ? `${d.city.name} (${count}): ` : `Cluster (${count}): `;
        const tipText = tipPrefix + d.items.map((i) => i.name || i.title).join(' · ');

        g.on('pointerenter', () => {
          hoveredKey = key;
          showTooltip(tipText);
        })
          .on('pointermove', () => {
            if (!tooltipEl.hidden) return;
            showTooltip(tipText);
          })
          .on('pointerleave', () => {
            if (hoveredKey === key) hoveredKey = null;
            hideTooltip();
          })
          .on('click', (event) => {
            event.stopPropagation();
            activeFocus = null;
            renderFocusedPin();
            if (vidsInCluster.length > 0 || movsInCluster.length > 0) {
              app.emit('cluster:open', {
                title: hasCityAnchor ? `${d.city.name} (${count})` : `${count} Clustered Items`,
                landmarks: lmsInCluster,
                videos: vidsInCluster,
                movies: movsInCluster,
                cityId: d.city?.id || null,
              });
            } else {
              const [lon, lat] = ctx.projection.invert([d.px, d.py]);
              const nextScale = Math.min(12, Math.max(k * 2.1, 4.8));
              app.emit('landmark:clusterSelected', {
                items: lmsInCluster,
                cityId: d.city?.id || null,
                lon,
                lat,
                nextScale,
              });
            }
          });
      } else {
        const site = d.items[0];
        if (site._kind === 'youtube') {
          const r = 7.4 * invScale;
          g.append('circle').attr('class', 'video-pin-circle').attr('r', r);
          const tri = r * 0.45;
          g.append('path').attr('class', 'video-pin-play').attr('d', `M ${-tri * 0.6} ${-tri} L ${tri * 1.15} 0 L ${-tri * 0.6} ${tri} Z`);
          g.on('pointerenter', () => showTooltip(`▶ ${site.title}`))
            .on('pointerleave', hideTooltip)
            .on('click', (event) => {
              event.stopPropagation();
              app.emit('sidebar:openTab', { tab: 'videos', highlightVideoId: site.id });
            });
          return;
        }
        if (site._kind === 'movies') {
          const r = 7.2 * invScale;
          g.append('circle').attr('class', 'movie-pin-circle').attr('r', r);
          g.append('text').attr('class', 'movie-pin-glyph').style('font-size', `${(8 * labelScale).toFixed(2)}px`).text('M');
          g.on('pointerenter', () => showTooltip(`🎬 ${site.title} (${site.year})`))
            .on('pointerleave', hideTooltip)
            .on('click', (event) => {
              event.stopPropagation();
              app.emit('sidebar:openTab', { tab: 'movies', clusterMovieIds: [site.id] });
            });
          return;
        }
        const size = (site.unesco ? 6 : 5.4) * invScale;
        if (site.iconicIcon && k >= 3.2) {
          // Phase 9: render modernist iconic SVG landmark icon when unclustered & zoomed in
          const iconSz = 26 * invScale;
          g.append('image')
            .attr('href', site.iconicIcon)
            .attr('x', -iconSz / 2)
            .attr('y', -iconSz / 2)
            .attr('width', iconSz)
            .attr('height', iconSz);
        } else {
          drawLandmarkShape(g, site.unesco, size);
        }

        const labelEnabled = site.unesco ? unescoLabels : stateLmLabels;
        const nearCity = isNearMappedCity(site.px, site.py, k);
        const shouldShowLabel =
          labelEnabled &&
          (nearCity
            ? (!cityLabelsOn && k >= SHOW_STANDALONE_LABEL_ZOOM) || k >= SHOW_CITY_LABEL_ZOOM
            : k >= SHOW_STANDALONE_LABEL_ZOOM);

        const labelEl = g
          .append('text')
          .attr('class', site.unesco ? 'unesco-label' : 'state-lm-label')
          .attr('y', size + 9.5 * labelScale)
          .style('font-size', `${(9.4 * labelScale).toFixed(2)}px`)
          .style('display', shouldShowLabel ? null : 'none')
          .text(site.name.replace(/ Group of Monuments| Complex| National Park/g, ''));

        g.on('pointerenter', () => {
          hoveredKey = key;
          labelEl.style('display', null);
          const yr = site.unescoYear ? ` (${site.unescoYear})` : '';
          showTooltip(`${site.unesco ? 'UNESCO: ' : ''}${site.name}${yr} · ${site.stateName}`);
        })
          .on('pointerleave', () => {
            if (hoveredKey === key) hoveredKey = null;
            if (!shouldShowLabel) labelEl.style('display', 'none');
            hideTooltip();
          })
          .on('click', (event) => {
            event.stopPropagation();
            app.emit('landmark:focus', site);
          });
      }
    });
  }

  // Temporary "Show on map" toggle scoped to the currently viewed state
  function renderTempState() {
    tempStateGroup.selectAll('*').remove();
    if (!tempStateId || app.getState().mode === '1911') return;
    const items = allByState.get(tempStateId) || [];
    if (!items.length) return;

    const k = ctx.getTransform().k || 1;
    const invScale = 1 / Math.pow(k, 0.75);
    const mobileFontBoost = window.matchMedia('(max-width: 768px)').matches ? 1.85 : 1;
    const labelScale = (1 / Math.pow(k, 0.72)) * mobileFontBoost;
    const size = 6.0 * invScale;

    const nodes = tempStateGroup
      .selectAll('g.temp-lm-node')
      .data(items)
      .join('g')
      .attr('class', 'unesco-pin')
      .attr('transform', (d) => `translate(${d.px}, ${d.py})`);

    nodes.each(function (site, idx) {
      const g = d3.select(this);
      drawLandmarkShape(g, site.unesco, size);

      const tooCloseToPrev = items.some((other, oi) => {
        if (oi >= idx) return false;
        return Math.hypot((other.px - site.px) * k, (other.py - site.py) * k) < 34;
      });
      const showLabel = k >= 2.2 && !tooCloseToPrev;

      const labelEl = g
        .append('text')
        .attr('class', site.unesco ? 'unesco-label' : 'state-lm-label')
        .attr('y', size + 9.5 * labelScale)
        .style('font-size', `${(9.4 * labelScale).toFixed(2)}px`)
        .style('display', showLabel ? null : 'none')
        .text(site.name.replace(/ Group of Monuments| Complex| National Park/g, ''));

      g.on('pointerenter', () => {
        hoveredKey = site.id;
        labelEl.style('display', null);
        showTooltip(`${site.unesco ? 'UNESCO: ' : ''}${site.name}`);
      })
        .on('pointerleave', () => {
          if (hoveredKey === site.id) hoveredKey = null;
          if (!showLabel) labelEl.style('display', 'none');
          hideTooltip();
        })
        .on('click', (event) => {
          event.stopPropagation();
          app.emit('landmark:focus', site);
        });
    });
  }

  function renderPreview() {
    previewGroup.selectAll('*').remove();
    if (app.getState().mode === '1911') return;

    const k = ctx.getTransform().k || 1;
    const invScale = 1 / Math.pow(k, 0.75);
    const mobileFontBoost = window.matchMedia('(max-width: 768px)').matches ? 1.85 : 1;
    const labelScale = (1 / Math.pow(k, 0.72)) * mobileFontBoost;

    if (previewCityId) {
      const city = cityById.get(previewCityId);
      if (city) {
        const [px, py] = ctx.projection([city.lon, city.lat]);
        const r = (city.tier === 1 ? 6.2 : city.tier === 2 ? 4.8 : 3.8) * invScale;
        const g = previewGroup
          .append('g')
          .attr('class', 'preview-city-pin')
          .attr('transform', `translate(${px}, ${py})`)
          .style('pointer-events', 'none');

        g.append('circle')
          .attr('class', 'preview-city-halo')
          .attr('r', r + 5.5 * invScale);

        g.append('circle')
          .attr('class', `preview-city-dot tier-${city.tier}`)
          .attr('r', r + 1.2 * invScale);

        g.append('text')
          .attr('class', 'preview-city-label')
          .attr('x', (r + 5) * invScale)
          .attr('y', 3 * labelScale)
          .style('font-size', `${(13.2 * labelScale).toFixed(2)}px`)
          .text(city.name);
      }
    }

    if (previewLandmark && typeof previewLandmark.lat === 'number' && typeof previewLandmark.lon === 'number') {
      const [px, py] = ctx.projection([previewLandmark.lon, previewLandmark.lat]);
      const size = 7.2 * invScale;
      const g = previewGroup
        .append('g')
        .attr('class', 'preview-landmark-pin')
        .attr('transform', `translate(${px}, ${py})`)
        .style('pointer-events', 'none');

      g.append('circle')
        .attr('class', previewLandmark.unesco ? 'focused-landmark-halo' : 'preview-sq-halo')
        .attr('r', 12 * invScale);

      drawLandmarkShape(g, Boolean(previewLandmark.unesco), size, 'is-preview');

      g.append('text')
        .attr('class', previewLandmark.unesco ? 'unesco-label is-focused' : 'state-lm-label is-focused')
        .attr('y', size + 11 * labelScale)
        .style('font-size', `${(10.8 * labelScale).toFixed(2)}px`)
        .text(previewLandmark.name);
    }
  }

  function renderFocusedPin() {
    focusGroup.selectAll('*').remove();
    if (!activeFocus || app.getState().mode === '1911') return;
    if (typeof activeFocus.lat !== 'number' || typeof activeFocus.lon !== 'number') return;

    const k = ctx.getTransform().k || 1;
    const invScale = 1 / Math.pow(k, 0.75);
    const mobileFontBoost = window.matchMedia('(max-width: 768px)').matches ? 1.85 : 1;
    const labelScale = (1 / Math.pow(k, 0.72)) * mobileFontBoost;
    const [px, py] = ctx.projection([activeFocus.lon, activeFocus.lat]);
    const size = 7.4 * invScale;

    const g = focusGroup
      .append('g')
      .attr('class', 'focused-landmark-pin')
      .attr('transform', `translate(${px}, ${py})`);

    g.append('circle')
      .attr('class', activeFocus.unesco ? 'focused-landmark-halo' : 'preview-sq-halo')
      .attr('r', 12 * invScale);

    drawLandmarkShape(g, Boolean(activeFocus.unesco), size, 'is-focused');

    g.append('text')
      .attr('class', activeFocus.unesco ? 'unesco-label is-focused' : 'state-lm-label is-focused')
      .attr('y', size + 11.5 * labelScale)
      .style('font-size', `${(11.2 * labelScale).toFixed(2)}px`)
      .text(activeFocus.name);
  }

  function renderAll() {
    renderUnifiedLandmarks();
    renderTempState();
    renderPreview();
    renderFocusedPin();
  }

  // Append "Landmarks" section with right-aligned "Labels" column directly into #layer-panel
  if (layerPanel) {
    const cbUnescoLbl = app.el('input', {
      type: 'checkbox',
      checked: unescoLabels,
      disabled: !unescoVisible,
      title: 'Show UNESCO labels',
      onChange: (e) => {
        unescoLabels = e.target.checked;
        renderUnifiedLandmarks();
      },
    });
    const cbUnesco = app.el('input', {
      type: 'checkbox',
      checked: unescoVisible,
      onChange: (e) => {
        unescoVisible = e.target.checked;
        cbUnescoLbl.disabled = !unescoVisible;
        renderUnifiedLandmarks();
      },
    });

    const cbStateLmLbl = app.el('input', {
      type: 'checkbox',
      checked: stateLmLabels,
      disabled: !stateLmVisible,
      title: 'Show State Landmark labels',
      onChange: (e) => {
        stateLmLabels = e.target.checked;
        renderUnifiedLandmarks();
      },
    });
    const cbStateLm = app.el('input', {
      type: 'checkbox',
      checked: stateLmVisible,
      onChange: (e) => {
        stateLmVisible = e.target.checked;
        cbStateLmLbl.disabled = !stateLmVisible;
        renderUnifiedLandmarks();
      },
    });

    const section = app.el(
      'div',
      { className: 'layer-section' },
      app.el('div', { className: 'layer-header-row' },
        app.el('h3', { className: 'layer-section-title' }, 'Landmarks'),
        app.el('span', { className: 'layer-col-label' }, 'Labels')
      ),
      app.el('div', { className: 'layer-row-split' },
        app.el('label', { className: 'layer-row' },
          cbUnesco,
          app.el('span', { className: 'pin-swatch', style: 'background:#d97706; transform:rotate(45deg); border-radius:1px;' }),
          `UNESCO (${unescoSites.length})`
        ),
        cbUnescoLbl
      ),
      app.el('div', { className: 'layer-row-split' },
        app.el('label', { className: 'layer-row' },
          cbStateLm,
          app.el('span', { className: 'pin-swatch', style: 'background:#0f766e; border-radius:2px;' }),
          `State Landmarks (${nonUnescoSites.length})`
        ),
        cbStateLmLbl
      )
    );
    layerPanel.append(section);
  }

  let lastZoomK = ctx.getTransform().k || 1;

  function renderAllThrottled(payload) {
    const nextK = payload?.k || ctx.getTransform().k || 1;
    // Pan-only drags do not change zoom scale — GPU transform handles them at 0ms JS cost
    if (Math.abs(nextK - lastZoomK) < 0.001) return;
    lastZoomK = nextK;
    if (rafZoomPending) return;
    rafZoomPending = true;
    requestAnimationFrame(() => {
      rafZoomPending = false;
      renderAll();
    });
  }

  setTimeout(refreshVisibleExtraCities, 0);

  app.on('map:zoomChanged', renderAllThrottled);
  app.on('layers:changed', () => {
    setTimeout(() => {
      refreshVisibleExtraCities();
      renderUnifiedLandmarks();
    }, 0);
  });
  app.on('place:selected', (sel) => {
    if (!sel) {
      activeFocus = null;
      renderFocusedPin();
    }
    setTimeout(refreshVisibleExtraCities, 0);
  });
  app.on('mediaPins:changed', renderUnifiedLandmarks);
  app.on('mode:changed', () => {
    hoveredKey = null;
    activeFocus = null;
    tempStateId = null;
    previewCityId = null;
    previewLandmark = null;
    renderAll();
  });
  // Remove duplicate place:selected handler below (handled above)
  app.on('landmarks:tempState', ({ stateId }) => {
    tempStateId = stateId || null;
    renderTempState();
  });
  app.on('preview:city', (payload) => {
    previewCityId = payload?.id || null;
    renderPreview();
  });
  app.on('preview:landmark', (payload) => {
    previewLandmark = payload || null;
    renderPreview();
  });
  app.on('landmark:clearFocus', () => {
    activeFocus = null;
    renderFocusedPin();
  });
  app.on('landmark:focus', (lm) => {
    if (app.getState().mode === '1911') return;
    activeFocus = lm;
    previewLandmark = null;
    renderPreview();
    renderFocusedPin();
    if (typeof lm.lon === 'number' && typeof lm.lat === 'number') {
      const k = Math.max(ctx.getTransform().k || 1, 5.0);
      app.emit('map:zoomToCoords', { lon: lm.lon, lat: lm.lat, scale: Math.min(k, 7.5) });
    }
  });
}
