// Interesting Places Overlay Layer (Atlas Obscura India)
// Isolated module: loads data/interesting.json, mounts into getOverlayGroup('interesting'),
// and appends an "Interesting" toggle + Labels column into #layer-panel.

const CLUSTER_SCREEN_PX = 24;
const SHOW_LABEL_ZOOM = 2.6;
const PIN_COLOR = '#ea580c';

export async function initInterestingLayer(app) {
  const ctx = app.getMapContext();
  const d3 = window.d3;
  if (!ctx || !d3) return;

  let items = [];
  try {
    items = await app.loadJSON('data/interesting.json');
  } catch {
    return;
  }
  if (!Array.isArray(items) || !items.length) return;

  const places = await app.loadJSON('data/places.json').catch(() => ({ cities: [] }));
  const cityById = new Map((places.cities || []).map((c) => [c.id, c]));

  const layerGroup = ctx.getOverlayGroup('interesting');
  const tooltipEl = document.getElementById('map-tooltip');
  const layerPanel = document.getElementById('layer-panel');

  const points = items
    .filter((x) => typeof x.lat === 'number' && typeof x.lon === 'number')
    .map((x) => {
      const [px, py] = ctx.projection([x.lon, x.lat]);
      return { ...x, px, py };
    });

  let visible = false;
  let showLabels = false;
  let rafPending = false;
  let lastK = -1;

  function buildClusters(k) {
    const clusters = [];
    for (const pt of points) {
      let target = null;
      for (const cl of clusters) {
        if (Math.hypot((cl.px - pt.px) * k, (cl.py - pt.py) * k) < CLUSTER_SCREEN_PX) {
          target = cl;
          break;
        }
      }
      if (target) {
        const n = target.items.length;
        target.px = (target.px * n + pt.px) / (n + 1);
        target.py = (target.py * n + pt.py) / (n + 1);
        target.items.push(pt);
      } else {
        clusters.push({ px: pt.px, py: pt.py, items: [pt] });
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
    if (tooltipEl) tooltipEl.hidden = true;
  }

  function openDetail(site) {
    const panel = document.getElementById('sidebar-info');
    if (!panel) return;
    const el = app.el;
    app.setActiveTab('info');
    panel.replaceChildren(
      el('article', { className: 'info-article' },
        el('header', { className: 'info-header' },
          el('div', { className: 'info-title-row' },
            el('h2', { className: 'info-title' }, site.name),
            el('span', { className: 'info-badge', style: `background:#ffedd5;color:#9a3412;` }, 'Interesting')
          ),
          el('p', { className: 'selection-meta' },
            [site.city, site.state].filter(Boolean).join(', ') || 'India'
          )
        ),
        site.image
          ? el('div', { className: 'place-cover-wrap' },
              el('img', {
                src: site.image,
                alt: site.name,
                loading: 'lazy',
                onError: (e) => { e.currentTarget.parentElement.style.display = 'none'; },
              })
            )
          : null,
        site.description || site.excerpt
          ? el('section', { className: 'info-section' },
              site.description ? el('p', { className: 'info-para', style: 'font-weight:500;' }, site.description) : null,
              site.excerpt ? el('p', { className: 'info-para' }, site.excerpt) : null
            )
          : null,
        el('div', { className: 'info-links-row', style: 'display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;' },
          site.url
            ? el('a', {
                href: site.url,
                target: '_blank',
                rel: 'noopener noreferrer',
                className: 'pill-btn active',
                style: 'text-decoration:none;',
              }, 'Atlas Obscura ↗')
            : null,
          site.stateId
            ? el('button', {
                type: 'button',
                className: 'pill-btn',
                onClick: () => app.emit('map:focusPlace', { type: 'state', id: site.stateId, zoom: true }),
              }, `View ${site.state || 'State'}`)
            : null
        ),
        el('p', { className: 'selection-meta', style: 'margin-top:10px;font-size:0.74rem;' },
          `${site.lat.toFixed(4)}°N, ${site.lon.toFixed(4)}°E`
        )
      )
    );
    panel.scrollTop = 0;
  }

  function openCluster(cluster) {
    const panel = document.getElementById('sidebar-info');
    if (!panel) return;
    const el = app.el;
    app.setActiveTab('info');
    const cards = cluster.items.map((site) =>
      el('button', {
        type: 'button',
        className: 'landmark-card',
        style: 'text-align:left;cursor:pointer;',
        onClick: () => {
          openDetail(site);
          app.emit('map:zoomToCoords', { lon: site.lon, lat: site.lat, scale: Math.max(ctx.getTransform().k || 1, 6.0) });
        },
      },
        site.image
          ? el('div', { className: 'landmark-thumb' },
              el('img', {
                src: site.image,
                alt: site.name,
                loading: 'lazy',
                onError: (e) => { e.currentTarget.style.display = 'none'; },
              })
            )
          : null,
        el('div', { className: 'landmark-body' },
          el('div', { className: 'landmark-name' }, site.name),
          el('div', { className: 'landmark-meta' }, [site.city, site.state].filter(Boolean).join(', ') || 'India')
        )
      )
    );
    const [lon, lat] = ctx.projection.invert([cluster.px, cluster.py]);
    panel.replaceChildren(
      el('article', { className: 'info-article' },
        el('header', { className: 'info-header' },
          el('div', { className: 'info-title-row' },
            el('h2', { className: 'info-title' }, `${cluster.items.length} Interesting Sites`),
            el('span', { className: 'info-badge', style: 'background:#ffedd5;color:#9a3412;' }, 'Atlas Obscura')
          )
        ),
        el('div', { className: 'landmark-actions' },
          el('button', {
            type: 'button',
            className: 'pill-btn active',
            onClick: () => app.emit('map:zoomToCoords', { lon, lat, scale: Math.min(12, Math.max((ctx.getTransform().k || 1) * 2.1, 4.8)) }),
          }, 'Zoom In to Separate')
        ),
        el('div', { className: 'cluster-grid-2' }, ...cards)
      )
    );
    panel.scrollTop = 0;
  }

  function render() {
    layerGroup.selectAll('*').remove();
    if (!visible || app.getState().mode === '1911') return;

    const k = ctx.getTransform().k || 1;
    const invScale = 1 / Math.pow(k, 0.75);
    const mobileFontBoost = window.matchMedia('(max-width: 768px)').matches ? 1.85 : 1;
    const labelScale = (1 / Math.pow(k, 0.72)) * mobileFontBoost;
    const clusters = buildClusters(k);

    const nodes = layerGroup
      .selectAll('g.interesting-node')
      .data(clusters)
      .join('g')
      .attr('class', 'interesting-node')
      .attr('transform', (d) => `translate(${d.px}, ${d.py})`)
      .style('cursor', 'pointer');

    nodes.each(function (d) {
      const g = d3.select(this);
      const count = d.items.length;
      if (count > 1) {
        g.append('circle')
          .attr('class', 'unesco-cluster-circle')
          .attr('r', (count >= 6 ? 11.4 : 9.8) * invScale)
          .style('fill', PIN_COLOR);
        g.append('text')
          .attr('class', 'unesco-cluster-count')
          .style('font-size', `${(9.6 * labelScale).toFixed(2)}px`)
          .text(String(count));
        g.on('pointerenter', () => showTooltip(`Interesting (${count}): ${d.items.slice(0, 4).map((i) => i.name).join(' · ')}`))
          .on('pointerleave', hideTooltip)
          .on('click', (e) => {
            e.stopPropagation();
            openCluster(d);
          });
      } else {
        const site = d.items[0];
        const r = 5.4 * invScale;
        g.append('circle')
          .attr('r', r)
          .attr('fill', PIN_COLOR)
          .attr('stroke', '#fff')
          .attr('stroke-width', 1.1 * invScale)
          .style('vector-effect', 'non-scaling-stroke');

        const shouldShow = showLabels && k >= SHOW_LABEL_ZOOM;
        const lbl = g
          .append('text')
          .attr('class', 'unesco-label interesting-label')
          .attr('y', r + 9.5 * labelScale)
          .style('font-size', `${(9.2 * labelScale).toFixed(2)}px`)
          .style('display', shouldShow ? null : 'none')
          .style('pointer-events', 'auto')
          .style('cursor', 'pointer')
          .text(site.name);

        g.on('pointerenter', () => {
          lbl.style('display', null);
          showTooltip(`${site.name}${site.city ? ` · ${site.city}` : ''}`);
        })
          .on('pointerleave', () => {
            if (!shouldShow) lbl.style('display', 'none');
            hideTooltip();
          })
          .on('click', (e) => {
            e.stopPropagation();
            openDetail(site);
            app.emit('map:zoomToCoords', { lon: site.lon, lat: site.lat, scale: Math.max(k, 5.5) });
          });
      }
    });
  }

  function renderThrottled(payload) {
    const nextK = payload?.k || ctx.getTransform().k || 1;
    if (Math.abs(nextK - lastK) < 0.001) return;
    lastK = nextK;
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      render();
    });
  }

  if (layerPanel) {
    const cbLbl = app.el('input', {
      type: 'checkbox',
      checked: showLabels,
      disabled: !visible,
      title: 'Show Interesting site labels',
      onChange: (e) => {
        showLabels = e.target.checked;
        render();
      },
    });
    const cbVis = app.el('input', {
      type: 'checkbox',
      checked: visible,
      onChange: (e) => {
        visible = e.target.checked;
        cbLbl.disabled = !visible;
        render();
      },
    });
    const section = app.el(
      'div',
      { className: 'layer-section' },
      app.el('div', { className: 'layer-header-row' },
        app.el('h3', { className: 'layer-section-title' }, 'Interesting'),
        app.el('span', { className: 'layer-col-label' }, 'Labels')
      ),
      app.el('div', { className: 'layer-row-split' },
        app.el('label', { className: 'layer-row' },
          cbVis,
          app.el('span', { className: 'pin-swatch', style: `background:${PIN_COLOR};` }),
          `Atlas Obscura (${points.length})`
        ),
        cbLbl
      )
    );
    layerPanel.append(section);
  }

  function appendOverviewCards(sel) {
    if (app.getState().mode === '1911' || !sel) return;
    const panel = document.getElementById('sidebar-info');
    if (!panel) return;
    const article = panel.querySelector('.info-article');
    if (!article) return;

    // Remove any previously injected section before re-appending
    article.querySelector('.interesting-overview-section')?.remove();

    let matched = [];
    if (sel.type === 'state') {
      matched = items.filter((s) => s.stateId === sel.id);
    } else if (sel.type === 'city') {
      const city = cityById.get(sel.id);
      if (!city) return;
      const cname = city.name.toLowerCase();
      matched = items.filter((s) => {
        if (s.city && s.city.toLowerCase() === cname) return true;
        if (s.stateId === city.stateId && typeof s.lat === 'number' && typeof s.lon === 'number') {
          return Math.hypot(s.lat - city.lat, s.lon - city.lon) <= 0.3;
        }
        return false;
      });
    }
    if (!matched.length) return;

    const el = app.el;
    const cards = matched.map((site) =>
      el('div', { className: 'landmark-card', style: 'cursor:pointer;' },
        el('div', {
          onClick: () => {
            openDetail(site);
            app.emit('map:zoomToCoords', { lon: site.lon, lat: site.lat, scale: Math.max(ctx.getTransform().k || 1, 6.0) });
          },
        },
          site.image
            ? el('div', { className: 'landmark-thumb' },
                el('img', {
                  src: site.image,
                  alt: site.name,
                  loading: 'lazy',
                  onError: (e) => { e.currentTarget.parentElement.style.display = 'none'; },
                })
              )
            : null,
          el('div', { className: 'landmark-body' },
            el('div', { className: 'landmark-name' }, site.name),
            site.city && sel.type === 'state'
              ? el('div', { className: 'landmark-meta' }, site.city)
              : null,
            site.description
              ? el('p', {
                  className: 'landmark-desc',
                  style: 'font-size:0.74rem;margin:4px 0 0;color:var(--text-muted);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;',
                }, site.description)
              : null
          )
        ),
        site.url
          ? el('div', { style: 'padding:0 8px 8px;' },
              el('a', {
                href: site.url,
                target: '_blank',
                rel: 'noopener noreferrer',
                className: 'inline-link-btn',
                style: 'font-size:0.74rem;text-decoration:none;color:#c2410c;font-weight:600;',
                onClick: (e) => e.stopPropagation(),
              }, 'Atlas Obscura ↗')
            )
          : null
      )
    );

    const section = el('section', { className: 'info-section interesting-overview-section' },
      el('h3', { className: 'info-section-title' }, `Interesting · Atlas Obscura (${matched.length})`),
      el('div', { className: 'landmarks-grid' }, ...cards)
    );
    article.append(section);
  }

  app.on('map:zoomChanged', renderThrottled);
  app.on('mode:changed', render);
  app.on('place:selected', (sel) => setTimeout(() => appendOverviewCards(sel), 0));
}
