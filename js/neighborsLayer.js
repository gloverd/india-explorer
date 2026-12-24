// Neighboring Countries Overlay Layer (Modern Mode only — hidden in 1911 mode)
// Uses data/neighbors.topo.json (includes China) behind .layer-modern,
// faded smoothly away from India via an SVG blur mask.

const FADE_DISTANCE = 150;
const BORDERS_OPACITY = 0.30;
const LABELS_OPACITY = 0.15;

const LABEL_OFFSETS = {
  pak: [69.0, 29.2],
  bgd: [90.2, 23.9],
  npl: [84.1, 28.4],
  btn: [90.4, 27.5],
  lka: [80.7, 7.8],
  mmr: [96.0, 21.5],
  afg: [68.2, 34.8],
  chn: [87.5, 32.2],
};

export async function initNeighborsLayer(app) {
  const ctx = app.getMapContext();
  const d3 = window.d3;
  const topojson = window.topojson;
  if (!ctx || !d3 || !topojson) return;

  const topo = await app.loadJSON('data/neighbors.topo.json');
  const countriesGeo = topojson.feature(topo, topo.objects.countries);
  const indiaFeature = countriesGeo.features.find((f) => f.properties.id === 'ind');
  const neighbors = countriesGeo.features.filter((f) => f.properties.id !== 'ind');
  if (!indiaFeature || !neighbors.length) return;

  const svg = d3.select('#map-canvas svg.map-svg');
  const viewport = svg.select('g.map-viewport');
  if (viewport.empty()) return;

  // Insert strictly behind .layer-modern so Modern India stays crisp on top
  const root = viewport.insert('g', '.layer-modern').attr('class', 'neighbors-layer');

  // SVG mask + Gaussian blur filter anchored to India's silhouette
  const defs = svg.select('defs').empty() ? svg.append('defs') : svg.select('defs');
  defs
    .append('filter')
    .attr('id', 'neighbors-fade-blur')
    .attr('filterUnits', 'userSpaceOnUse')
    .attr('x', -600)
    .attr('y', -600)
    .attr('width', 2100)
    .attr('height', 2120)
    .append('feGaussianBlur')
    .attr('stdDeviation', Math.round(FADE_DISTANCE * 0.45));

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
  mask
    .append('path')
    .datum(indiaFeature)
    .attr('d', path)
    .attr('fill', 'white')
    .attr('stroke', 'white')
    .attr('stroke-width', FADE_DISTANCE)
    .attr('stroke-linejoin', 'round')
    .attr('filter', 'url(#neighbors-fade-blur)');

  // Masked neighbor land fill + borders (distinguishes land from water outside India)
  const bordersGroup = root
    .append('g')
    .attr('class', 'neighbors-borders')
    .attr('mask', 'url(#neighbors-fade-mask)')
    .attr('opacity', BORDERS_OPACITY);

  const neighborPaths = bordersGroup
    .selectAll('path.neighbor-poly')
    .data(neighbors)
    .join('path')
    .attr('class', 'neighbor-poly')
    .attr('d', path)
    .attr('fill', '#cbd5e1')
    .attr('stroke', '#475569')
    .attr('stroke-width', 1.1)
    .attr('stroke-linejoin', 'round')
    .attr('pointer-events', 'none');

  // Dim country labels (also softly masked so faraway ones fade)
  const labelsGroup = root
    .append('g')
    .attr('class', 'neighbors-labels')
    .attr('mask', 'url(#neighbors-fade-mask)')
    .attr('opacity', LABELS_OPACITY)
    .attr('pointer-events', 'none');

  const labelNodes = labelsGroup
    .selectAll('text.neighbor-label')
    .data(neighbors.filter((d) => LABEL_OFFSETS[d.properties.id]))
    .join('text')
    .attr('class', 'neighbor-label')
    .attr('x', (d) => ctx.projection(LABEL_OFFSETS[d.properties.id])[0])
    .attr('y', (d) => ctx.projection(LABEL_OFFSETS[d.properties.id])[1])
    .attr('text-anchor', 'middle')
    .attr('dominant-baseline', 'central')
    .attr('fill', '#1e293b')
    .attr('font-weight', '600')
    .attr('letter-spacing', '0.1em')
    .style('text-transform', 'uppercase')
    .text((d) => d.properties.name);

  let enabled = true;
  let showLabels = true;

  function applyToggle() {
    const isModern = app.getState().mode === 'modern';
    root.style('display', enabled && isModern ? null : 'none');
    labelsGroup.style('display', showLabels ? null : 'none');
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

  const layerPanel = document.getElementById('layer-panel');
  if (layerPanel) {
    const cbLabels = app.el('input', {
      type: 'checkbox',
      checked: showLabels,
      disabled: !enabled,
      title: 'Show dim neighbor country names',
      onChange: (e) => {
        showLabels = e.target.checked;
        applyToggle();
      },
    });

    const cbEnable = app.el('input', {
      type: 'checkbox',
      checked: enabled,
      onChange: (e) => {
        enabled = e.target.checked;
        cbLabels.disabled = !enabled;
        applyToggle();
      },
    });

    const section = app.el(
      'div',
      { className: 'layer-section' },
      app.el('div', { className: 'layer-header-row' },
        app.el('h3', { className: 'layer-section-title' }, 'Neighbors'),
        app.el('span', { className: 'layer-col-label' }, 'Labels')
      ),
      app.el('div', { className: 'layer-row-split' },
        app.el('label', { className: 'layer-row' },
          cbEnable,
          app.el('span', { className: 'pin-swatch', style: 'background:#94a3b8; border-radius:2px;' }),
          'Bordering Countries'
        ),
        cbLabels
      )
    );

    layerPanel.append(section);
  }

  applyToggle();
  applyZoomScale();
  app.on('map:zoomChanged', applyZoomScale);
  app.on('mode:changed', applyToggle);
}
