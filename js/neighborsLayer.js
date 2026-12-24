// Temporary Neighbors Overlay Layer (Modern Mode)
// Draws neighboring country boundaries from existing data/india_1911.topo.json
// behind .layer-modern, faded smoothly with distance from India via an SVG blur mask.
// Includes temporary UI sliders + dim country label toggle in #layer-panel.

const LABEL_OFFSETS = {
  pak: [69.0, 29.2],
  bgd: [90.2, 23.9],
  npl: [84.1, 28.4],
  btn: [90.4, 27.5],
  lka: [80.7, 7.8],
  mmr: [96.0, 21.5],
  afg: [68.2, 34.8],
};

export async function initNeighborsLayer(app) {
  const ctx = app.getMapContext();
  const d3 = window.d3;
  const topojson = window.topojson;
  if (!ctx || !d3 || !topojson) return;

  const topo = await app.loadJSON('data/india_1911.topo.json');
  const countriesGeo = topojson.feature(topo, topo.objects.countries);
  const indiaFeature = countriesGeo.features.find((f) => f.properties.id === 'ind');
  const neighbors = countriesGeo.features.filter((f) => f.properties.id !== 'ind');
  if (!indiaFeature || !neighbors.length) return;

  const svg = d3.select('#map-canvas svg.map-svg');
  const viewport = svg.select('g.map-viewport');
  if (viewport.empty()) return;

  // Insert strictly behind .layer-modern so Modern India stays crisp on top
  const root = viewport.insert('g', '.layer-modern').attr('class', 'neighbors-layer');

  // Build SVG mask + Gaussian blur filter anchored to India's silhouette
  const defs = svg.select('defs').empty() ? svg.append('defs') : svg.select('defs');
  const blurFilter = defs
    .append('filter')
    .attr('id', 'neighbors-fade-blur')
    .attr('filterUnits', 'userSpaceOnUse')
    .attr('x', -600)
    .attr('y', -600)
    .attr('width', 2100)
    .attr('height', 2120);
  const feBlur = blurFilter.append('feGaussianBlur').attr('stdDeviation', 45);

  const mask = defs
    .append('mask')
    .attr('id', 'neighbors-fade-mask')
    .attr('maskUnits', 'userSpaceOnUse')
    .attr('x', -600)
    .attr('y', -600)
    .attr('width', 2100)
    .attr('height', 2120);

  mask
    .append('rect')
    .attr('x', -600)
    .attr('y', -600)
    .attr('width', 2100)
    .attr('height', 2120)
    .attr('fill', 'black');

  const path = d3.geoPath(ctx.projection);
  const maskIndiaPath = mask
    .append('path')
    .datum(indiaFeature)
    .attr('d', path)
    .attr('fill', 'white')
    .attr('stroke', 'white')
    .attr('stroke-width', 90)
    .attr('stroke-linejoin', 'round')
    .attr('filter', 'url(#neighbors-fade-blur)');

  // Masked neighbor fills + borders
  const bordersGroup = root
    .append('g')
    .attr('class', 'neighbors-borders')
    .attr('mask', 'url(#neighbors-fade-mask)');

  const neighborPaths = bordersGroup
    .selectAll('path.neighbor-poly')
    .data(neighbors)
    .join('path')
    .attr('class', 'neighbor-poly')
    .attr('d', path)
    .attr('fill', '#e2e8f0')
    .attr('fill-opacity', 0.42)
    .attr('stroke', '#64748b')
    .attr('stroke-width', 1.1)
    .attr('stroke-linejoin', 'round')
    .attr('pointer-events', 'none');

  // Optional dim country labels (also softly masked so faraway ones fade)
  const labelsGroup = root
    .append('g')
    .attr('class', 'neighbors-labels')
    .attr('mask', 'url(#neighbors-fade-mask)')
    .attr('pointer-events', 'none');

  const labelNodes = labelsGroup
    .selectAll('text.neighbor-label')
    .data(neighbors)
    .join('text')
    .attr('class', 'neighbor-label')
    .attr('x', (d) => {
      const coords = LABEL_OFFSETS[d.properties.id];
      const pt = coords ? ctx.projection(coords) : path.centroid(d);
      return pt ? pt[0] : 0;
    })
    .attr('y', (d) => {
      const coords = LABEL_OFFSETS[d.properties.id];
      const pt = coords ? ctx.projection(coords) : path.centroid(d);
      return pt ? pt[1] : 0;
    })
    .attr('text-anchor', 'middle')
    .attr('dominant-baseline', 'central')
    .attr('fill', '#475569')
    .attr('font-weight', '600')
    .attr('letter-spacing', '0.09em')
    .style('text-transform', 'uppercase')
    .text((d) => d.properties.name);

  let enabled = true;
  let showLabels = true;
  let fadeDistance = 90;
  let opacity = 0.55;

  function applyMaskAndToggle() {
    const isModern = app.getState().mode === 'modern';
    root.style('display', enabled && isModern ? null : 'none');
    labelsGroup.style('display', showLabels ? null : 'none');
    bordersGroup.attr('opacity', opacity);
    labelsGroup.attr('opacity', Math.min(1, opacity + 0.1));

    // Distance fade controls both stroke halo and blur radius around India
    maskIndiaPath.attr('stroke-width', fadeDistance);
    feBlur.attr('stdDeviation', Math.max(4, Math.round(fadeDistance * 0.45)));
  }

  let lastK = -1;
  function applyZoomScale() {
    const k = ctx.getTransform().k || 1;
    if (Math.abs(k - lastK) < 0.001) return;
    lastK = k;
    const strokeScale = 1 / Math.pow(k, 0.7);
    const labelScale = 1 / Math.pow(k, 0.72);
    neighborPaths.attr('stroke-width', (1.1 * strokeScale).toFixed(2));
    labelNodes.style('font-size', `${(10.5 * labelScale).toFixed(2)}px`);
  }

  function applyVisuals() {
    applyMaskAndToggle();
    applyZoomScale();
  }

  // Temporary controls appended to #layer-panel
  const layerPanel = document.getElementById('layer-panel');
  if (layerPanel) {
    const fadeVal = app.el('span', { style: 'font-size:11px; color:#64748b;' }, `${fadeDistance}px`);
    const opacityVal = app.el('span', { style: 'font-size:11px; color:#64748b;' }, `${Math.round(opacity * 100)}%`);

    const cbLabels = app.el('input', {
      type: 'checkbox',
      checked: showLabels,
      disabled: !enabled,
      title: 'Show dim neighbor country names',
      onChange: (e) => {
        showLabels = e.target.checked;
        applyVisuals();
      },
    });

    const cbEnable = app.el('input', {
      type: 'checkbox',
      checked: enabled,
      onChange: (e) => {
        enabled = e.target.checked;
        cbLabels.disabled = !enabled;
        applyVisuals();
      },
    });

    const fadeSlider = app.el('input', {
      type: 'range',
      min: 10,
      max: 280,
      step: 5,
      value: fadeDistance,
      style: 'width:100%; accent-color:#64748b; cursor:pointer;',
      onInput: (e) => {
        fadeDistance = Number(e.target.value);
        fadeVal.textContent = `${fadeDistance}px`;
        applyVisuals();
      },
    });

    const opacitySlider = app.el('input', {
      type: 'range',
      min: 10,
      max: 100,
      step: 5,
      value: Math.round(opacity * 100),
      style: 'width:100%; accent-color:#64748b; cursor:pointer;',
      onInput: (e) => {
        opacity = Number(e.target.value) / 100;
        opacityVal.textContent = `${Math.round(opacity * 100)}%`;
        applyVisuals();
      },
    });

    const section = app.el(
      'div',
      { className: 'layer-section' },
      app.el('div', { className: 'layer-header-row' },
        app.el('h3', { className: 'layer-section-title' }, 'Neighbors (Temp)'),
        app.el('span', { className: 'layer-col-label' }, 'Labels')
      ),
      app.el('div', { className: 'layer-row-split' },
        app.el('label', { className: 'layer-row' },
          cbEnable,
          app.el('span', { className: 'pin-swatch', style: 'background:#94a3b8; border-radius:2px;' }),
          'Bordering Countries'
        ),
        cbLabels
      ),
      app.el('div', { style: 'margin-top:6px;' },
        app.el('div', { style: 'display:flex; justify-content:space-between; font-size:11px; color:#475569;' },
          app.el('span', {}, 'Fade distance'),
          fadeVal
        ),
        fadeSlider
      ),
      app.el('div', { style: 'margin-top:4px;' },
        app.el('div', { style: 'display:flex; justify-content:space-between; font-size:11px; color:#475569;' },
          app.el('span', {}, 'Opacity'),
          opacityVal
        ),
        opacitySlider
      )
    );

    layerPanel.append(section);
  }

  applyVisuals();
  app.on('map:zoomChanged', applyZoomScale);
  app.on('mode:changed', applyMaskAndToggle);
}
