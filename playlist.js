const fs = require('fs');
const path = require('path');

function formatFileSize(bytes) {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const k = 1024;
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  const size = (bytes / Math.pow(k, i)).toFixed(i > 0 ? 1 : 0);
  return `${size} ${units[i]}`;
}

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).substr(2, 6);
}

function createPlaylist(dataDir) {
  const filePath = path.join(dataDir, 'playlist.json');

  function ensureDataDir() {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
  }

  function read() {
    ensureDataDir();
    if (!fs.existsSync(filePath)) {
      return [];
    }
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      return JSON.parse(raw);
    } catch {
      return [];
    }
  }

  function write(entries) {
    ensureDataDir();
    fs.writeFileSync(filePath, JSON.stringify(entries, null, 2), 'utf-8');
  }

  function getAll() {
    return read();
  }

  function getById(id) {
    const entries = read();
    return entries.find(function (e) { return e.id === id; }) || null;
  }

  function hasPath(filePath) {
    const entries = read();
    return entries.some(function (e) { return e.path === filePath; });
  }

  function add(filePath) {
    if (hasPath(filePath)) {
      return null;
    }

    let stat;
    try {
      stat = fs.statSync(filePath);
    } catch {
      return null;
    }

    const ext = path.extname(filePath).toLowerCase();
    const entry = {
      id: generateId(),
      name: path.basename(filePath),
      path: filePath,
      ext: ext,
      size: stat.size,
      sizeFormatted: formatFileSize(stat.size),
      addedAt: new Date().toISOString()
    };

    const entries = read();
    entries.push(entry);
    write(entries);
    return entry;
  }

  function remove(id) {
    const entries = read();
    const index = entries.findIndex(function (e) { return e.id === id; });
    if (index === -1) {
      return false;
    }
    entries.splice(index, 1);
    write(entries);
    return true;
  }

  function count() {
    return read().length;
  }

  return {
    getAll: getAll,
    getById: getById,
    hasPath: hasPath,
    add: add,
    remove: remove,
    count: count
  };
}

module.exports = { createPlaylist };
