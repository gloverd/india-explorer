// localStorage persistence + schema-validated JSON Export/Import

const STORAGE_KEY = 'india_explorer_v1';
const VOTER_KEY = 'india_explorer_voter';
const SYNC_URL = 'https://script.google.com/macros/s/AKfycbxq1wTofWw94Rao7rufjbXoMyhlbhD_FjKNGJFU0g37dUrXCfZFLc6Z5OEbfv8tl00hGg/exec';
const SHARED_TOKEN = 'change-this-secret-word';

const EMPTY_DATA = {
  version: 1,
  videos: {
    watched: [],
    starred: [],
    favoriteChannels: [],
    votes: {},   // { [videoId]: 'up' | 'down' }
    hidden: [],  // videoIds hidden via thumbs down
  },
  quiz: {
    highScore: 0,
    bestStreak: 0,
    totalCorrect: 0,
    totalAttempts: 0,
  },
};

function sanitize(raw) {
  const safe = structuredClone(EMPTY_DATA);
  if (!raw || typeof raw !== 'object') return safe;

  if (raw.videos && typeof raw.videos === 'object') {
    if (Array.isArray(raw.videos.watched)) {
      safe.videos.watched = [...new Set(raw.videos.watched.filter((id) => typeof id === 'string'))];
    }
    if (Array.isArray(raw.videos.starred)) {
      safe.videos.starred = [...new Set(raw.videos.starred.filter((id) => typeof id === 'string'))];
    }
    if (Array.isArray(raw.videos.favoriteChannels)) {
      safe.videos.favoriteChannels = [...new Set(raw.videos.favoriteChannels.filter((c) => typeof c === 'string'))];
    }
    if (Array.isArray(raw.videos.hidden)) {
      safe.videos.hidden = [...new Set(raw.videos.hidden.filter((id) => typeof id === 'string'))];
    }
    if (raw.videos.votes && typeof raw.videos.votes === 'object') {
      for (const [k, v] of Object.entries(raw.videos.votes)) {
        if (v === 'up' || v === 'down') safe.videos.votes[k] = v;
      }
    }
  }

  if (raw.quiz && typeof raw.quiz === 'object') {
    for (const field of ['highScore', 'bestStreak', 'totalCorrect', 'totalAttempts']) {
      const n = Number(raw.quiz[field]);
      if (Number.isFinite(n) && n >= 0) safe.quiz[field] = Math.floor(n);
    }
  }
  return safe;
}

export function createStorage(app) {
  let data = load();
  let voterName = '';
  let syncStatus = '';
  let remoteRatings = []; // all rows fetched from Google Sheet
  try {
    voterName = localStorage.getItem(VOTER_KEY) || '';
  } catch {}

  let syncBtnRef = null;
  function updateSyncUI() {
    if (!syncBtnRef) return;
    const base = voterName ? `Sync: ${voterName}` : 'Join Sync';
    syncBtnRef.textContent = syncStatus ? `${base} (${syncStatus})` : base;
  }

  function getGroupCounts(videoId) {
    const out = { up: 0, down: 0, starred: 0, watched: 0 };
    for (const row of remoteRatings) {
      if (row.video_id !== videoId) continue;
      if (row.vote === 'up') out.up += 1;
      else if (row.vote === 'down') out.down += 1;
      if (row.starred) out.starred += 1;
      if (row.watched) out.watched += 1;
    }
    return out;
  }

  function isGroupDisliked(videoId) {
    if (data.videos.votes[videoId] === 'up') return false;
    return remoteRatings.some((r) => r.video_id === videoId && r.vote === 'down');
  }

  function isGroupStarred(videoId) {
    return remoteRatings.some((r) => r.video_id === videoId && r.vote !== 'NEW' && r.starred === true);
  }

  async function pullRemote() {
    if (!SYNC_URL) return;
    syncStatus = '…';
    updateSyncUI();
    try {
      const resp = await fetch(SYNC_URL, { cache: 'no-store' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json = await resp.json();
      if (Array.isArray(json.ratings)) {
        remoteRatings = json.ratings;
        // Hydrate this voter's own rows from the central sheet so moving browsers works cleanly
        if (voterName) {
          const me = voterName.toLowerCase();
          for (const row of remoteRatings) {
            if (String(row.voter || '').toLowerCase() !== me) continue;
            if (row.vote === 'NEW') continue;
            const id = row.video_id;
            if (!id) continue;
            if (row.watched && !data.videos.watched.includes(id)) data.videos.watched.push(id);
            if (row.starred && !data.videos.starred.includes(id)) data.videos.starred.push(id);
            if (row.vote === 'up' || row.vote === 'down') {
              data.videos.votes[id] = row.vote;
              const hi = data.videos.hidden.indexOf(id);
              if (row.vote === 'down' && hi === -1) data.videos.hidden.push(id);
              if (row.vote === 'up' && hi !== -1) data.videos.hidden.splice(hi, 1);
            }
          }
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
          } catch {}
        }
      }
      syncStatus = 'ok';
      app.emit('storage:changed', { data: getData() });
    } catch (err) {
      console.warn('Google Sheet sync pull failed:', err);
      syncStatus = 'offline';
    } finally {
      updateSyncUI();
      setTimeout(() => {
        if (syncStatus === 'ok') {
          syncStatus = '';
          updateSyncUI();
        }
      }, 2200);
    }
  }

  async function pushLocalSelectionsBulk() {
    if (!SYNC_URL || !voterName) return;
    const allIds = new Set([
      ...data.videos.watched,
      ...data.videos.starred,
      ...Object.keys(data.videos.votes),
    ]);
    if (!allIds.size) return;
    syncStatus = 'syncing';
    updateSyncUI();
    for (const id of allIds) {
      await pushRemote(id);
    }
    syncStatus = 'ok';
    updateSyncUI();
    setTimeout(() => {
      if (syncStatus === 'ok') {
        syncStatus = '';
        updateSyncUI();
      }
    }, 2200);
  }

  function pushRemote(videoId) {
    if (!SYNC_URL || !voterName || !videoId) return Promise.resolve();
    const payload = {
      token: SHARED_TOKEN,
      video_id: videoId,
      voter: voterName,
      vote: data.videos.votes[videoId] || '',
      starred: data.videos.starred.includes(videoId),
      watched: data.videos.watched.includes(videoId),
    };
    return fetch(SYNC_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    }).catch((err) => console.warn('Google Sheet sync push failed:', err));
  }

  function submitRecommendation({ url, place = '', note = '' }) {
    if (!SYNC_URL) return Promise.reject(new Error('Sync URL not configured'));
    const who = voterName || 'Guest';
    const label = [who, place, note].filter(Boolean).join(' | ');
    const payload = {
      token: SHARED_TOKEN,
      video_id: url.trim(),
      voter: label,
      vote: 'NEW',
      starred: false,
      watched: false,
    };
    return fetch(SYNC_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    });
  }

  async function promptVoterName() {
    const entered = prompt('Enter your display name for shared video ratings (e.g. Alex):', voterName || '');
    if (entered === null) return;
    voterName = entered.trim();
    try {
      if (voterName) localStorage.setItem(VOTER_KEY, voterName);
      else localStorage.removeItem(VOTER_KEY);
    } catch {}
    updateSyncUI();
    if (voterName) {
      await pushLocalSelectionsBulk();
      await pullRemote();
    }
  }

  function load() {
    try {
      const str = localStorage.getItem(STORAGE_KEY);
      if (!str) return structuredClone(EMPTY_DATA);
      return sanitize(JSON.parse(str));
    } catch {
      return structuredClone(EMPTY_DATA);
    }
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (err) {
      console.warn('localStorage write failed:', err);
    }
    app.emit('storage:changed', { data: getData() });
  }

  function getData() {
    return structuredClone(data);
  }

  // Video state helpers
  function isWatched(id) {
    return data.videos.watched.includes(id);
  }

  function toggleWatched(id) {
    const idx = data.videos.watched.indexOf(id);
    if (idx === -1) data.videos.watched.push(id);
    else data.videos.watched.splice(idx, 1);
    save();
    pushRemote(id);
    return isWatched(id);
  }

  function getVote(id) {
    return data.videos.votes[id] || null;
  }

  function setVote(id, vote) {
    if (vote === null || data.videos.votes[id] === vote) {
      delete data.videos.votes[id];
      const hi = data.videos.hidden.indexOf(id);
      if (hi !== -1) data.videos.hidden.splice(hi, 1);
    } else {
      data.videos.votes[id] = vote;
      const hi = data.videos.hidden.indexOf(id);
      if (vote === 'down' && hi === -1) data.videos.hidden.push(id);
      if (vote === 'up' && hi !== -1) data.videos.hidden.splice(hi, 1);
    }
    save();
    pushRemote(id);
  }

  function isHidden(id) {
    return data.videos.hidden.includes(id) || isGroupDisliked(id);
  }

  function isFavoriteChannel(channel) {
    const norm = String(channel || '').trim().toLowerCase();
    if (!norm) return false;
    return data.videos.favoriteChannels.some((c) => c.toLowerCase() === norm);
  }

  function toggleFavoriteChannel(channel) {
    const clean = String(channel || '').trim();
    if (!clean) return false;
    const norm = clean.toLowerCase();
    const idx = data.videos.favoriteChannels.findIndex((c) => c.toLowerCase() === norm);
    if (idx === -1) data.videos.favoriteChannels.push(clean);
    else data.videos.favoriteChannels.splice(idx, 1);
    save();
    return isFavoriteChannel(clean);
  }

  function isStarred(id, channel = '') {
    if (data.videos.starred.includes(id)) return true;
    if (channel && isFavoriteChannel(channel)) return true;
    return isGroupStarred(id);
  }

  function toggleStar(id) {
    const idx = data.videos.starred.indexOf(id);
    if (idx === -1) data.videos.starred.push(id);
    else data.videos.starred.splice(idx, 1);
    save();
    pushRemote(id);
    return data.videos.starred.includes(id);
  }

  function unhideAll() {
    data.videos.hidden = [];
    for (const [k, v] of Object.entries(data.videos.votes)) {
      if (v === 'down') delete data.videos.votes[k];
    }
    save();
  }

  // Quiz state helpers (used in Phase 6)
  function getQuizStats() {
    return { ...data.quiz };
  }

  function updateQuizStats({ score, streak, correct }) {
    data.quiz.totalAttempts += 1;
    if (correct) data.quiz.totalCorrect += 1;
    if (score > data.quiz.highScore) data.quiz.highScore = score;
    if (streak > data.quiz.bestStreak) data.quiz.bestStreak = streak;
    save();
  }

  function exportJSON() {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'india-explorer-progress.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  async function importJSON(file) {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || (!parsed.videos && !parsed.quiz)) {
      throw new Error('Invalid progress JSON format.');
    }
    data = sanitize(parsed);
    save();
  }

  // Mount compact Export / Import controls in header
  function mountControls() {
    const mount = document.getElementById('storage-controls-mount');
    if (!mount) return;
    const el = app.el;
    const fileInput = el('input', {
      type: 'file',
      accept: 'application/json,.json',
      hidden: true,
      onChange: async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          await importJSON(file);
        } catch (err) {
          alert(`Could not import JSON: ${err.message}`);
        } finally {
          fileInput.value = '';
        }
      },
    });

    function openMenuPanel() {
      const infoPanel = document.getElementById('sidebar-info');
      const videoPanel = document.getElementById('sidebar-videos');
      const sidebar = document.getElementById('sidebar');
      if (!sidebar) return;

      let menuPanel = document.getElementById('sidebar-menu');
      if (!menuPanel) {
        menuPanel = el('div', { id: 'sidebar-menu', className: 'sidebar-panel active' });
        sidebar.append(menuPanel);
      }

      if (infoPanel) { infoPanel.hidden = true; infoPanel.classList.remove('active'); }
      if (videoPanel) { videoPanel.hidden = true; videoPanel.classList.remove('active'); }
      document.querySelectorAll('#sidebar-tabs .tab-btn').forEach((btn) => {
        btn.classList.remove('active');
        btn.setAttribute('aria-selected', 'false');
      });
      menuPanel.hidden = false;
      menuPanel.classList.add('active');

      const closeMenu = () => {
        menuPanel.hidden = true;
        menuPanel.classList.remove('active');
        app.setActiveTab(app.getState().activeTab || 'info');
      };

      menuPanel.replaceChildren(
        el('div', { className: 'info-article' },
          el('button', { type: 'button', className: 'back-chip-btn', onClick: closeMenu }, '← Back to Sidebar'),
          el('h2', { className: 'info-title' }, 'Menu & Tools'),

          el('section', { className: 'infobox' },
            el('h3', { className: 'info-section-title', style: 'margin-bottom:6px;' }, 'Map Mode'),
            el('div', { className: 'landmark-actions' },
              el('button', {
                type: 'button',
                className: `pill-btn${app.getState().mode === 'modern' ? ' active' : ''}`,
                onClick: () => { app.emit('mode:set', 'modern'); openMenuPanel(); },
              }, 'Modern India'),
              el('button', {
                type: 'button',
                className: `pill-btn${app.getState().mode === '1911' ? ' active' : ''}`,
                onClick: () => { app.emit('mode:set', '1911'); openMenuPanel(); },
              }, '1911 (Ticket to Ride)')
            )
          ),

          el('section', { className: 'infobox' },
            el('h3', { className: 'info-section-title', style: 'margin-bottom:6px;' }, 'Shared Ratings Sync'),
            el('p', { className: 'selection-meta', style: 'margin-bottom:8px;' },
              voterName
                ? `Connected as "${voterName}". Votes, stars, and watched status sync automatically with the shared Google Sheet.`
                : 'Set a display name to sync your ratings, stars, and watched status with the shared Google Sheet.'
            ),
            el('div', { className: 'landmark-actions' },
              el('button', {
                type: 'button',
                className: 'pill-btn active',
                onClick: async () => { await promptVoterName(); openMenuPanel(); },
              }, voterName ? `Change Name (${voterName})` : 'Join Sync'),
              el('button', {
                type: 'button',
                className: 'pill-btn',
                onClick: async () => { await pullRemote(); openMenuPanel(); },
              }, 'Refresh Sync')
            )
          ),

          el('section', { className: 'infobox' },
            el('h3', { className: 'info-section-title', style: 'margin-bottom:6px;' }, 'Progress Backup (Export / Import)'),
            el('p', { className: 'selection-meta', style: 'margin-bottom:8px;' },
              'Export downloads your local browser progress (watched videos, stars, favorite channels, votes, and quiz stats) as a JSON backup file. Import restores a previously saved backup into this browser.'
            ),
            el('div', { className: 'landmark-actions' },
              el('button', { type: 'button', className: 'pill-btn', onClick: exportJSON }, 'Export JSON'),
              el('button', { type: 'button', className: 'pill-btn', onClick: () => fileInput.click() }, 'Import JSON')
            )
          ),

          el('section', { className: 'infobox' },
            el('h3', { className: 'info-section-title', style: 'margin-bottom:6px;' }, 'Video Management Pages'),
            (app.getCloudVideoCount && app.getCloudVideoCount() > 0)
              ? el('div', { className: 'partition-note', style: 'margin-bottom:8px; font-size:0.78rem;' },
                  `☁ ${app.getCloudVideoCount()} video(s) currently live in your Google Sheet — remember to bake them into data/videos.json periodically.`
                )
              : null,
            el('div', { className: 'menu-links' },
              el('a', { href: 'curator/overview.html', className: 'menu-link-card' },
                el('strong', {}, 'Full Video Overview & Discovery Hub ↗'),
                el('span', { className: 'selection-meta' }, 'Browse all videos in a wide grid, check which states have low coverage, copy Gemini discovery prompts, find videos related to starred favorites, and review NEW user suggestions.')
              ),
              el('a', { href: 'curator/preview.html', className: 'menu-link-card' },
                el('strong', {}, 'Video Triage Curator ↗'),
                el('span', { className: 'selection-meta' }, 'Paste Gemini JSON batches or YouTube URLs, preview embeds, approve or block channels across multiple batches, and export an updated videos.json.')
              )
            )
          )
        )
      );
    }

    // Automatically dismiss Menu when user clicks Overview or Videos tab or selects a place
    document.querySelectorAll('#sidebar-tabs .tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mp = document.getElementById('sidebar-menu');
        if (mp) { mp.hidden = true; mp.classList.remove('active'); }
      });
    });
    app.on('place:selected', (sel) => {
      const mp = document.getElementById('sidebar-menu');
      if (sel && mp && !mp.hidden) {
        mp.hidden = true;
        mp.classList.remove('active');
        app.setActiveTab(app.getState().activeTab || 'info');
      }
    });

    syncBtnRef = el('button', {
      type: 'button',
      className: 'header-mini-btn sync-header-btn',
      title: 'Set your name to sync votes, stars & watched state with the shared Google Sheet',
      onClick: promptVoterName,
    }, voterName ? `Sync: ${voterName}` : 'Join Sync');

    mount.replaceChildren(
      el('div', { className: 'storage-controls' },
        syncBtnRef,
        el('button', {
          type: 'button',
          className: 'header-mini-btn',
          title: 'Open Menu (Sync, Export/Import, Overview & Curator links)',
          onClick: () => {
            const mp = document.getElementById('sidebar-menu');
            if (mp && !mp.hidden) {
              mp.hidden = true;
              mp.classList.remove('active');
              app.setActiveTab(app.getState().activeTab || 'info');
            } else {
              openMenuPanel();
            }
          },
        }, 'Menu'),
        fileInput
      )
    );
  }

  mountControls();
  // Auto-pull on load even without a voter name so read-only visitors see live group counts
  pullRemote();

  return {
    getData,
    isWatched,
    toggleWatched,
    isStarred,
    toggleStar,
    isFavoriteChannel,
    toggleFavoriteChannel,
    getVote,
    setVote,
    isHidden,
    getGroupCounts,
    submitRecommendation,
    unhideAll,
    getQuizStats,
    updateQuizStats,
    exportJSON,
    importJSON,
  };
}
