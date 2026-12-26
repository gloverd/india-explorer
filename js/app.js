import { initMapEngine } from './mapEngine.js';
import { initSidebarInfo } from './sidebarInfo.js';
import { initLandmarksLayer } from './landmarksLayer.js';
import { initMode1911 } from './mode1911.js';
import { createStorage } from './storage.js';
import { initSidebarVideos } from './sidebarVideos.js';
import { initSearch } from './search.js';
import { initVideosMapLayer } from './videosMapLayer.js';
import { initCityGroupsLayer } from './cityGroupsLayer.js';
import { initSidebarMovies } from './sidebarMovies.js';
import { initMoviesMapLayer } from './moviesMapLayer.js';
import { initClusterTab } from './clusterTab.js';
import { initNeighborsLayer } from './neighborsLayer.js';
import { initInterestingLayer } from './interestingLayer.js';

const DEFAULT_LAYERS = {
  regions: {
    north: true,
    south: true,
    east: true,
    west: true,
    central: true,
    northeast: true,
  },
  stateLabels: true,
  cityPins: { 1: true, 2: true, 3: false },
  cityLabels: true,
};

function cloneLayers(layers) {
  return {
    regions: { ...layers.regions },
    stateLabels: Boolean(layers.stateLabels),
    cityPins: { ...layers.cityPins },
    cityLabels: Boolean(layers.cityLabels),
  };
}

function createApp() {
  const bus = new EventTarget();
  const dataCache = new Map();
  let mapContext = null;
  let infoRendererRegistered = false;

  const state = {
    mode: 'modern',
    selected: null,
    activeTab: 'info',
    quizActive: false,
    layers: cloneLayers(DEFAULT_LAYERS),
  };

  function on(eventName, handler) {
    const wrapped = (e) => handler(e.detail, e);
    bus.addEventListener(eventName, wrapped);
    return () => bus.removeEventListener(eventName, wrapped);
  }

  function emit(eventName, detail = {}) {
    bus.dispatchEvent(new CustomEvent(eventName, { detail }));
  }

  function getState() {
    return {
      ...state,
      layers: cloneLayers(state.layers),
    };
  }

  function setMode(mode) {
    if (mode !== 'modern' && mode !== '1911') return;
    if (state.mode === mode) return;
    state.mode = mode;
    document.documentElement.dataset.mode = mode;
    state.selected = null;
    emit('mode:changed', { mode });
    emit('place:selected', null);
  }

  function selectPlace(selection) {
    state.selected = selection || null;
    emit('place:selected', state.selected);
  }

  function setLayers(updater) {
    const next = typeof updater === 'function' ? updater(cloneLayers(state.layers)) : updater;
    state.layers = cloneLayers(next);
    emit('layers:changed', cloneLayers(state.layers));
  }

  function snapshotLayers() {
    return cloneLayers(state.layers);
  }

  function restoreLayers(snapshot) {
    if (!snapshot) return;
    state.layers = cloneLayers(snapshot);
    emit('layers:changed', cloneLayers(state.layers));
  }

  function setActiveTab(tab, opts = {}) {
    if (!['info', 'videos', 'movies'].includes(tab)) return;
    state.activeTab = tab;
    const buttons = document.querySelectorAll('#sidebar-tabs .tab-btn');
    buttons.forEach((btn) => {
      const isMatch = btn.dataset.tab === tab;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-selected', String(isMatch));
    });
    const mapIds = {
      info: 'sidebar-info',
      videos: 'sidebar-videos',
      movies: 'sidebar-movies',
    };
    for (const [k, id] of Object.entries(mapIds)) {
      const p = document.getElementById(id);
      if (p) {
        p.hidden = tab !== k;
        p.classList.toggle('active', tab === k);
      }
    }
    const menuPanel = document.getElementById('sidebar-menu');
    if (menuPanel) {
      menuPanel.hidden = true;
      menuPanel.classList.remove('active');
    }
    emit('sidebar:tabChanged', { tab, ...opts });
  }

  function setQuizActive(active) {
    state.quizActive = Boolean(active);
    emit('quiz:stateChanged', { active: state.quizActive });
  }

  let activeMediaPins = { type: null, items: [] };
  let landmarksLayerOn = false;

  function setActiveMediaPins(type, items) {
    activeMediaPins = { type, items: Array.isArray(items) ? items : [] };
    emit('mediaPins:changed', activeMediaPins);
  }

  function getActiveMediaPins() {
    return activeMediaPins;
  }

  function setLandmarksLayerOn(on) {
    landmarksLayerOn = Boolean(on);
    emit('landmarksLayer:toggled', { on: landmarksLayerOn });
  }

  function isLandmarksLayerOn() {
    return landmarksLayerOn;
  }

  function registerMapContext(ctx) {
    mapContext = ctx;
  }

  function getMapContext() {
    return mapContext;
  }

  function markInfoRendererRegistered() {
    infoRendererRegistered = true;
  }

  const SYNC_URL = 'https://script.google.com/macros/s/AKfycbxq1wTofWw94Rao7rufjbXoMyhlbhD_FjKNGJFU0g37dUrXCfZFLc6Z5OEbfv8tl00hGg/exec';
  let cloudVideoCount = 0;

  function formatDuration(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(s)) return s;
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) {
      const hh = d.getHours();
      const mm = String(d.getMinutes()).padStart(2, '0');
      const ss = String(d.getSeconds()).padStart(2, '0');
      // Google Sheets stores MM:SS as 1899-12-30 HH:MM:00 when unquoted
      return hh > 0 ? `${hh}:${mm}:${ss}` : `${mm}:${ss}`;
    }
    return s;
  }

  async function loadJSON(path) {
    if (dataCache.has(path)) return dataCache.get(path);
    const resp = await fetch(path, { cache: 'no-store' });
    if (!resp.ok) {
      throw new Error(`Failed to load ${path} (HTTP ${resp.status})`);
    }
    let data = await resp.json();
    // Merge live cloud videos from Google Sheet Videos tab transparently for all modules
    if (path === 'data/videos.json' && Array.isArray(data) && SYNC_URL) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 4500);
        const sResp = await fetch(SYNC_URL, { cache: 'no-store', signal: ctrl.signal });
        clearTimeout(timer);
        if (sResp.ok) {
          const sJson = await sResp.json();
          if (Array.isArray(sJson.videos) && sJson.videos.length > 0) {
            const seen = new Set(data.map((v) => v.id));
            const extras = sJson.videos
              .filter((v) => v && v.id && !seen.has(v.id))
              .map((v) => ({ ...v, duration: formatDuration(v.duration) }));
            cloudVideoCount = extras.length;
            if (extras.length > 0) data = [...data, ...extras];
          }
        }
      } catch (err) {
        console.warn('Cloud Videos tab fetch skipped:', err);
      }
      data = data.map((v) => ({ ...v, duration: formatDuration(v.duration) }));
    }
    dataCache.set(path, data);
    return data;
  }

  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'className') node.className = v;
      else if (k === 'dataset') Object.assign(node.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else if (v === true) node.setAttribute(k, '');
      else node.setAttribute(k, String(v));
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined || child === false) continue;
      node.append(typeof child === 'string' || typeof child === 'number'
        ? document.createTextNode(String(child))
        : child);
    }
    return node;
  }

  // Central click router: in quiz mode, quizMode.js handles map:click directly.
  on('map:click', (payload) => {
    if (state.quizActive) return;
    if (!payload || payload.type === 'empty') {
      selectPlace(null);
      return;
    }
    if (
      payload.type === 'state' &&
      state.selected?.mode === state.mode &&
      state.selected?.type === 'state' &&
      state.selected?.id === payload.id
    ) {
      selectPlace(null);
      return;
    }
    selectPlace({
      mode: state.mode,
      type: payload.type,
      id: payload.id,
      name: payload.name || payload.id,
      parentStateId: payload.parentStateId || null,
    });
    // Always switch to Overview when clicking a city or state on the map
    if (state.activeTab !== 'info') setActiveTab('info');
  });

  on('mode:set', (mode) => setMode(mode));

  on('sidebar:openTab', ({ tab, ...rest }) => {
    setActiveTab(tab || 'info', rest);
  });

  // Minimal Phase-1 placeholder in #sidebar-info until Phase 2 sidebarInfo.js registers
  function renderFallbackInfo(selection) {
    if (infoRendererRegistered) return;
    const panel = document.getElementById('sidebar-info');
    if (!panel) return;
    panel.replaceChildren();
    if (!selection) {
      panel.append(
        el('div', { className: 'sidebar-empty' },
          el('h2', {}, 'Explore India'),
          el('p', {}, 'Click any state, union territory, or city pin on the map to inspect its location and regional context.'),
          el('p', {}, 'Use the Quick Zoom pills, Layers menu, or the Delhi NCR inset box to navigate.')
        )
      );
      return;
    }
    const label = selection.name || selection.id;
    const typeLabel = selection.type === 'city' ? 'City' : 'State / Union Territory';
    panel.append(
      el('div', { className: 'selection-card' },
        el('h2', {}, label),
        el('p', { className: 'selection-meta' }, `${typeLabel} selected (Phase 2 will load full facts, scripts, and landmarks here).`)
      )
    );
  }

  on('place:selected', renderFallbackInfo);

  return {
    on,
    emit,
    getState,
    setMode,
    selectPlace,
    setLayers,
    snapshotLayers,
    restoreLayers,
    setActiveTab,
    setQuizActive,
    registerMapContext,
    getMapContext,
    markInfoRendererRegistered,
    loadJSON,
    getCloudVideoCount: () => cloudVideoCount,
    setActiveMediaPins,
    getActiveMediaPins,
    setLandmarksLayerOn,
    isLandmarksLayerOn,
    el,
    renderFallbackInfo,
  };
}

export const app = createApp();

async function bootstrap() {
  // Wire sidebar tabs
  document.querySelectorAll('#sidebar-tabs .tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => app.setActiveTab(btn.dataset.tab));
  });

  // Show initial empty state
  app.renderFallbackInfo(null);

  try {
    const storage = createStorage(app);
    app.storage = storage;
    await initMapEngine(app);
    await initSidebarInfo(app);
    await initLandmarksLayer(app);
    await initMode1911(app);
    await initSidebarVideos(app, storage);
    await initSearch(app);
    await initVideosMapLayer(app);
    await initCityGroupsLayer(app);
    await initSidebarMovies(app);
    await initMoviesMapLayer(app);
    await initClusterTab(app);
    await initNeighborsLayer(app);
    await initInterestingLayer(app);
  } catch (err) {
    console.error('India Explorer initialization failed:', err);
    const canvas = document.getElementById('map-canvas');
    if (canvas) {
      canvas.replaceChildren(
        app.el('div', { className: 'sidebar-empty', style: 'padding:24px;' },
          app.el('h2', {}, 'Map failed to load'),
          app.el('p', {}, String(err.message || err))
        )
      );
    }
  }
}

bootstrap();
