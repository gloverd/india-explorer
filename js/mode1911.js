// [LOCK AFTER PHASE 3]
// 1911 Ticket to Ride: India Historical Mode.
// Renders into app.getMapContext().getOverlayGroup('1911') with zero edits to locked mapEngine.js.

const PRESIDENCY_WATERMARKS = [
  { label: 'BOMBAY\nPRESIDENCY', lon: 74.6, lat: 20.6, size: 13 },
  { label: 'MADRAS\nPRESIDENCY', lon: 79.3, lat: 13.8, size: 13 },
  { label: 'BENGAL', lon: 88.2, lat: 24.4, size: 14 },
  { label: 'RAJPUTANA', lon: 73.2, lat: 26.8, size: 13 },
  { label: 'UNITED\nPROVINCES', lon: 80.5, lat: 27.6, size: 12 },
  { label: 'PUNJAB', lon: 73.0, lat: 31.6, size: 13 },
  { label: 'CENTRAL\nPROVINCES', lon: 79.0, lat: 21.8, size: 11.5 },
  { label: 'HYDERABAD', lon: 78.1, lat: 17.8, size: 11.5 },
  { label: 'ASSAM', lon: 92.6, lat: 26.6, size: 11.5 },
];

const TRACK_COLORS = {
  red: '#c63d2f',
  blue: '#2a6bb0',
  green: '#3c8d50',
  yellow: '#f5d000',
  orange: '#d87124',
  pink: '#c7618b',
  white: '#ffffff',
  black: '#2c2724',
  gray: '#7d7367',
};

// Smart label placement to keep labels off overlapping pins/routes
const LABEL_POS = {
  peshawar: 'above',
  lahore: 'right',
  jacobabad: 'left',
  rohri: 'left',
  karachi: 'left',
  bhatinda: 'left',
  ambala: 'right',
  bareilly: 'right',
  delhi: 'left',
  jodhpur: 'left',
  jaipur: 'left',
  agra: 'right',
  lucknow: 'right',
  katni: 'right',
  patna: 'above',
  ratlam: 'left',
  bhopal: 'below',
  bilaspur: 'above',
  raipur: 'below',
  khandwa: 'left',
  ahmadabad: 'left',
  jorhat: 'above',
  dhubri: 'below',
  calcutta: 'right',
  chittagong: 'right',
  bombay: 'left',
  manmad: 'right',
  poona: 'left',
  wadi: 'right',
  indur: 'above',
  waltair: 'right',
  bezwada: 'left',
  mormugau: 'left',
  guntakal: 'left',
  madras: 'right',
  mangalore: 'left',
  calicut: 'left',
  erode: 'right',
  quilon: 'left',
};

export async function initMode1911(app) {
  const ctx = app.getMapContext();
  if (!ctx) return;

  const [topo1911, cities1911, routes1911, places] = await Promise.all([
    app.loadJSON('data/india_1911.topo.json'),
    app.loadJSON('data/cities_1911.json'),
    app.loadJSON('data/routes_1911.json'),
    app.loadJSON('data/places.json'),
  ]);

  const d3 = window.d3;
  const topojson = window.topojson;
  const countriesGeo = topojson.feature(topo1911, topo1911.objects.countries);
  const overlayGroup = ctx.getOverlayGroup('1911');
  const tooltipEl = document.getElementById('map-tooltip');
  const sidebarInfo = document.getElementById('sidebar-info');
  const layerPanel = document.getElementById('layer-panel');
  const mount = document.getElementById('mode-switch-mount');

  const el = app.el;
  const city1911ById = new Map(cities1911.map((c) => [c.id, c]));
  const includedModernIds = new Set(cities1911.map((c) => c.modernPlaceId).filter(Boolean));
  const mutedModernCities = places.cities.filter(
    (c) => c.tier === 1 && !includedModernIds.has(c.id)
  );

  let selectedCityId = null;
  let selectedRouteIdx = null;
  let addRouteFromId = null;
  let showRoutes = true;
  let colorByBoard = true;
  let showSegments = false;
  let showModernNames = false;
  let editRoutesMode = false;

  // --- Mount Top-Bar Mode Switch ---
  if (mount) {
    const btnModern = el('button', {
      type: 'button',
      className: 'mode-btn active',
      dataset: { mode: 'modern' },
      onClick: () => app.emit('mode:set', 'modern'),
    }, 'Modern India');

    const btn1911 = el('button', {
      type: 'button',
      className: 'mode-btn',
      dataset: { mode: '1911' },
      onClick: () => app.emit('mode:set', '1911'),
    }, '1911 (Ticket to Ride)');

    mount.replaceChildren(
      el('div', { className: 'mode-switch', role: 'group', 'aria-label': 'Map Mode' },
        btnModern,
        btn1911
      )
    );

    app.on('mode:changed', ({ mode }) => {
      btnModern.classList.toggle('active', mode === 'modern');
      btn1911.classList.toggle('active', mode === '1911');
    });
  }

  // --- Mount 1911-only section inside #layer-panel ---
  if (layerPanel) {
    const cbRoutes = el('input', {
      type: 'checkbox',
      checked: showRoutes,
      onChange: (e) => {
        showRoutes = e.target.checked;
        if (app.getState().mode === '1911') renderRoutes();
      },
    });
    const cbColor = el('input', {
      type: 'checkbox',
      checked: colorByBoard,
      onChange: (e) => {
        colorByBoard = e.target.checked;
        if (app.getState().mode === '1911') renderRoutes();
      },
    });
    const cbSegments = el('input', {
      type: 'checkbox',
      checked: showSegments,
      onChange: (e) => {
        showSegments = e.target.checked;
        if (app.getState().mode === '1911') renderRoutes();
      },
    });
    const cbModern = el('input', {
      type: 'checkbox',
      checked: showModernNames,
      onChange: (e) => {
        showModernNames = e.target.checked;
        if (app.getState().mode === '1911') updateCityLabels();
      },
    });
    const cbEdit = el('input', {
      type: 'checkbox',
      checked: editRoutesMode,
      onChange: (e) => {
        editRoutesMode = e.target.checked;
        selectedRouteIdx = null;
        addRouteFromId = null;
        if (app.getState().mode === '1911') {
          if (editRoutesMode && !showRoutes) {
            showRoutes = true;
            cbRoutes.checked = true;
          }
          renderRoutes();
          renderSidebar1911(null);
        }
      },
    });

    const section1911 = el('div', { className: 'layer-section layer-section-1911' },
      el('h3', { className: 'layer-section-title' }, '1911 Map Layers'),
      el('label', { className: 'layer-row' },
        cbRoutes,
        el('span', { className: 'pin-swatch', style: 'background:#6b4423; border-radius:2px;' }),
        'Railroads & Ferries'
      ),
      el('label', { className: 'layer-row' },
        cbColor,
        el('span', { className: 'pin-swatch', style: 'background:linear-gradient(135deg,#c63d2f,#2a6bb0); border-radius:2px;' }),
        'Board Track Colors'
      ),
      el('label', { className: 'layer-row' },
        cbSegments,
        'Segment Counts'
      ),
      el('label', { className: 'layer-row' },
        cbModern,
        'Historical + Modern Name'
      ),
      el('label', { className: 'layer-row', style: 'margin-top:6px; padding-top:6px; border-top:1px solid var(--border);' },
        cbEdit,
        'Edit Routes (Temp Tool)'
      )
    );
    layerPanel.append(section1911);
  }

  function formatCityLabel(d) {
    if (!showModernNames) return d.name1911;
    const mShort = d.modernName.replace(/\s*\(.*?\)/g, '').trim();
    if (d.name1911.toLowerCase() === mShort.toLowerCase()) return d.name1911;
    return `${d.name1911} (${mShort})`;
  }

  function updateCityLabels() {
    overlayGroup.selectAll('.city1911-label').text((d) => formatCityLabel(d));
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

  function exportRoutesJSON() {
    const jsonText = JSON.stringify(routes1911, null, 2);
    const blob = new Blob([jsonText], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'routes_1911.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  function renderRouteEditor() {
    if (!sidebarInfo || app.getState().mode !== '1911') return;
    if (selectedRouteIdx === null || !routes1911[selectedRouteIdx]) {
      const pendingName = addRouteFromId ? city1911ById.get(addRouteFromId)?.name1911 : null;
      sidebarInfo.replaceChildren(
        el('article', { className: 'info-article' },
          el('h2', { className: 'info-title' }, 'Edit 1911 Routes'),
          el('p', { className: 'info-para' }, 'Click any rail/ferry line to edit its colors & segments (use ↑/↓ arrow keys to step segment count).'),
          el('p', { className: 'info-para' },
            pendingName
              ? `Adding route from ${pendingName} — click a second city pin to connect.`
              : 'To add a new route: click any two city pins in sequence.'
          ),
          el('p', { className: 'selection-meta' }, `${routes1911.length} total routes loaded.`),
          el('div', { className: 'landmark-actions' },
            el('button', {
              type: 'button',
              className: 'pill-btn active',
              onClick: exportRoutesJSON,
            }, 'Export routes_1911.json')
          )
        )
      );
      return;
    }

    const r = routes1911[selectedRouteIdx];
    const c1 = city1911ById.get(r.from)?.name1911 || r.from;
    const c2 = city1911ById.get(r.to)?.name1911 || r.to;
    const colorOptions = Object.keys(TRACK_COLORS);

    const makeColorSelect = (val, onChange) => {
      const sel = el('select', { className: 'editor-select', onChange: (e) => onChange(e.target.value) },
        ...colorOptions.map((c) => el('option', { value: c, selected: c === val }, c))
      );
      return sel;
    };

    const typeSel = el('select', {
      className: 'editor-select',
      onChange: (e) => {
        r.type = e.target.value;
        if (r.type === 'rail' && (!Array.isArray(r.colors) || r.colors.length === 0)) {
          r.colors = ['gray'];
        }
        renderRoutes();
        renderRouteEditor();
      },
    },
      el('option', { value: 'rail', selected: r.type === 'rail' }, 'rail'),
      el('option', { value: 'ferry', selected: r.type === 'ferry' }, 'ferry')
    );

    const segInput = el('input', {
      type: 'number',
      min: 1,
      max: 12,
      value: r.segments || 1,
      className: 'editor-input',
      onInput: (e) => {
        const v = parseInt(e.target.value, 10);
        if (!Number.isNaN(v) && v >= 1 && v <= 12) {
          r.segments = v;
          renderRoutes();
        }
      },
    });

    const linesSection = [];
    if (r.type === 'rail') {
      if (!Array.isArray(r.colors) || r.colors.length === 0) r.colors = ['gray'];
      r.colors.forEach((col, idx) => {
        linesSection.push(
          el('div', { className: 'editor-row' },
            el('span', { className: 'editor-label' }, `Line ${idx + 1} Color`),
            makeColorSelect(col, (nextCol) => {
              r.colors[idx] = nextCol;
              renderRoutes();
            }),
            r.colors.length > 1
              ? el('button', {
                  type: 'button',
                  className: 'editor-mini-btn is-danger',
                  onClick: () => {
                    r.colors.splice(idx, 1);
                    renderRoutes();
                    renderRouteEditor();
                  },
                }, 'Delete')
              : null
          )
        );
      });
      if (r.colors.length < 2) {
        linesSection.push(
          el('div', { className: 'editor-row' },
            el('button', {
              type: 'button',
              className: 'pill-btn',
              onClick: () => {
                r.colors.push('gray');
                renderRoutes();
                renderRouteEditor();
              },
            }, '+ Add 2nd Parallel Line')
          )
        );
      }
    }

    sidebarInfo.replaceChildren(
      el('article', { className: 'info-article' },
        el('header', { className: 'info-header' },
          el('h2', { className: 'info-title' }, `${c1} → ${c2}`),
          el('p', { className: 'selection-meta' }, `Route #${selectedRouteIdx + 1} · Live preview enabled`)
        ),
        el('section', { className: 'infobox' },
          el('div', { className: 'editor-row' },
            el('span', { className: 'editor-label' }, 'Type'),
            typeSel
          ),
          el('div', { className: 'editor-row' },
            el('span', { className: 'editor-label' }, 'Segments'),
            segInput
          ),
          ...linesSection
        ),
        el('div', { className: 'landmark-actions' },
          el('button', {
            type: 'button',
            className: 'pill-btn active',
            onClick: exportRoutesJSON,
          }, 'Export routes_1911.json'),
          el('button', {
            type: 'button',
            className: 'editor-mini-btn is-danger',
            onClick: () => {
              routes1911.splice(selectedRouteIdx, 1);
              selectedRouteIdx = null;
              renderRoutes();
              renderRouteEditor();
            },
          }, 'Delete Route')
        )
      )
    );
  }

  function renderSidebar1911(city) {
    if (!sidebarInfo || app.getState().mode !== '1911') return;
    if (editRoutesMode && !city) {
      renderRouteEditor();
      return;
    }
    if (!city) {
      sidebarInfo.replaceChildren(
        el('div', { className: 'sidebar-empty' },
          el('h2', {}, '1911 — Ticket to Ride: India'),
          el('p', {}, 'Exploring pre-Partition British India (including modern Pakistan and Bangladesh) with all 39 railway cities and connections from Ticket to Ride: India.'),
          el('p', {}, 'Click any crimson station marker to inspect its 1911 region, historical industry, population shift, and railway importance.'),
          el('p', { className: 'empty-hint' }, 'Open Layers to toggle Railroads & Ferries, Board Track Colors, Segment Counts, or Modern Names.')
        )
      );
      return;
    }

    const sameName = city.name1911.toLowerCase() === city.modernName.toLowerCase();
    const isIndia = city.modernCountry === 'India';

    const rows = [
      ['1911 Name', city.name1911],
      ['Modern Name', city.modernName],
      city.region1911 ? ['1911 Region', city.region1911] : null,
      city.industry1911 ? ['1911 Industry', city.industry1911] : null,
      city.pop1911 ? ['1911 Pop.', city.pop1911] : null,
      city.popModern ? ['Modern Pop.', city.popModern] : null,
      ['Modern Region', `${city.modernState}, ${city.modernCountry}`],
      ['Coordinates', `${city.lat.toFixed(3)}°N, ${city.lon.toFixed(3)}°E`],
    ].filter(Boolean);

    const table = el('dl', { className: 'infobox-grid' });
    for (const [k, v] of rows) {
      table.append(el('dt', {}, k), el('dd', {}, v));
    }

    sidebarInfo.replaceChildren(
      el('article', { className: 'info-article' },
        el('header', { className: 'info-header' },
          el('div', { className: 'info-title-row' },
            el('h2', { className: 'info-title' },
              sameName ? city.name1911 : `${city.name1911} → ${city.modernName}`
            ),
            el('div', { className: 'info-badges' },
              el('span', { className: `info-badge${!isIndia ? ' partition-badge' : ''}` },
                city.modernCountry
              )
            )
          )
        ),
        city.partitionNote
          ? el('div', { className: 'partition-note' },
              el('strong', {}, 'Historical Shift: '),
              city.partitionNote
            )
          : null,
        el('section', { className: 'infobox' }, table),
        el('section', { className: 'info-section' },
          el('h3', { className: 'info-section-title' }, 'Historical Notes'),
          ...city.facts.map((f) => el('p', { className: 'info-para' }, f))
        ),
        city.whyChanged
          ? el('section', { className: 'info-section' },
              el('h3', { className: 'info-section-title' }, 'Why Less Prominent Today?'),
              el('p', { className: 'info-para' }, city.whyChanged)
            )
          : null,
        city.modernPlaceId
          ? el('div', { className: 'landmark-actions' },
              el('button', {
                type: 'button',
                className: 'pill-btn active',
                onClick: () => {
                  app.emit('mode:set', 'modern');
                  app.emit('map:focusPlace', { type: 'city', id: city.modernPlaceId, zoom: true });
                },
              }, `View Modern ${city.modernName} →`)
            )
          : null
      )
    );
    sidebarInfo.scrollTop = 0;
  }

  function applyScale(k) {
    const pinScale = 1 / Math.pow(k, 0.75);
    const labelScale = 1 / Math.pow(k, 0.72);
    overlayGroup
      .selectAll('.city1911-dot')
      .attr('r', (d) => (d.id === selectedCityId ? 7.2 : 5.4) * pinScale);
    overlayGroup.selectAll('.city1911-label').each(function (d) {
      const pos = LABEL_POS[d.id] || 'right';
      const sel = d3.select(this).style('font-size', `${(11.4 * labelScale).toFixed(2)}px`);
      const off = 8.5 * pinScale;
      if (pos === 'left') sel.attr('x', -off).attr('y', 3.5 * labelScale).attr('text-anchor', 'end');
      else if (pos === 'above') sel.attr('x', 0).attr('y', -off - 2 * labelScale).attr('text-anchor', 'middle');
      else if (pos === 'below') sel.attr('x', 0).attr('y', off + 9 * labelScale).attr('text-anchor', 'middle');
      else sel.attr('x', off).attr('y', 3.5 * labelScale).attr('text-anchor', 'start');
    });
    overlayGroup.selectAll('.modern-ref-dot').attr('r', 4.0 * pinScale);
    overlayGroup
      .selectAll('.modern-ref-label')
      .style('font-size', `${(9.4 * labelScale).toFixed(2)}px`)
      .attr('x', 6.5 * pinScale);
    overlayGroup.selectAll('.presidency-watermark')
      .style('font-size', (d) => `${(d.size * Math.max(0.55, 1 / Math.pow(k, 0.55))).toFixed(2)}px`);
    overlayGroup.selectAll('.seg-badge-circle').attr('r', 10.5 * pinScale);
    overlayGroup.selectAll('.seg-badge-text').style('font-size', `${(12.0 * labelScale).toFixed(2)}px`);
  }

  function renderRoutes() {
    const routesGroup = overlayGroup.select('.routes-1911-group');
    if (routesGroup.empty()) return;
    routesGroup.selectAll('*').remove();
    if (!showRoutes) return;

    const k = ctx.getTransform().k || 1;
    const pinScale = 1 / Math.pow(k, 0.75);
    const doubleOffset = 7.8 / k;

    routes1911.forEach((r, routeIdx) => {
      const a = city1911ById.get(r.from);
      const b = city1911ById.get(r.to);
      if (!a || !b) return;
      const [x1, y1] = ctx.projection([a.lon, a.lat]);
      const [x2, y2] = ctx.projection([b.lon, b.lat]);
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const isSelected = editRoutesMode && routeIdx === selectedRouteIdx;

      let midX = (x1 + x2) / 2;
      let midY = (y1 + y2) / 2;

      const onRouteClick = (event) => {
        if (!editRoutesMode) return;
        event.stopPropagation();
        selectedRouteIdx = routeIdx;
        selectedCityId = null;
        renderRoutes();
        renderRouteEditor();
      };

      if (r.type === 'ferry') {
        const bend = r.bend || 35;
        const isDoubleFerry = Boolean(r.double || (Array.isArray(r.colors) && r.colors.length > 1));
        const offsets = isDoubleFerry ? [-7.2 / k, 7.2 / k] : [0];
        offsets.forEach((off) => {
          const cx = (x1 + x2) / 2 + nx * (bend + off);
          const cy = (y1 + y2) / 2 + ny * (bend + off);
          const sx = x1 + nx * off;
          const sy = y1 + ny * off;
          const ex = x2 + nx * off;
          const ey = y2 + ny * off;
          routesGroup
            .append('path')
            .attr('class', `route-1911 is-ferry${isSelected ? ' is-selected-route' : ''}`)
            .attr('d', `M ${sx} ${sy} Q ${cx} ${cy} ${ex} ${ey}`)
            .style('pointer-events', editRoutesMode ? 'stroke' : 'none')
            .style('cursor', editRoutesMode ? 'pointer' : 'default')
            .on('click', onRouteClick);
        });
        const cxMid = (x1 + x2) / 2 + nx * bend;
        const cyMid = (y1 + y2) / 2 + ny * bend;
        midX = 0.25 * x1 + 0.5 * cxMid + 0.25 * x2;
        midY = 0.25 * y1 + 0.5 * cyMid + 0.25 * y2;
      } else {
        const colors = Array.isArray(r.colors) && r.colors.length > 0 ? r.colors : ['gray'];
        const isDouble = colors.length > 1;
        const offset = isDouble ? doubleOffset : 0;

        colors.forEach((colName, idx) => {
          const sign = isDouble ? (idx === 0 ? -1 : 1) : 0;
          const ox = nx * offset * sign;
          const oy = ny * offset * sign;
          const strokeCol = colorByBoard ? (TRACK_COLORS[colName] || '#6b4423') : '#5d3a1f';

          if (isSelected || (colorByBoard && colName === 'white')) {
            routesGroup
              .append('line')
              .attr('class', `route-1911 is-rail-outline${isSelected ? ' is-selected-route' : ''}`)
              .attr('x1', x1 + ox)
              .attr('y1', y1 + oy)
              .attr('x2', x2 + ox)
              .attr('y2', y2 + oy);
          }

          routesGroup
            .append('line')
            .attr('class', 'route-1911 is-rail')
            .attr('x1', x1 + ox)
            .attr('y1', y1 + oy)
            .attr('x2', x2 + ox)
            .attr('y2', y2 + oy)
            .style('stroke', strokeCol)
            .style('stroke-opacity', colorByBoard ? 0.94 : 0.78)
            .style('pointer-events', editRoutesMode ? 'stroke' : 'none')
            .style('cursor', editRoutesMode ? 'pointer' : 'default')
            .on('click', onRouteClick);
        });
      }

      if (showSegments && typeof r.segments === 'number') {
        const g = routesGroup
          .append('g')
          .attr('class', 'seg-badge')
          .attr('transform', `translate(${midX}, ${midY})`)
          .style('cursor', editRoutesMode ? 'pointer' : 'default')
          .on('click', onRouteClick);
        g.append('circle').attr('class', 'seg-badge-circle').attr('r', 10.5 * pinScale);
        g.append('text').attr('class', 'seg-badge-text').text(String(r.segments));
      }
    });

    applyScale(k);
  }

  function render1911Map() {
    overlayGroup.selectAll('*').remove();
    if (app.getState().mode !== '1911') return;

    const landGroup = overlayGroup.append('g').attr('class', 'land-1911-group');
    landGroup
      .selectAll('path.country-1911')
      .data(countriesGeo.features)
      .join('path')
      .attr('class', (d) =>
        d.properties.role === 'british_india' ? 'land-1911-british' : 'land-1911-neighbor'
      )
      .attr('d', ctx.path)
      .on('click', () => {
        selectedCityId = null;
        renderCitySelection();
        renderSidebar1911(null);
      });

    // Subtle historical presidency/region watermark labels
    const wmGroup = overlayGroup.append('g').attr('class', 'presidency-watermarks');
    PRESIDENCY_WATERMARKS.forEach((wm) => {
      const [x, y] = ctx.projection([wm.lon, wm.lat]);
      const t = wmGroup
        .append('text')
        .datum(wm)
        .attr('class', 'presidency-watermark')
        .attr('x', x)
        .attr('y', y);
      wm.label.split('\n').forEach((line, idx) => {
        t.append('tspan')
          .attr('x', x)
          .attr('dy', idx === 0 ? '0' : '1.15em')
          .text(line);
      });
    });

    // Railroads & Ferries layer container
    overlayGroup.append('g').attr('class', 'routes-1911-group');
    renderRoutes();

    // Muted reference dots for modern Tier-1 cities not in the 39
    const refGroup = overlayGroup.append('g').attr('class', 'modern-ref-group');
    const refNodes = refGroup
      .selectAll('g.modern-ref-city')
      .data(mutedModernCities)
      .join('g')
      .attr('class', 'modern-ref-city')
      .attr('transform', (d) => {
        const [x, y] = ctx.projection([d.lon, d.lat]);
        return `translate(${x}, ${y})`;
      });
    refNodes.append('circle').attr('class', 'modern-ref-dot').attr('r', 4);
    refNodes.append('text').attr('class', 'modern-ref-label').attr('y', 3).text((d) => d.name);

    // 39 Ticket to Ride: India cities
    const citiesGroup = overlayGroup.append('g').attr('class', 'cities-1911-group');
    const nodes = citiesGroup
      .selectAll('g.city1911-group')
      .data(cities1911)
      .join('g')
      .attr('class', 'city1911-group')
      .attr('data-city1911-id', (d) => d.id)
      .attr('transform', (d) => {
        const [x, y] = ctx.projection([d.lon, d.lat]);
        return `translate(${x}, ${y})`;
      })
      .on('pointerenter', (_, d) => {
        const suffix =
          d.name1911.toLowerCase() !== d.modernName.toLowerCase()
            ? ` → ${d.modernName}`
            : '';
        showTooltip(`${d.name1911}${suffix} (${d.modernCountry})`);
      })
      .on('pointerleave', hideTooltip)
      .on('click', (event, d) => {
        event.stopPropagation();
        if (editRoutesMode) {
          if (!addRouteFromId) {
            addRouteFromId = d.id;
            selectedRouteIdx = null;
            selectedCityId = d.id;
            renderCitySelection();
            renderRouteEditor();
          } else if (addRouteFromId === d.id) {
            addRouteFromId = null;
            selectedCityId = null;
            renderCitySelection();
            renderRouteEditor();
          } else {
            const newRoute = { from: addRouteFromId, to: d.id, type: 'rail', colors: ['gray'], segments: 2 };
            routes1911.push(newRoute);
            selectedRouteIdx = routes1911.length - 1;
            addRouteFromId = null;
            selectedCityId = null;
            renderCitySelection();
            renderRoutes();
            renderRouteEditor();
          }
          return;
        }
        selectedCityId = d.id;
        renderCitySelection();
        renderSidebar1911(d);
        app.emit('place:selected', {
          mode: '1911',
          type: 'city1911',
          id: d.id,
          name: d.name1911,
        });
      });

    nodes.append('circle').attr('class', 'city1911-dot').attr('r', 5.4);
    nodes
      .append('text')
      .attr('class', 'city1911-label')
      .text((d) => formatCityLabel(d));

    applyScale(ctx.getTransform().k || 1);
    renderCitySelection();
  }

  function renderCitySelection() {
    overlayGroup
      .selectAll('.city1911-group')
      .classed('is-selected', (d) => d.id === selectedCityId);
    if (selectedCityId) {
      overlayGroup
        .selectAll('.city1911-group')
        .filter((d) => d.id === selectedCityId)
        .raise();
    }
    applyScale(ctx.getTransform().k || 1);
  }

  function clear1911() {
    selectedCityId = null;
    hideTooltip();
    overlayGroup.selectAll('*').remove();
  }

  app.on('mode:changed', ({ mode }) => {
    if (mode === '1911') {
      render1911Map();
      renderSidebar1911(null);
    } else {
      clear1911();
    }
  });

  app.on('map:zoomChanged', ({ k }) => {
    if (app.getState().mode === '1911') {
      if (showRoutes) renderRoutes();
      else applyScale(k || 1);
    }
  });

  app.on('mode1911:focusCity', ({ id }) => {
    const city = city1911ById.get(id);
    if (!city) return;
    if (app.getState().mode !== '1911') {
      app.setMode('1911');
    }
    selectedCityId = city.id;
    renderCitySelection();
    renderSidebar1911(city);
    app.emit('map:zoomToCoords', { lon: city.lon, lat: city.lat, scale: 4.5 });
  });

  // Up/Down arrow key adjusts segment count of the selected route in Edit Routes mode
  document.addEventListener('keydown', (e) => {
    if (!editRoutesMode || app.getState().mode !== '1911') return;
    if (selectedRouteIdx === null || !routes1911[selectedRouteIdx]) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const r = routes1911[selectedRouteIdx];
      const delta = e.key === 'ArrowUp' ? 1 : -1;
      const next = Math.min(12, Math.max(1, (r.segments || 1) + delta));
      if (next !== r.segments) {
        r.segments = next;
        renderRoutes();
        const segEl = sidebarInfo?.querySelector('.editor-input');
        if (segEl) segEl.value = String(next);
      }
    }
  });
}
