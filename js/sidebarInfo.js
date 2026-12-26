// [LOCK AFTER PHASE 2]
// Wikipedia-style Info Sidebar for Modern India states, UTs, and cities.
// Updates ONLY #sidebar-info DOM — zero SVG re-renders.

function makeLandmarkFallback(name, regionColor, el) {
  const initial = (name || '?').trim().charAt(0).toUpperCase();
  const box = el('div', {
    className: 'landmark-thumb-fallback',
    style: regionColor ? `background: linear-gradient(135deg, ${regionColor}55, ${regionColor}22);` : '',
    'aria-hidden': 'true',
  },
    el('span', { className: 'landmark-fallback-icon' }, '⌖'),
    el('span', { className: 'landmark-fallback-initial' }, initial)
  );
  return box;
}

const REGION_VIEWS = {
  north: { lon: 77.2, lat: 29.2, scale: 2.3 },
  south: { lon: 77.8, lat: 12.6, scale: 2.6 },
  east: { lon: 86.2, lat: 23.0, scale: 3.1 },
  west: { lon: 73.8, lat: 20.2, scale: 2.8 },
  central: { lon: 79.4, lat: 22.8, scale: 3.2 },
  northeast: { lon: 92.6, lat: 25.8, scale: 4.0 },
  delhi: { lon: 77.21, lat: 28.61, scale: 8.5 },
};

export async function initSidebarInfo(app) {
  const panel = document.getElementById('sidebar-info');
  if (!panel) return;

  const places = await app.loadJSON('data/places.json');
  const stateById = new Map(places.states.map((s) => [s.id, s]));
  const cityById = new Map(places.cities.map((c) => [c.id, c]));
  const cityNameToId = new Map(
    places.cities.map((c) => [c.name.toLowerCase(), c.id])
  );
  const el = app.el;
  let lastReturnState = null; // { selection, scrollTop }
  let activeTempStateId = null;

  app.markInfoRendererRegistered();

  function renderEmptyModern() {
    panel.replaceChildren(
      el('div', { className: 'sidebar-empty' },
        el('h2', {}, 'Explore Modern India'),
        el('p', {}, 'Select any state, union territory, city pin, or landmark to view its regional scripts, historical names, demographics, cultural overview, and key heritage sites.'),
        el('div', { className: 'region-legend-mini' },
          ...Object.entries(places.regions).map(([key, info]) =>
            el('button', {
              type: 'button',
              className: 'legend-chip is-link',
              onClick: () => {
                const rv = REGION_VIEWS[key];
                if (rv) app.emit('map:zoomToCoords', rv);
              },
            },
              el('span', { className: 'region-swatch', style: `background:${info.color}` }),
              info.label
            )
          ),
          el('button', {
            type: 'button',
            className: 'legend-chip is-link',
            onClick: () => app.emit('map:focusPlace', { type: 'state', id: 'delhi', zoom: true }),
          },
            el('span', { className: 'region-swatch', style: 'background:var(--accent)' }),
            'Delhi NCR'
          )
        ),
        el('p', { className: 'empty-hint' }, 'Tip: Click any region chip above to jump straight there, or toggle Layers → Landmarks → UNESCO World Heritage.')
      )
    );
  }

  function renderEmpty1911() {
    panel.replaceChildren(
      el('div', { className: 'sidebar-empty' },
        el('h2', {}, '1911 — Ticket to Ride: India'),
        el('p', {}, 'Click any of the 39 historical railway cities on the map to view its 1911 name, modern equivalent, country/Partition context, and historical notes.')
      )
    );
  }

  function buildInfoboxRows(rows) {
    const table = el('dl', { className: 'infobox-grid' });
    for (const [label, valueNode] of rows) {
      if (!valueNode) continue;
      table.append(
        el('dt', {}, label),
        el('dd', {}, valueNode)
      );
    }
    return table;
  }

  function buildScriptStrip(item) {
    const chips = [];
    if (item.transliteration) {
      chips.push(
        el('div', { className: 'script-chip' },
          el('span', { className: 'script-label' }, 'Transliteration'),
          el('span', { className: 'script-text script-roman' }, item.transliteration)
        )
      );
    }
    if (item.devanagari) {
      chips.push(
        el('div', { className: 'script-chip' },
          el('span', { className: 'script-label' }, 'Devanagari'),
          el('span', { className: 'script-text' }, item.devanagari)
        )
      );
    }
    if (
      item.localScript &&
      item.localScript.text &&
      item.localScript.text !== item.devanagari
    ) {
      chips.push(
        el('div', { className: 'script-chip' },
          el('span', { className: 'script-label' }, item.localScript.label || 'Local Script'),
          el('span', { className: 'script-text' }, item.localScript.text)
        )
      );
    } else if (item.localScript && item.localScript.label && item.localScript.label !== 'Hindi') {
      chips.push(
        el('div', { className: 'script-chip' },
          el('span', { className: 'script-label' }, item.localScript.label),
          el('span', { className: 'script-text' }, item.localScript.text)
        )
      );
    }
    if (!chips.length) return null;
    return el('div', { className: 'script-strip' }, ...chips);
  }

  function buildLandmarksGrid(landmarks, isStateView, regionColor, contextStateId) {
    if (!Array.isArray(landmarks) || landmarks.length === 0) return null;

    const cards = landmarks.map((lm) => {
      const thumbWrap = el('div', { className: 'landmark-thumb' });
      if (lm.image) {
        const img = el('img', {
          src: lm.image,
          alt: lm.name,
          loading: 'lazy',
        });
        img.addEventListener('error', () => {
          thumbWrap.replaceChildren(makeLandmarkFallback(lm.name, regionColor, el));
        }, { once: true });
        thumbWrap.append(img);
      } else {
        thumbWrap.append(makeLandmarkFallback(lm.name, regionColor, el));
      }

      let cityBadge = null;
      if (isStateView && lm.city) {
        const targetCityId = lm.cityId || cityNameToId.get(lm.city.toLowerCase());
        if (targetCityId && cityById.has(targetCityId)) {
          cityBadge = el('button', {
            type: 'button',
            className: 'landmark-city-badge is-link',
            onClick: (e) => {
              e.stopPropagation();
              app.emit('map:focusPlace', { type: 'city', id: targetCityId, zoom: true });
            },
          }, lm.city);
        } else {
          cityBadge = el('span', { className: 'landmark-city-badge' }, lm.city);
        }
      }

      const coordsText =
        typeof lm.lat === 'number' && typeof lm.lon === 'number'
          ? `${lm.lat.toFixed(2)}°N, ${lm.lon.toFixed(2)}°E`
          : null;

      return el('article', {
        className: `landmark-card is-clickable${lm.unesco ? ' is-unesco' : ''}`,
        tabIndex: 0,
        role: 'button',
        onPointerenter: () => {
          app.emit('preview:landmark', {
            ...lm,
            stateId: lm.stateId || contextStateId,
            stateName: lm.stateName || (stateById.get(lm.stateId || contextStateId)?.name || ''),
          });
        },
        onPointerleave: () => {
          app.emit('preview:landmark', null);
        },
        onClick: () => {
          lastReturnState = {
            selection: app.getState().selected,
            scrollTop: panel.scrollTop,
            stateId: contextStateId || lm.stateId,
          };
          app.emit('landmark:focus', {
            ...lm,
            stateId: lm.stateId || contextStateId,
            stateName: lm.stateName || (stateById.get(lm.stateId || contextStateId)?.name || ''),
          });
        },
        onKeydown: (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            lastReturnState = {
              selection: app.getState().selected,
              scrollTop: panel.scrollTop,
              stateId: contextStateId || lm.stateId,
            };
            app.emit('landmark:focus', {
              ...lm,
              stateId: lm.stateId || contextStateId,
              stateName: lm.stateName || (stateById.get(lm.stateId || contextStateId)?.name || ''),
            });
          }
        },
      },
        thumbWrap,
        el('div', { className: 'landmark-body' },
          el('h4', { className: 'landmark-name' }, lm.name),
          lm.description
            ? el('p', { className: 'landmark-desc-snippet' }, lm.description)
            : null,
          el('div', { className: 'landmark-meta' },
            lm.unesco
              ? el('span', { className: 'landmark-unesco-badge' }, lm.unescoYear ? `UNESCO ${lm.unescoYear}` : 'UNESCO')
              : null,
            cityBadge,
            coordsText ? el('span', { className: 'landmark-coords' }, coordsText) : null
          )
        )
      );
    });

    const showStateToggle = isStateView && contextStateId;
    const isToggleOn = Boolean(showStateToggle && activeTempStateId === contextStateId);
    const toggleBtn = showStateToggle
      ? el('button', {
          type: 'button',
          className: `section-toggle-chip${isToggleOn ? ' active' : ''}`,
          onClick: () => {
            activeTempStateId = activeTempStateId === contextStateId ? null : contextStateId;
            toggleBtn.classList.toggle('active', activeTempStateId === contextStateId);
            toggleBtn.textContent = activeTempStateId === contextStateId ? 'Showing on map' : 'Show on map';
            app.emit('landmarks:tempState', { stateId: activeTempStateId });
          },
        }, isToggleOn ? 'Showing on map' : 'Show on map')
      : null;

    return el('section', { className: 'info-section' },
      el('div', { className: 'info-section-header' },
        el('h3', { className: 'info-section-title' }, 'Key Landmarks'),
        toggleBtn
      ),
      el('div', { className: 'landmarks-grid' }, ...cards)
    );
  }

  function buildPlaceArticle(selection) {
    const isCity = selection.type === 'city';
    const item = isCity ? cityById.get(selection.id) : stateById.get(selection.id);
    if (!item) return null;

    const parentState = isCity ? stateById.get(item.stateId) : item;
    const regionInfo = parentState ? places.regions[parentState.region] : null;
    const regionColor = regionInfo?.color || '#8cb4dc';

    const badges = [];
    if (isCity) {
      if (parentState) {
        badges.push(
          el('button', {
            type: 'button',
            className: 'info-badge is-link',
            title: `View ${parentState.name}`,
            onClick: () => app.emit('map:focusPlace', { type: 'state', id: parentState.id, zoom: true }),
          },
            el('span', { className: 'region-swatch', style: `background:${regionColor}` }),
            parentState.shortName || parentState.name
          )
        );
      }
      badges.push(
        item.category
          ? el('span', { className: `info-badge site-badge cat-${item.category}` }, 'SITES')
          : el('span', { className: `info-badge tier-badge tier-${item.tier}` }, `Tier ${item.tier}`)
      );
    } else if (regionInfo) {
      const rv = REGION_VIEWS[parentState.region];
      badges.push(
        el('button', {
          type: 'button',
          className: 'info-badge is-link',
          title: `Zoom to ${regionInfo.label} India`,
          onClick: () => {
            if (rv) app.emit('map:zoomToCoords', rv);
          },
        },
          el('span', { className: 'region-swatch', style: `background:${regionColor}` }),
          regionInfo.label
        )
      );
    }

    const infoboxRows = [];
    if (isCity && parentState) {
      infoboxRows.push([
        'Parent State',
        el('button', {
          type: 'button',
          className: 'inline-link-btn',
          onClick: () => app.emit('map:focusPlace', { type: 'state', id: parentState.id, zoom: true }),
        }, parentState.name),
      ]);
      const siteLabel = { historic: 'Historic + Temples', hub: 'Regional Hubs', nature: 'Nature+Scenic' }[item.category];
      infoboxRows.push(item.category ? ['Category', `SITES · ${siteLabel || item.category}`] : ['Tier', `Tier ${item.tier}`]);
    } else if (!isCity && item.capital) {
      const capCity = cityById.get(item.capital);
      infoboxRows.push([
        'Capital',
        capCity
          ? el('button', {
              type: 'button',
              className: 'inline-link-btn',
              onClick: () => app.emit('map:focusPlace', { type: 'city', id: capCity.id, zoom: true }),
            }, capCity.name)
          : item.capital,
      ]);
    }

    if (item.historicalNames && item.historicalNames.length > 0) {
      infoboxRows.push(['Historical', item.historicalNames.join(' · ')]);
    }
    if (item.population) {
      infoboxRows.push(['Population', item.population]);
    }
    if (item.languages && item.languages.length > 0) {
      infoboxRows.push(['Languages', item.languages.join(', ')]);
    }
    if (item.religions) {
      infoboxRows.push(['Religions', item.religions]);
    }
    if (isCity && typeof item.lat === 'number' && typeof item.lon === 'number') {
      infoboxRows.push(['Coordinates', `${item.lat.toFixed(4)}°N, ${item.lon.toFixed(4)}°E`]);
    }

    const summarySection =
      Array.isArray(item.summary) && item.summary.length > 0
        ? el('section', { className: 'info-section' },
            el('h3', { className: 'info-section-title' }, 'Overview'),
            ...item.summary.map((p) => el('p', { className: 'info-para' }, p))
          )
        : null;

    let citiesSection = null;
    if (!isCity) {
      const childCities = places.cities
        .filter((c) => c.stateId === item.id)
        .sort((a, b) => (a.tier ?? 9) - (b.tier ?? 9) || a.name.localeCompare(b.name));
      if (childCities.length > 0) {
        citiesSection = el('section', { className: 'info-section' },
          el('h3', { className: 'info-section-title' }, `Mapped Cities (${childCities.length})`),
          el('div', { className: 'city-chip-row' },
            ...childCities.map((c) =>
              el('button', {
                type: 'button',
                className: c.category ? `city-chip cat-${c.category}` : `city-chip tier-${c.tier}`,
                onPointerenter: () => app.emit('preview:city', { id: c.id }),
                onPointerleave: () => app.emit('preview:city', null),
                onClick: () => {
                  app.emit('preview:city', null);
                  app.emit('map:focusPlace', { type: 'city', id: c.id, zoom: true });
                },
              },
                el('span', { className: 'city-chip-dot' }),
                c.name
              )
            )
          )
        );
      }
    }

    const header = el('header', { className: 'info-header' },
      el('div', { className: 'info-title-row' },
        el('h2', { className: 'info-title' }, item.name),
        el('div', { className: 'info-badges' }, ...badges)
      ),
      buildScriptStrip(item)
    );

    const coverWrap = item.coverImage
      ? el('div', { className: 'place-cover-wrap' },
          el('img', {
            src: item.coverImage,
            alt: `${item.name} cover`,
            loading: 'lazy',
            onError: (e) => { e.target.parentElement.remove(); },
          })
        )
      : null;

    return el('article', { className: 'info-article' },
      header,
      coverWrap,
      el('section', { className: 'infobox' }, buildInfoboxRows(infoboxRows)),
      summarySection,
      citiesSection,
      buildLandmarksGrid(item.landmarks, !isCity, regionColor, parentState?.id || null)
    );
  }

  function renderPlace(selection) {
    if (app.getState().mode === '1911') {
      if (!selection) renderEmpty1911();
      return;
    }
    if (!selection || selection.mode !== 'modern') {
      renderEmptyModern();
      return;
    }
    const article = buildPlaceArticle(selection);
    if (!article) {
      renderEmptyModern();
      return;
    }
    panel.replaceChildren(article);
    panel.scrollTop = 0;
  }

  function renderLandmarkDetail(lm) {
    const parentState = stateById.get(lm.stateId);
    const regionInfo = parentState ? places.regions[parentState.region] : null;
    const regionColor = regionInfo?.color || '#d97706';
    const cityId = lm.cityId || (lm.city ? cityNameToId.get(lm.city.toLowerCase()) : null);
    const mappedCity = cityId ? cityById.get(cityId) : null;

    const thumbWrap = el('div', { className: 'landmark-detail-thumb' });
    if (lm.image) {
      const img = el('img', { src: lm.image, alt: lm.name, loading: 'lazy' });
      img.addEventListener('error', () => {
        thumbWrap.replaceChildren(makeLandmarkFallback(lm.name, regionColor, el));
      }, { once: true });
      thumbWrap.append(img);
    } else {
      thumbWrap.append(makeLandmarkFallback(lm.name, regionColor, el));
    }

    const badges = [];
    if (lm.unesco) {
      badges.push(el('span', { className: 'info-badge unesco-badge' }, lm.unescoYear ? `UNESCO · ${lm.unescoYear}` : 'UNESCO'));
    }
    if (parentState) {
      badges.push(
        el('button', {
          type: 'button',
          className: 'info-badge is-link',
          onClick: () => app.emit('map:focusPlace', { type: 'state', id: parentState.id, zoom: true }),
        },
          el('span', { className: 'region-swatch', style: `background:${regionColor}` }),
          parentState.shortName || parentState.name
        )
      );
    }

    const rows = [];
    if (parentState) {
      rows.push([
        'Parent State',
        el('button', {
          type: 'button',
          className: 'inline-link-btn',
          onClick: () => app.emit('map:focusPlace', { type: 'state', id: parentState.id, zoom: true }),
        }, parentState.name),
      ]);
    }
    if (lm.city) {
      rows.push([
        'City',
        mappedCity
          ? el('button', {
              type: 'button',
              className: 'inline-link-btn',
              onClick: () => app.emit('map:focusPlace', { type: 'city', id: mappedCity.id, zoom: true }),
            }, mappedCity.name)
          : lm.city,
      ]);
    } else {
      rows.push(['Location', 'Outside mapped city (state-level site)']);
    }
    if (lm.unesco) {
      rows.push(['Heritage', `UNESCO World Heritage Site${lm.unescoYear ? ` (inscribed ${lm.unescoYear})` : ''}`]);
    }
    if (typeof lm.lat === 'number' && typeof lm.lon === 'number') {
      rows.push(['Coordinates', `${lm.lat.toFixed(4)}°N, ${lm.lon.toFixed(4)}°E`]);
    }

    panel.replaceChildren(
      el('article', { className: 'info-article' },
        parentState
          ? el('button', {
              type: 'button',
              className: 'back-chip-btn',
              onClick: () => {
                if (lastReturnState && lastReturnState.selection) {
                  const targetScroll = lastReturnState.scrollTop || 0;
                  renderPlace(lastReturnState.selection);
                  app.emit('landmark:clearFocus', {});
                  requestAnimationFrame(() => {
                    panel.scrollTop = targetScroll;
                  });
                } else {
                  app.emit('map:focusPlace', { type: 'state', id: parentState.id, zoom: false });
                }
              },
            }, `← Back to ${lastReturnState?.selection?.name || parentState.name}`)
          : null,
        el('header', { className: 'info-header' },
          el('div', { className: 'info-title-row' },
            el('h2', { className: 'info-title' }, lm.name),
            el('div', { className: 'info-badges' }, ...badges)
          )
        ),
        thumbWrap,
        lm.description
          ? el('p', { className: 'info-para' }, lm.description)
          : null,
        el('section', { className: 'infobox' }, buildInfoboxRows(rows)),
        el('div', { className: 'landmark-actions' },
          typeof lm.lat === 'number' && typeof lm.lon === 'number'
            ? el('button', {
                type: 'button',
                className: 'pill-btn active',
                onClick: () => app.emit('map:zoomToCoords', { lon: lm.lon, lat: lm.lat, scale: 6.5 }),
              }, 'Zoom to Pin')
            : null,
          lm.wikipedia
            ? el('a', {
                href: lm.wikipedia,
                target: '_blank',
                rel: 'noopener noreferrer',
                className: 'pill-btn wiki-link-btn',
              }, 'Read on Wikipedia ↗')
            : null
        )
      )
    );
    panel.scrollTop = 0;
  }

  function renderClusterDetail({ items, cityId, lon, lat, nextScale }) {
    const count = items.length;
    const city = cityId ? cityById.get(cityId) : null;
    const cityArticle = city
      ? el('div', { className: 'cluster-city-divider' },
          buildPlaceArticle({ mode: 'modern', type: 'city', id: city.id })
        )
      : null;

    panel.replaceChildren(
      el('article', { className: 'info-article' },
        el('header', { className: 'info-header' },
          el('div', { className: 'info-title-row' },
            el('h2', { className: 'info-title' },
              city ? `${city.name} · ${count} Clustered Site${count === 1 ? '' : 's'}` : `${count} Clustered Sites`
            ),
            el('div', { className: 'info-badges' },
              city
                ? (city.category
                    ? el('span', { className: `info-badge site-badge cat-${city.category}` }, 'SITES')
                    : el('span', { className: `info-badge tier-badge tier-${city.tier}` }, `Tier ${city.tier}`))
                : el('span', { className: 'info-badge unesco-badge' }, 'Landmarks')
            )
          ),
          el('p', { className: 'selection-meta' }, 'Select a landmark below to highlight its exact pin on the map, or zoom in to separate the cluster.')
        ),
        el('div', { className: 'landmark-actions' },
          el('button', {
            type: 'button',
            className: 'pill-btn active',
            onClick: () => app.emit('map:zoomToCoords', { lon, lat, scale: nextScale }),
          }, 'Zoom In to Separate')
        ),
        buildLandmarksGrid(items, true, '#d97706', city?.stateId || null),
        cityArticle
      )
    );
    panel.scrollTop = 0;
  }

  app.buildCityOverviewNode = (cityId) => buildPlaceArticle({ mode: 'modern', type: 'city', id: cityId });

  app.on('place:selected', (sel) => {
    const newStateId = sel?.type === 'state' ? sel.id : sel?.parentStateId || null;
    if (activeTempStateId && newStateId !== activeTempStateId) {
      activeTempStateId = null;
      app.emit('landmarks:tempState', { stateId: null });
    }
    renderPlace(sel);
  });
  app.on('landmark:focus', (lm) => {
    if (app.getState().mode === '1911') return;
    if (activeTempStateId && lm.stateId !== activeTempStateId) {
      activeTempStateId = null;
      app.emit('landmarks:tempState', { stateId: null });
    }
    renderLandmarkDetail(lm);
  });
  app.on('landmark:clusterSelected', (payload) => {
    if (app.getState().mode === '1911') return;
    renderClusterDetail(payload);
  });
  app.on('mode:changed', ({ mode }) => {
    if (mode === 'modern') {
      renderPlace(app.getState().selected);
    } else {
      renderEmpty1911();
    }
  });

  renderPlace(app.getState().selected);
}
