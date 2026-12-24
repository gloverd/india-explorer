// Enhances the existing "City Pins" section in #layer-panel without modifying locked mapEngine.js:
// 1. Adds a right-aligned "Labels" column + independent label checkboxes for Tier 1/2/3.
// 2. Appends Historic+Temple (gray), Regional Hubs (dark gray), and Nature & Scenic (dark green)
//    directly to the bottom of "City Pins", decoupled from Tier 2/3 toggles.

const GROUPS = [
  { id: 'historic', label: 'Historic+Temple', color: '#64748b' },
  { id: 'hub', label: 'Regional Hubs', color: '#334155' },
  { id: 'nature', label: 'Nature & Scenic', color: '#166534' },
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

  // Group pin & label states (start visible only when user checks them so Tier 1/2/3 stay clean by default)
  const groupPins = { historic: false, hub: false, nature: false };
  const groupLabels = { historic: false, hub: false, nature: false };
  const tierLabels = { 1: true, 2: true, 3: true };

  // Find the existing "City Pins" section created by mapEngine.js
  const sections = [...layerPanel.querySelectorAll('.layer-section')];
  const pinsSection = sections.find(
    (s) => s.querySelector('.layer-section-title')?.textContent.trim() === 'City Pins'
  );
  if (!pinsSection) return;

  // Upgrade section title to a header row with right-aligned "Labels" column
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
    const wrap = app.el('div', { className: 'layer-row-split' }, row, lblCb);
    pinsSection.insertBefore(wrap, row);
    wrap.insertBefore(row, lblCb);
  });

  // Append Historic+Temple, Regional Hubs, and Nature & Scenic rows to bottom of City Pins
  GROUPS.forEach((g) => {
    const count = idsByCat[g.id].size;
    const lblCb = app.el('input', {
      type: 'checkbox',
      checked: groupLabels[g.id],
      disabled: !groupPins[g.id],
      title: `Show ${g.label} labels`,
      onChange: (e) => {
        groupLabels[g.id] = e.target.checked;
        applyAll();
      },
    });
    const pinCb = app.el('input', {
      type: 'checkbox',
      checked: groupPins[g.id],
      onChange: (e) => {
        groupPins[g.id] = e.target.checked;
        lblCb.disabled = !groupPins[g.id];
        applyAll();
      },
    });
    pinsSection.append(
      app.el('div', { className: 'layer-row-split' },
        app.el('label', { className: 'layer-row' },
          pinCb,
          app.el('span', { className: 'pin-swatch', style: `background:${g.color};` }),
          `${g.label} (${count})`
        ),
        lblCb
      )
    );
  });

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
          else labelEl.style.display = (layers.cityLabels && groupLabels[cat]) ? '' : 'none';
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
