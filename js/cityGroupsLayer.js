// Compact "City Groups" toggle section inside #layer-panel for Historic+Temple, Regional Hubs, and Nature & Scenic.
// Zero edits to locked mapEngine.js — toggles matching city pins directly by data-city-id.

const GROUPS = [
  { id: 'historic', label: 'Historic+Temple', color: '#b45309' },
  { id: 'hub', label: 'Regional Hubs', color: '#1d4ed8' },
  { id: 'nature', label: 'Nature & Scenic', color: '#15803d' },
];

export async function initCityGroupsLayer(app) {
  const layerPanel = document.getElementById('layer-panel');
  if (!layerPanel) return;

  const places = await app.loadJSON('data/places.json');
  const idsByCat = {
    historic: new Set(),
    hub: new Set(),
    nature: new Set(),
  };

  for (const c of places.cities) {
    if (c.category && idsByCat[c.category]) {
      idsByCat[c.category].add(c.id);
    }
  }

  const enabled = {
    historic: true,
    hub: true,
    nature: true,
  };

  function applyVisibility() {
    if (app.getState().mode === '1911') return;
    document.querySelectorAll('.cities-group .city-group').forEach((node) => {
      const id = node.getAttribute('data-city-id');
      if (!id) return;
      for (const g of GROUPS) {
        if (idsByCat[g.id].has(id)) {
          if (!enabled[g.id]) node.style.display = 'none';
          break;
        }
      }
    });
  }

  const section = app.el(
    'div',
    { className: 'layer-section' },
    app.el('h3', { className: 'layer-section-title' }, 'City Groups'),
    ...GROUPS.map((g) => {
      const count = idsByCat[g.id].size;
      const cb = app.el('input', {
        type: 'checkbox',
        checked: enabled[g.id],
        onChange: (e) => {
          enabled[g.id] = e.target.checked;
          // Trigger mapEngine re-eval then apply our category hide filter
          app.emit('layers:changed', app.getState().layers);
          setTimeout(applyVisibility, 0);
        },
      });
      return app.el(
        'label',
        { className: 'layer-row' },
        cb,
        app.el('span', { className: 'pin-swatch', style: `background:${g.color}; border-radius:3px;` }),
        `${g.label} (${count})`
      );
    })
  );

  layerPanel.append(section);

  app.on('layers:changed', () => setTimeout(applyVisibility, 0));
  app.on('place:selected', () => setTimeout(applyVisibility, 0));
}
