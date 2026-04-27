const express = require('express');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { loadConfig } = require('./config');
const { createPlaylist } = require('./playlist');

const app = express();
const cfg = loadConfig();
const playlist = createPlaylist(cfg.dataDir);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/playlist', function (req, res) {
  res.json({ success: true, files: playlist.getAll() });
});

app.post('/api/playlist/add', function (req, res) {
  const filePath = req.body.path;
  if (!filePath) {
    return res.status(400).json({ success: false, error: '请提供文件路径' });
  }

  if (playlist.hasPath(filePath)) {
    return res.json({ success: false, error: '该影片已在播放列表中' });
  }

  const entry = playlist.add(filePath);
  if (!entry) {
    return res.status(400).json({ success: false, error: '无法添加文件，请检查路径是否正确' });
  }

  res.json({ success: true, file: entry });
});

app.post('/api/playlist/add-dir', function (req, res) {
  const dirPath = req.body.path;
  if (!dirPath) {
    return res.status(400).json({ success: false, error: '请提供目录路径' });
  }

  try {
    const { scanDirectory } = require('./scanFiles');
    const files = scanDirectory(dirPath, cfg.videoExtensions, dirPath);
    let added = 0;
    let skipped = 0;

    for (const file of files) {
      const fullPath = path.resolve(dirPath, file.relativePath);
      if (!playlist.hasPath(fullPath)) {
        const entry = playlist.add(fullPath);
        if (entry) added++;
        else skipped++;
      } else {
        skipped++;
      }
    }

    res.json({ success: true, added: added, skipped: skipped });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/playlist/remove', function (req, res) {
  const id = req.body.id;
  if (!id) {
    return res.status(400).json({ success: false, error: '请提供影片 ID' });
  }

  const removed = playlist.remove(id);
  if (!removed) {
    return res.status(404).json({ success: false, error: '未找到该影片' });
  }

  res.json({ success: true });
});

app.get('/api/browse', function (req, res) {
  const dirPath = req.query.path || '';

  try {
    if (!dirPath) {
      const drives = [];
      if (process.platform === 'win32') {
        const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
        for (const letter of letters) {
          const drive = letter + ':\\';
          try {
            if (fs.existsSync(drive)) {
              drives.push({ name: drive, isDrive: true });
            }
          } catch {}
        }
      } else {
        drives.push({ name: '/', isDrive: true });
      }
      return res.json({ success: true, parent: null, current: '', drives: drives, directories: [], files: [] });
    }

    const resolved = path.resolve(dirPath);
    const parent = path.dirname(resolved);

    if (!fs.existsSync(resolved)) {
      return res.status(404).json({ success: false, error: '目录不存在' });
    }

    if (!fs.statSync(resolved).isDirectory()) {
      return res.status(400).json({ success: false, error: '路径不是目录' });
    }

    const entries = fs.readdirSync(resolved, { withFileTypes: true });
    const directories = [];
    const files = [];

    for (const entry of entries) {
      const fullPath = path.join(resolved, entry.name);
      try {
        if (entry.isDirectory()) {
          directories.push({
            name: entry.name,
            path: fullPath
          });
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          const isVideo = cfg.videoExtensions.includes(ext);
          if (isVideo) {
            const stat = fs.statSync(fullPath);
            files.push({
              name: entry.name,
              path: fullPath,
              ext: ext,
              size: stat.size
            });
          }
        }
      } catch {}
    }

    directories.sort(function (a, b) { return a.name.localeCompare(b.name); });
    files.sort(function (a, b) { return a.name.localeCompare(b.name); });

    const isRoot = parent === resolved || (process.platform === 'win32' && /^[A-Z]:\\$/i.test(resolved));
    const showParent = isRoot ? null : parent;

    res.json({
      success: true,
      parent: showParent,
      current: resolved,
      drives: [],
      directories: directories,
      files: files
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/video/:id', function (req, res) {
  const entry = playlist.getById(req.params.id);
  if (!entry) {
    return res.status(404).send('影片未找到');
  }

  const filePath = entry.path;
  if (!fs.existsSync(filePath)) {
    return res.status(404).send('文件不存在');
  }

  const ext = path.extname(filePath).toLowerCase();
  const mimeType = cfg.videoMimeTypes[ext] || 'application/octet-stream';
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Accept-Ranges', 'bytes');

  res.sendFile(filePath);
});

app.get('/api/info', function (req, res) {
  res.json({
    serverName: 'WiFi局域网电影点播服务器',
    version: '1.0.0'
  });
});

function getLocalIP() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    const nets = interfaces[name];
    if (!nets) continue;
    for (const net of nets) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return '127.0.0.1';
}

function startServer() {
  const localIP = getLocalIP();
  const url = `http://${localIP}:${cfg.port}`;

  app.listen(cfg.port, '0.0.0.0', () => {
    const divider = '='.repeat(50);

    console.log('');
    console.log(divider);
    console.log('  WiFi局域网电影点播服务器');
    console.log(divider);
    console.log('');
    console.log(`  监听地址: ${url}`);
    console.log('');
    console.log('  --- 观影用户 ---');
    console.log('  打开上方地址即可观看已添加的影片');
    console.log('');
    console.log('  --- 管理员 ---');
    console.log('  打开 ' + url + '/admin.html 管理播放列表');
    console.log('');
    console.log('  请使用手机扫描下方二维码直接访问:');
    console.log('');

    try {
      const qrcode = require('qrcode-terminal');
      qrcode.generate(url, { small: true });
    } catch {
      console.log(`  (二维码模块未加载，请手动访问 ${url})`);
    }

    console.log('');
    console.log(divider);
    console.log('  按 Ctrl+C 停止服务');
    console.log(divider);
    console.log('');
  });
}

startServer();
