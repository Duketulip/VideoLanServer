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

function scanDirectory(dirPath, extensions, baseDir) {
  const results = [];
  const base = baseDir || dirPath;

  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return results;
  }

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);

    if (entry.isDirectory()) {
      results.push(...scanDirectory(fullPath, extensions, base));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (extensions.includes(ext)) {
        let stat;
        try {
          stat = fs.statSync(fullPath);
        } catch {
          continue;
        }
        results.push({
          name: entry.name,
          ext: ext,
          size: stat.size,
          sizeFormatted: formatFileSize(stat.size),
          relativePath: path.relative(base, fullPath).replace(/\\/g, '/')
        });
      }
    }
  }

  results.sort((a, b) => a.name.localeCompare(b.name));
  return results;
}

function scanFiles(cfg) {
  const dirPath = cfg.dir;
  const extensions = cfg.videoExtensions;

  if (!fs.existsSync(dirPath)) {
    throw new Error(`目录不存在: ${dirPath}`);
  }

  if (!fs.statSync(dirPath).isDirectory()) {
    throw new Error(`路径不是目录: ${dirPath}`);
  }

  const files = scanDirectory(dirPath, extensions, dirPath);
  return files;
}

module.exports = { scanFiles, scanDirectory };
