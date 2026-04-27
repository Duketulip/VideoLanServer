const express = require('express');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { loadConfig } = require('./config');
const { createPlaylist } = require('./playlist');
const { createDLNAServer } = require('./dlna');
const { createDMRManager } = require('./dmr');

const app = express();
const cfg = loadConfig();
const playlist = createPlaylist(cfg.dataDir);
const dmr = createDMRManager();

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

app.get('/api/dmr/scan', function (req, res) {
  dmr.scan(function (err, devices) {
    if (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
    if (devices.length === 0) {
      return res.json({ success: true, devices: [] });
    }
    dmr.resolveAll(devices, function (err2, resolved) {
      if (err2) {
        return res.status(500).json({ success: false, error: err2.message });
      }
      res.json({ success: true, devices: resolved });
    });
  });
});

app.post('/api/dmr/cast', function (req, res) {
  var device = req.body.device;
  var videoId = req.body.videoId;

  if (!device || !device.location || !device.avTransportUrl || !videoId) {
    return res.status(400).json({ success: false, error: '参数不完整' });
  }

  var entry = playlist.getById(videoId);
  if (!entry) {
    return res.status(404).json({ success: false, error: '影片未找到' });
  }

  if (!fs.existsSync(entry.path)) {
    return res.status(404).json({ success: false, error: '文件不存在' });
  }

  var localIP = getLocalIP();
  var videoUrl = 'http://' + localIP + ':' + cfg.port + '/video/' + entry.id;

  dmr.cast(device, videoUrl, entry.name, function (err, result) {
    if (err) {
      return res.status(500).json({ success: false, error: '投屏失败: ' + err.message });
    }
    res.json({ success: true, message: '投屏成功', result: result });
  });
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
  res.setHeader('transferMode.dlna.org', 'Streaming');
  res.setHeader('contentFeatures.dlna.org', 'DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000');

  res.sendFile(filePath);
});

app.get('/api/info', function (req, res) {
  res.json({
    serverName: 'WiFi局域网电影点播服务器',
    version: '1.0.0'
  });
});

function getLocalIP() {
  var interfaces = os.networkInterfaces();
  var preferred = null;
  var fallback = null;

  for (var name of Object.keys(interfaces)) {
    var nets = interfaces[name];
    if (!nets) continue;

    if (name.toLowerCase().indexOf('wlan') !== -1 ||
        name.toLowerCase().indexOf('wi-fi') !== -1 ||
        name.toLowerCase().indexOf('wifi') !== -1 ||
        name.toLowerCase().indexOf('wireless') !== -1) {
      for (var net of nets) {
        if (net.family === 'IPv4' && !net.internal) {
          preferred = net.address;
        }
      }
    }
  }

  if (preferred) return preferred;

  for (var name of Object.keys(interfaces)) {
    var nets = interfaces[name];
    if (!nets) continue;

    for (var net of nets) {
      if (net.family === 'IPv4' && !net.internal) {
        if (net.address.startsWith('192.168.') ||
            net.address.startsWith('10.')) {
          return net.address;
        }
        fallback = net.address;
      }
    }
  }

  return fallback || '127.0.0.1';
}

function startServer() {
  var localIP = getLocalIP();
  var url = 'http://' + localIP + ':' + cfg.port;

  var server = app.listen(cfg.port, '0.0.0.0', function () {
    var divider = '='.repeat(50);

    console.log('');
    console.log(divider);
    console.log('  WiFi\u5c40\u57df\u7f51\u7535\u5f71\u70b9\u64ad\u670d\u52a1\u5668');
    console.log(divider);
    console.log('');
    console.log('  \u76d1\u542c\u5730\u5740: ' + url);
    console.log('');
    console.log('  --- \u89c2\u5f71\u7528\u6237 ---');
    console.log('  \u6253\u5f00\u4e0a\u65b9\u5730\u5740\u5373\u53ef\u89c2\u770b\u5df2\u6dfb\u52a0\u7684\u5f71\u7247');
    console.log('');
    console.log('  --- \u7ba1\u7406\u5458 ---');
    console.log('  \u6253\u5f00 ' + url + '/admin.html \u7ba1\u7406\u64ad\u653e\u5217\u8868');
    console.log('');
    console.log('  --- DLNA\u6295\u5c4f ---');
    console.log('  \u667a\u80fd\u7535\u89c6\u548c\u5176\u4ed6\u8bbe\u5907\u5df2\u53ef\u901a\u8fc7 DLNA \u81ea\u52a8\u53d1\u73b0\u672c\u670d\u52a1\u5668');
    console.log('  \u8bf7\u5728\u7535\u89c6\u7684\u201c\u9ad8\u6e05\u64ad\u653e\u5668\u201d\u6216 DLNA \u5ba2\u6237\u7aef\u4e2d\u67e5\u770b');
    console.log('');
    console.log('  \u8bf7\u4f7f\u7528\u624b\u673a\u626b\u63cf\u4e0b\u65b9\u4e8c\u7ef4\u7801\u76f4\u63a5\u8bbf\u95ee:');
    console.log('');

    try {
      var qrcode = require('qrcode-terminal');
      qrcode.generate(url, { small: true });
    } catch (e) {
      console.log('  (\u4e8c\u7ef4\u7801\u6a21\u5757\u672a\u52a0\u8f7d\uff0c\u8bf7\u624b\u52a8\u8bbf\u95ee ' + url + ')');
    }

    console.log('');
    console.log(divider);
    console.log('  \u6309 Ctrl+C \u505c\u6b62\u670d\u52a1');
    console.log(divider);
    console.log('');

    var dlna = createDLNAServer(server, app, cfg, playlist);
    dlna.start();

    process.on('SIGINT', function () {
      console.log('\n  [\u5173\u95ed] DLNA \u6b63\u5728\u5411\u7f51\u7edc\u53d1\u9001\u79bb\u5f00\u901a\u77e5...');
      dlna.stop();
      server.close(function () {
        process.exit(0);
      });
    });
  });
}

startServer();
