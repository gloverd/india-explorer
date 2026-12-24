// localStorage persistence + schema-validated JSON Export/Import

const STORAGE_KEY = 'india_explorer_v1';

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
  }

  function isHidden(id) {
    return data.videos.hidden.includes(id);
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
    return Boolean(channel && isFavoriteChannel(channel));
  }

  function toggleStar(id) {
    const idx = data.videos.starred.indexOf(id);
    if (idx === -1) data.videos.starred.push(id);
    else data.videos.starred.splice(idx, 1);
    save();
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

    mount.replaceChildren(
      el('div', { className: 'storage-controls' },
        el('button', {
          type: 'button',
          className: 'header-mini-btn',
          title: 'Export watched videos, votes & quiz progress',
          onClick: exportJSON,
        }, 'Export'),
        el('button', {
          type: 'button',
          className: 'header-mini-btn',
          title: 'Import saved progress JSON',
          onClick: () => fileInput.click(),
        }, 'Import'),
        fileInput
      )
    );
  }

  mountControls();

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
    unhideAll,
    getQuizStats,
    updateQuizStats,
    exportJSON,
    importJSON,
  };
}
