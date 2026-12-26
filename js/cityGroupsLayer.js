// Enhances #layer-panel without bloating mapEngine.js:
// 1. Adds a right-aligned "Labels" column + independent label checkboxes for Tier 1/2/3 in "City Pins".
// 2. Creates a dedicated "SITES" section (below City Pins, above Landmarks) with ONE row of
//    three toggle buttons side-by-side: Historic + Temples, Nature+Scenic, Regional Hubs.

const GROUPS = [
  { id: 'historic', label: 'Historic + Temples', color: '#64748b' },
  { id: 'nature', label: 'Nature+Scenic', color: '#166534' },
  { id: 'hub', label: 'Regional Hubs', color: '#334155' },
];

export async function initCityGroupsLayer(app) {
  const layerPanel = document.getElementById('layer-panel');
  if (!layerPanel) return;

  const places = await app.loadJSON('data/places.json');
  const stateById = new Map(places.states.map((s) => [s.id, s]));
  const cityById = new Map(places.cities.map((c) => [c.id, c]));

  const idsByCat = { historic: new Set(), hub: new Set(), nature: new Set() };
  const catByCityId = new Map();
  for (const c of places.cities) {
    if (c.category && idsByCat[c.category]) {
      idsByCat[c.category].add(c.id);
      catByCityId.set(c.id, c.category);
    }
  }

  const groupPins = { historic: false, hub: false, nature: false };
  const tierLabels = { 1: true, 2: true, 3: true };

  // Find the existing "City Pins" section created by mapEngine.js
  const sections = [...layerPanel.querySelectorAll('.layer-section')];
  const pinsSection = sections.find(
    (s) => s.querySelector('.layer-section-title')?.textContent.trim() === 'City Pins'
  );
  if (!pinsSection) return;

  // Upgrade City Pins title to a header row with right-aligned "Labels" column
  const oldTitle = pinsSection.querySelector('.layer-section-title');
  if (oldTitle) {
    oldTitle.replaceWith(
      app.el('div', { className: 'layer-header-row' },
        app.el('h3', { className: 'layer-section-title' }, 'City Pins'),
        app.el('span', { className: 'layer-col-label' }, 'Labels')
      )
    );
  }

  // Wrap existing Tier 1, 2, 3 rows with right-aligned label checkboxes
  const existingRows = [...pinsSection.querySelectorAll(':scope > label.layer-row')];
  existingRows.forEach((row, idx) => {
    const tier = idx + 1;
    const lblCb = app.el('input', {
      type: 'checkbox',
      checked: tierLabels[tier],
      title: `Show Tier ${tier} city labels`,
      onChange: (e) => {
        tierLabels[tier] = e.target.checked;
        applyAll();
      },
    });
    const wrap = app.el('div', { className: 'layer-row-split' });
    pinsSection.insertBefore(wrap, row);
    wrap.append(row, lblCb);
  });

  // New "SITES" section positioned directly below City Pins and above Landmarks
  const btnRow = app.el('div', { className: 'sites-toggle-row' });
  GROUPS.forEach((g) => {
    const btn = app.el('button', {
      type: 'button',
      className: 'sites-toggle-btn',
      title: `${g.label} (${idsByCat[g.id].size})`,
      style: `--site-color:${g.color};`,
      onClick: () => {
        groupPins[g.id] = !groupPins[g.id];
        btn.classList.toggle('is-active', groupPins[g.id]);
        btn.setAttribute('aria-pressed', String(groupPins[g.id]));
        applyAll();
        app.emit('layers:changed', app.getState().layers);
      },
    }, g.label);
    btn.setAttribute('aria-pressed', 'false');
    btnRow.append(btn);
  });

  const sitesSection = app.el(
    'div',
    { className: 'layer-section sites-layer-section' },
    app.el('h3', { className: 'layer-section-title' }, 'SITES'),
    btnRow
  );
  pinsSection.insertAdjacentElement('afterend', sitesSection);

  function applyAll() {
    if (app.getState().mode === '1911') return;
    const { layers, selected } = app.getState();
    const activeStateId = selected?.mode === 'modern'
      ? (selected.type === 'state' ? selected.id : selected.parentStateId)
      : null;
    const selectedCityId = selected?.mode === 'modern' && selected.type === 'city' ? selected.id : null;

    document.querySelectorAll('.cities-group .city-group').forEach((node) => {
      const id = node.getAttribute('data-city-id');
      const city = cityById.get(id);
      if (!city) return;
      const st = stateById.get(city.stateId);
      const regionOn = !st || Boolean(layers.regions[st.region]);
      const isInActiveState = Boolean(activeStateId && city.stateId === activeStateId);
      const isPrimary = id === selectedCityId;
      const cat = catByCityId.get(id);
      const labelEl = node.querySelector('.city-label');

      if (cat) {
        node.classList.add(`cat-${cat}`);
        if (!regionOn) {
          node.style.display = 'none';
        } else if (isPrimary || isInActiveState || groupPins[cat]) {
          node.style.display = '';
        } else {
          node.style.display = 'none';
        }
        if (labelEl) {
          if (isPrimary) labelEl.style.display = '';
          else labelEl.style.display = (layers.cityLabels && groupPins[cat]) ? '' : 'none';
        }
      } else {
        if (labelEl) {
          if (isPrimary) labelEl.style.display = '';
          else labelEl.style.display = (layers.cityLabels && tierLabels[city.tier]) ? '' : 'none';
        }
      }
    });
  }

  app.on('layers:changed', () => setTimeout(applyAll, 0));
  app.on('place:selected', () => setTimeout(applyAll, 0));
  setTimeout(applyAll, 0);
}
