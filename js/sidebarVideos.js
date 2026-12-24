// [LOCK AFTER PHASE 4]
// Curated Video Sidebar scoped to selected city, parent state, or General India ('india').
// Purely data-driven from data/videos.json; persists watched/votes/hidden via storage.js.

export async function initSidebarVideos(app, storage) {
  const panel = document.getElementById('sidebar-videos');
  const badge = document.getElementById('video-count-badge');
  if (!panel) return;

  const [videos, places] = await Promise.all([
    app.loadJSON('data/videos.json'),
    app.loadJSON('data/places.json'),
  ]);

  const el = app.el;
  const stateById = new Map(places.states.map((s) => [s.id, s]));
  const cityById = new Map(places.cities.map((c) => [c.id, c]));

  let showHidden = false;
  let watchFilter = 'all'; // 'all' | 'unwatched' | 'watched' | 'starred' | 'up' | 'down'
  let tagFilter = 'all';
  let density = 'list'; // 'list' (1-wide) | 'grid' (2-wide)
  let showAllScope = true; // when nothing is selected, default to All Videos so tag filters work across the catalog
  let highlightedVideoId = null;
  let clusterVideoIds = null;
  let activeDialog = null;

  // Dynamically derive unique topic tags from data/videos.json
  const allTags = [...new Set(
    (Array.isArray(videos) ? videos : []).flatMap((v) =>
      Array.isArray(v.tags) ? v.tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean) : []
    )
  )].sort();

  function openVideoDialog(v) {
    if (activeDialog) activeDialog.remove();
    const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}`;
    const embedUrl = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(v.id)}?autoplay=1`;

    const close = () => {
      activeDialog?.close();
      activeDialog?.remove();
      activeDialog = null;
    };

    const dlg = el('dialog', { className: 'video-dialog', onClick: (e) => { if (e.target === dlg) close(); } },
      el('div', { className: 'video-dialog-head' },
        el('div', {},
          el('h3', { className: 'video-dialog-title' }, v.title),
          el('p', { className: 'selection-meta' }, `${v.channel}${v.duration ? ` · ${v.duration}` : ''}`)
        ),
        el('div', { className: 'video-dialog-actions' },
          el('a', { href: watchUrl, target: '_blank', rel: 'noopener noreferrer', className: 'header-mini-btn' }, 'Open on YouTube ↗'),
          el('button', { type: 'button', className: 'header-mini-btn', onClick: close }, 'Close')
        )
      ),
      el('div', { className: 'video-embed-wrap' },
        el('iframe', {
          src: embedUrl,
          title: v.title,
          allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture',
          allowFullScreen: true,
        })
      )
    );
    document.body.append(dlg);
    activeDialog = dlg;
    dlg.showModal();
  }

  function getScopedVideos(selection) {
    if (!Array.isArray(videos) || videos.length === 0) {
      return { heading: 'General India', items: [] };
    }
    if (!selection || selection.mode !== 'modern') {
      if (showAllScope) {
        return { heading: 'All Videos', items: videos };
      }
      const items = videos.filter((v) => v.scope === 'general' || v.placeId === 'india');
      return { heading: 'General India', items };
    }
    if (selection.type === 'city') {
      const city = cityById.get(selection.id);
      const st = city ? stateById.get(city.stateId) : null;
      const cityVids = videos.filter((v) => v.placeId === selection.id);
      const stateVids = st
        ? videos.filter((v) => v.placeId === st.id && v.scope === 'state')
        : [];
      return {
        heading: city ? `${city.name}${st ? ` · ${st.shortName || st.name}` : ''}` : selection.id,
        items: [...cityVids, ...stateVids],
      };
    }
    if (selection.type === 'state') {
      const st = stateById.get(selection.id);
      const items = videos.filter(
        (v) => v.placeId === selection.id || v.stateId === selection.id
      );
      return { heading: st ? st.name : selection.id, items };
    }
    return {
      heading: 'General India',
      items: videos.filter((v) => v.scope === 'general' || v.placeId === 'india'),
    };
  }

  function openSuggestDialog() {
    if (activeDialog) activeDialog.remove();
    const urlInput = el('input', { type: 'url', className: 'editor-input', style: 'max-width:none; width:100%;', placeholder: 'https://www.youtube.com/watch?v=...' });
    const placeInput = el('input', { type: 'text', className: 'editor-input', style: 'max-width:none; width:100%;', placeholder: 'City / State (optional, e.g. Jaipur)' });
    const noteInput = el('input', { type: 'text', className: 'editor-input', style: 'max-width:none; width:100%;', placeholder: 'Why it is great (optional)' });
    const statusMsg = el('p', { className: 'selection-meta' });

    const close = () => {
      activeDialog?.close();
      activeDialog?.remove();
      activeDialog = null;
    };

    const dlg = el('dialog', { className: 'video-dialog', style: 'max-width:460px;', onClick: (e) => { if (e.target === dlg) close(); } },
      el('div', { className: 'video-dialog-head' },
        el('div', {},
          el('h3', { className: 'video-dialog-title' }, 'Suggest a Video'),
          el('p', { className: 'selection-meta' }, 'Saved to the central Google Sheet tagged NEW for review.')
        ),
        el('button', { type: 'button', className: 'header-mini-btn', onClick: close }, 'Close')
      ),
      el('div', { style: 'padding:14px 16px; display:flex; flex-direction:column; gap:10px;' },
        urlInput,
        placeInput,
        noteInput,
        statusMsg,
        el('button', {
          type: 'button',
          className: 'pill-btn active',
          onClick: async () => {
            if (!urlInput.value.trim()) {
              statusMsg.textContent = 'Paste a YouTube URL first.';
              return;
            }
            statusMsg.textContent = 'Sending…';
            try {
              await storage.submitRecommendation({
                url: urlInput.value.trim(),
                place: placeInput.value.trim(),
                note: noteInput.value.trim(),
              });
              statusMsg.textContent = '✓ Sent! Thank you for the recommendation.';
              urlInput.value = '';
              placeInput.value = '';
              noteInput.value = '';
            } catch (err) {
              statusMsg.textContent = `Could not send: ${err.message}`;
            }
          },
        }, 'Submit Recommendation')
      )
    );
    document.body.append(dlg);
    activeDialog = dlg;
    dlg.showModal();
  }

  function buildVideoCard(v) {
    const watched = storage.isWatched(v.id);
    const starred = storage.isStarred(v.id, v.channel);
    const favCh = storage.isFavoriteChannel(v.channel);
    const vote = storage.getVote(v.id);
    const hidden = storage.isHidden(v.id);
    const gc = storage.getGroupCounts ? storage.getGroupCounts(v.id) : { up: 0, down: 0, starred: 0 };
    const isHighlighted = highlightedVideoId === v.id;

    const thumbWrap = el('div', {
      className: `video-thumb-wrap${watched ? ' is-watched' : ''}`,
      onClick: () => openVideoDialog(v),
    });

    const img = el('img', {
      src: `https://i.ytimg.com/vi/${encodeURIComponent(v.id)}/hqdefault.jpg`,
      alt: v.title,
      loading: 'lazy',
    });
    img.addEventListener('error', () => {
      thumbWrap.replaceChildren(
        el('div', { className: 'video-thumb-fallback' }, '▶'),
        v.duration ? el('span', { className: 'video-duration' }, v.duration) : null
      );
    }, { once: true });
    thumbWrap.append(img);

    if (v.duration) {
      thumbWrap.append(el('span', { className: 'video-duration' }, v.duration));
    }
    if (watched) {
      thumbWrap.append(el('span', { className: 'video-watched-overlay' }, '✓ Watched'));
    }

    const tags = Array.isArray(v.tags) ? v.tags : [];
    const parentState = v.stateId
      ? stateById.get(v.stateId)
      : (cityById.get(v.placeId)
          ? stateById.get(cityById.get(v.placeId).stateId)
          : stateById.get(v.placeId));
    const stateChip = parentState
      ? el('button', {
          type: 'button',
          className: 'video-state-chip',
          title: `View ${parentState.name}`,
          onClick: (e) => {
            e.stopPropagation();
            app.emit('map:focusPlace', { type: 'state', id: parentState.id, zoom: true });
          },
        }, parentState.shortName || parentState.name)
      : el('span', { className: 'video-state-chip is-general' }, 'India');

    return el('article', {
      className: `video-card${watched ? ' is-watched' : ''}${hidden ? ' is-hidden' : ''}${isHighlighted ? ' is-highlighted' : ''}`,
      dataset: { videoId: v.id },
      onPointerenter: () => app.emit('preview:video', v),
      onPointerleave: () => app.emit('preview:video', null),
    },
      thumbWrap,
      el('div', { className: 'video-card-body' },
        el('button', {
          type: 'button',
          className: 'video-title-btn',
          onClick: () => openVideoDialog(v),
        }, v.title),
        el('div', { className: 'video-channel' },
          v.channel,
          v.locationLabel ? ` · ${v.locationLabel}` : '',
          v.channel
            ? el('button', {
                type: 'button',
                className: `fav-channel-btn${favCh ? ' active' : ''}`,
                title: favCh ? 'Auto-starring all videos from this channel (click to remove)' : 'Auto-star all videos from this channel',
                onClick: () => storage.toggleFavoriteChannel(v.channel),
              }, favCh ? '★ Fav ch' : '☆ Fav ch')
            : null
        ),
        tags.length > 0 || stateChip
          ? el('div', { className: 'video-tags' },
              stateChip,
              ...tags.map((t) => el('span', { className: 'video-tag' }, t))
            )
          : null,
        el('div', { className: 'video-actions' },
          el('button', {
            type: 'button',
            className: `video-action-btn${watched ? ' active' : ''}`,
            onClick: () => storage.toggleWatched(v.id),
          }, watched ? '✓ Watched' : 'Mark Watched'),
          el('button', {
            type: 'button',
            className: `video-action-btn${starred ? ' is-star' : ''}`,
            title: favCh ? 'Starred via favorite channel' : 'Star as Outstanding',
            'aria-label': 'Star video as Outstanding',
            onClick: () => storage.toggleStar(v.id),
          }, `${starred ? '★' : '☆'}${gc.starred ? ` ${gc.starred}` : ''}`),
          el('button', {
            type: 'button',
            className: `video-action-btn${vote === 'up' ? ' is-up' : ''}`,
            title: 'Thumbs up',
            'aria-label': 'Thumbs up',
            onClick: () => storage.setVote(v.id, 'up'),
          }, `👍${gc.up ? ` ${gc.up}` : ''}`),
          el('button', {
            type: 'button',
            className: `video-action-btn${vote === 'down' ? ' is-down' : ''}`,
            title: 'Thumbs down (hide)',
            'aria-label': 'Thumbs down',
            onClick: () => storage.setVote(v.id, 'down'),
          }, `👎${gc.down ? ` ${gc.down}` : ''}`)
        )
      )
    );
  }

  function buildFilterBar() {
    const mk = (id, label) => el('button', {
      type: 'button',
      className: `section-toggle-chip${watchFilter === id ? ' active' : ''}`,
      onClick: () => {
        watchFilter = id;
        render();
      },
    }, label);
    return el('div', { className: 'videos-filter-bar' },
      mk('all', 'All'),
      mk('unwatched', 'Unwatched'),
      mk('watched', 'Watched'),
      mk('starred', '★'),
      mk('up', '👍'),
      mk('down', '👎')
    );
  }

  function buildDensityToggle() {
    return el('div', { className: 'density-toggle', role: 'group', 'aria-label': 'Card layout' },
      el('button', {
        type: 'button',
        className: `density-btn${density === 'list' ? ' active' : ''}`,
        title: '1 column',
        'aria-label': '1 column',
        onClick: () => { density = 'list'; render(); },
      }, '☰'),
      el('button', {
        type: 'button',
        className: `density-btn${density === 'grid' ? ' active' : ''}`,
        title: '2 columns',
        'aria-label': '2 columns',
        onClick: () => { density = 'grid'; render(); },
      }, '⊞')
    );
  }

  function emitFilteredIds(list) {
    app.emit('videos:filterChanged', {
      visibleIds: list.map((v) => v.id),
      isFiltered: watchFilter !== 'all' || tagFilter !== 'all' || showHidden,
    });
  }

  function buildTagBar() {
    if (!allTags.length) return null;
    const mk = (tag, label) => el('button', {
      type: 'button',
      className: `section-toggle-chip tag-filter-chip${tagFilter === tag ? ' active' : ''}`,
      onClick: () => {
        tagFilter = tag;
        render();
      },
    }, label);
    return el('div', { className: 'videos-filter-bar videos-tag-bar' },
      mk('all', 'All Tags'),
      ...allTags.map((t) => mk(t, t))
    );
  }

  function applyFilters(list) {
    return list.filter((v) => {
      if (watchFilter === 'down') {
        if (storage.getVote(v.id) !== 'down') return false;
      } else {
        if (!showHidden && storage.isHidden(v.id)) return false;
        if (watchFilter === 'watched' && !storage.isWatched(v.id)) return false;
        if (watchFilter === 'unwatched' && storage.isWatched(v.id)) return false;
        if (watchFilter === 'starred' && !storage.isStarred(v.id, v.channel)) return false;
        if (watchFilter === 'up' && storage.getVote(v.id) !== 'up') return false;
      }
      if (tagFilter !== 'all') {
        const vTags = Array.isArray(v.tags) ? v.tags.map((t) => String(t).trim().toLowerCase()) : [];
        if (!vTags.includes(tagFilter)) return false;
      }
      return true;
    });
  }

  function render() {
    if (Array.isArray(clusterVideoIds) && clusterVideoIds.length > 0) {
      const idSet = new Set(clusterVideoIds);
      const rawCluster = videos.filter((v) => idSet.has(v.id));
      const hiddenCount = rawCluster.filter((v) => storage.isHidden(v.id)).length;
      const visibleCluster = applyFilters(rawCluster);
      if (badge) {
        badge.textContent = String(visibleCluster.length);
        badge.hidden = visibleCluster.length === 0;
      }
      panel.replaceChildren(
        el('div', { className: 'videos-header' },
          el('div', {},
            el('h3', { className: 'videos-scope-title' }, `Cluster (${rawCluster.length})`),
            el('p', { className: 'selection-meta' }, `${visibleCluster.length} shown${hiddenCount ? ` · ${hiddenCount} hidden` : ''}`)
          ),
          el('button', {
            type: 'button',
            className: 'section-toggle-chip',
            onClick: () => {
              clusterVideoIds = null;
              render();
            },
          }, 'Show scoped')
        ),
        buildFilterBar(),
        buildTagBar(),
        visibleCluster.length > 0
          ? el('div', { className: 'videos-list' }, ...visibleCluster.map(buildVideoCard))
          : el('div', { className: 'sidebar-empty', style: 'margin-top:12px;' }, el('p', {}, 'No videos match the current filter.'))
      );
      return;
    }

    const sel = app.getState().selected;
    const { heading, items } = getScopedVideos(sel);
    const hiddenItems = items.filter((v) => storage.isHidden(v.id));
    const visibleItems = applyFilters(items);

    if (badge) {
      badge.textContent = String(visibleItems.length);
      badge.hidden = visibleItems.length === 0;
    }

    const headerActions = el('div', { style: 'display:flex; gap:5px; flex-wrap:wrap; justify-content:flex-end; align-items:center;' },
      buildDensityToggle(),
      el('button', {
        type: 'button',
        className: 'section-toggle-chip',
        onClick: openSuggestDialog,
      }, '+ Suggest'),
      !sel || sel.mode !== 'modern'
        ? el('button', {
            type: 'button',
            className: 'section-toggle-chip',
            onClick: () => {
              showAllScope = !showAllScope;
              render();
            },
          }, showAllScope ? 'General only' : 'All videos')
        : null,
      hiddenItems.length > 0
        ? el('button', {
            type: 'button',
            className: 'section-toggle-chip',
            onClick: () => {
              showHidden = !showHidden;
              render();
            },
          }, showHidden ? 'Hide disliked' : `Show hidden (${hiddenItems.length})`)
        : null
    );

    const headerRow = el('div', { className: 'videos-header' },
      el('div', {},
        el('h3', { className: 'videos-scope-title' }, heading),
        el('p', { className: 'selection-meta' },
          `${visibleItems.length} video${visibleItems.length === 1 ? '' : 's'}${hiddenItems.length ? ` · ${hiddenItems.length} hidden` : ''}`
        )
      ),
      headerActions
    );

    emitFilteredIds(applyFilters(videos));

    if (visibleItems.length === 0) {
      panel.replaceChildren(
        headerRow,
        buildFilterBar(),
        buildTagBar(),
        el('div', { className: 'sidebar-empty', style: 'margin-top:12px;' },
          el('p', {},
            videos.length === 0
              ? 'No curated videos loaded yet. Drop approved videos into data/videos.json (or use the Phase 7 Curator tool) and reload — no JS edits needed.'
              : 'No videos match the current location or filter.'
          )
        )
      );
      return;
    }

    panel.replaceChildren(
      headerRow,
      buildFilterBar(),
      buildTagBar(),
      el('div', { className: `videos-list${density === 'grid' ? ' is-grid-2' : ''}` }, ...visibleItems.map(buildVideoCard))
    );

    if (highlightedVideoId) {
      const target = panel.querySelector(`[data-video-id="${CSS.escape(highlightedVideoId)}"]`);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }

  app.on('place:selected', () => {
    highlightedVideoId = null;
    clusterVideoIds = null;
    render();
  });
  app.on('mode:changed', render);
  app.on('storage:changed', render);
  app.on('sidebar:tabChanged', ({ tab, highlightVideoId, clusterVideoIds: incomingCluster }) => {
    if (tab !== 'videos') return;
    if (Array.isArray(incomingCluster) && incomingCluster.length > 0) {
      highlightedVideoId = null;
      clusterVideoIds = incomingCluster;
      render();
      return;
    }
    if (highlightVideoId) {
      clusterVideoIds = null;
      highlightedVideoId = highlightVideoId;
      const found = videos.find((v) => v.id === highlightVideoId);
      if (found) {
        panel.replaceChildren(
          el('div', { className: 'videos-header' },
            el('h3', { className: 'videos-scope-title' }, 'Search Result'),
            el('button', {
              type: 'button',
              className: 'section-toggle-chip',
              onClick: () => {
                highlightedVideoId = null;
                render();
              },
            }, 'Show scoped')
          ),
          el('div', { className: 'videos-list' }, buildVideoCard(found))
        );
      } else {
        render();
      }
    }
  });

  render();
}
