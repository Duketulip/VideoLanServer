var currentBrowsePath = '';
var playlistData = [];

var browserContent = document.getElementById('browserContent');
var playlistContent = document.getElementById('playlistContent');
var currentPathEl = document.getElementById('currentPath');
var btnGoUp = document.getElementById('btnGoUp');
var btnAddAll = document.getElementById('btnAddAll');
var playlistCountEl = document.getElementById('playlistCount');
var toastEl = document.getElementById('toast');

function showToast(msg, isError) {
  toastEl.textContent = msg;
  toastEl.className = 'toast show' + (isError ? ' toast-error' : '');
  clearTimeout(toastEl._timer);
  toastEl._timer = setTimeout(function () {
    toastEl.className = 'toast';
  }, 3000);
}

function formatSize(bytes) {
  if (bytes === 0) return '0 B';
  var units = ['B', 'KB', 'MB', 'GB', 'TB'];
  var k = 1024;
  var i = Math.floor(Math.log(bytes) / Math.log(k));
  return (bytes / Math.pow(k, i)).toFixed(i > 0 ? 1 : 0) + ' ' + units[i];
}

function formatExt(ext) {
  return ext.replace('.', '').toUpperCase();
}

function loadPlaylist() {
  fetch('/api/playlist')
    .then(function (r) { return r.json(); })
    .then(function (data) {
      if (data.success) {
        playlistData = data.files;
        renderPlaylist();
      }
    })
    .catch(function () {});
}

function renderPlaylist() {
  playlistCountEl.textContent = playlistData.length + ' 部';

  if (playlistData.length === 0) {
    playlistContent.innerHTML = '<div class="empty-message" style="display:block"><p>播放列表为空</p><p>在文件浏览器中添加影片</p></div>';
    return;
  }

  var html = '<ul class="playlist-list">';
  for (var i = 0; i < playlistData.length; i++) {
    var f = playlistData[i];
    html += '<li class="playlist-item" data-id="' + f.id + '">';
    html += '<div class="playlist-item-info">';
    html += '<div class="playlist-item-name">' + escapeHtml(f.name) + '</div>';
    html += '<div class="playlist-meta">';
    html += '<span class="movie-format-tag">' + formatExt(f.ext) + '</span>';
    html += '<span>' + f.sizeFormatted + '</span>';
    html += '</div>';
    html += '</div>';
    html += '<div class="playlist-item-actions">';
    html += '<button class="btn btn-sm btn-cast" data-id="' + f.id + '" title="投屏到电视">&#128250; 投屏</button>';
    html += '<button class="btn btn-danger btn-sm playlist-remove-btn" data-id="' + f.id + '">移除</button>';
    html += '</div>';
    html += '</li>';
  }
  html += '</ul>';
  playlistContent.innerHTML = html;

  var removeBtns = playlistContent.querySelectorAll('.playlist-remove-btn');
  for (var j = 0; j < removeBtns.length; j++) {
    removeBtns[j].addEventListener('click', function (e) {
      var id = e.currentTarget.getAttribute('data-id');
      removeFromPlaylist(id);
    });
  }

  var castBtns = playlistContent.querySelectorAll('.btn-cast');
  for (var k = 0; k < castBtns.length; k++) {
    castBtns[k].addEventListener('click', function (e) {
      var id = e.currentTarget.getAttribute('data-id');
      openCastDialog(id);
    });
  }
}

function escapeHtml(str) {
  var div = document.createElement('div');
  div.appendChild(document.createTextNode(str));
  return div.innerHTML;
}

function removeFromPlaylist(id) {
  fetch('/api/playlist/remove', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: id })
  })
    .then(function (r) { return r.json(); })
    .then(function (data) {
      if (data.success) {
        showToast('已移除');
        loadPlaylist();
      } else {
        showToast(data.error || '移除失败', true);
      }
    })
    .catch(function () {
      showToast('请求失败', true);
    });
}

function browse(path) {
  currentBrowsePath = path || '';
  var url = '/api/browse';
  if (path) {
    url += '?path=' + encodeURIComponent(path);
  }

  browserContent.innerHTML = '<div class="loading"><div class="loading-spinner"></div><p>加载中...</p></div>';

  fetch(url)
    .then(function (r) { return r.json(); })
    .then(function (data) {
      if (!data.success) {
        browserContent.innerHTML = '<div class="error-message" style="display:block">' + escapeHtml(data.error) + '</div>';
        return;
      }
      renderBrowser(data);
    })
    .catch(function () {
      browserContent.innerHTML = '<div class="error-message" style="display:block">请求失败</div>';
    });
}

function renderBrowser(data) {
  currentPathEl.textContent = data.current || '我的电脑';

  if (data.parent) {
    btnGoUp.disabled = false;
    btnGoUp.onclick = function () { browse(data.parent); };
  } else {
    btnGoUp.disabled = true;
    btnGoUp.onclick = null;
  }

  if (data.current) {
    btnAddAll.style.display = '';
    btnAddAll.onclick = function () { addAllFromDir(data.current); };
  } else {
    btnAddAll.style.display = 'none';
    btnAddAll.onclick = null;
  }

  var html = '';

  if (data.drives && data.drives.length > 0) {
    html += '<div class="browse-section-title">驱动器</div>';
    html += '<div class="browse-grid">';
    for (var i = 0; i < data.drives.length; i++) {
      html += '<div class="browse-item browse-drive" data-path="' + escapeAttr(data.drives[i].name) + '">';
      html += '<span class="browse-item-icon">&#128187;</span>';
      html += '<span class="browse-item-name">' + escapeHtml(data.drives[i].name) + '</span>';
      html += '</div>';
    }
    html += '</div>';
  }

  if (data.directories && data.directories.length > 0) {
    html += '<div class="browse-section-title">文件夹</div>';
    html += '<div class="browse-grid">';
    for (var j = 0; j < data.directories.length; j++) {
      html += '<div class="browse-item browse-dir" data-path="' + escapeAttr(data.directories[j].path) + '">';
      html += '<span class="browse-item-icon">&#128193;</span>';
      html += '<span class="browse-item-name">' + escapeHtml(data.directories[j].name) + '</span>';
      html += '</div>';
    }
    html += '</div>';
  }

  if (data.files && data.files.length > 0) {
    html += '<div class="browse-section-title">影片文件</div>';
    html += '<div class="browse-grid">';
    for (var k = 0; k < data.files.length; k++) {
      var f = data.files[k];
      var isAdded = playlistData.some(function (p) { return p.path === f.path; });
      html += '<div class="browse-item browse-file' + (isAdded ? ' browse-added' : '') + '" data-path="' + escapeAttr(f.path) + '">';
      html += '<span class="browse-item-icon">&#127916;</span>';
      html += '<div class="browse-file-info">';
      html += '<span class="browse-item-name">' + escapeHtml(f.name) + '</span>';
      html += '<span class="browse-item-meta">' + formatExt(f.ext) + ' - ' + formatSize(f.size) + '</span>';
      html += '</div>';
      html += '<span class="browse-add-tag">' + (isAdded ? '&#10003;' : '+') + '</span>';
      html += '</div>';
    }
    html += '</div>';
  }

  if (!data.drives.length && !data.directories.length && !data.files.length) {
    html += '<div class="empty-message" style="display:block"><p>此目录为空</p></div>';
  }

  browserContent.innerHTML = html;

  var clickableItems = browserContent.querySelectorAll('.browse-dir, .browse-drive');
  for (var m = 0; m < clickableItems.length; m++) {
    clickableItems[m].addEventListener('click', function (e) {
      var path = e.currentTarget.getAttribute('data-path');
      browse(path);
    });
  }

  var fileItems = browserContent.querySelectorAll('.browse-file:not(.browse-added)');
  for (var n = 0; n < fileItems.length; n++) {
    fileItems[n].addEventListener('click', function (e) {
      var path = e.currentTarget.getAttribute('data-path');
      addToPlaylist(path);
    });
  }
}

function escapeAttr(str) {
  return str.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function addToPlaylist(filePath) {
  fetch('/api/playlist/add', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: filePath })
  })
    .then(function (r) { return r.json(); })
    .then(function (data) {
      if (data.success) {
        showToast('已添加: ' + data.file.name);
        loadPlaylist();
        browse(currentBrowsePath);
      } else {
        showToast(data.error || '添加失败', true);
        if (data.error === '该影片已在播放列表中') {
          browse(currentBrowsePath);
        }
      }
    })
    .catch(function () {
      showToast('请求失败', true);
    });
}

function addAllFromDir(dirPath) {
  btnAddAll.disabled = true;
  btnAddAll.textContent = '添加中...';

  fetch('/api/playlist/add-dir', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: dirPath })
  })
    .then(function (r) { return r.json(); })
    .then(function (data) {
      if (data.success) {
        showToast('添加完成：新增 ' + data.added + ' 部' + (data.skipped > 0 ? '，跳过 ' + data.skipped + ' 部' : ''));
        loadPlaylist();
        browse(currentBrowsePath);
      } else {
        showToast(data.error || '添加失败', true);
      }
    })
    .catch(function () {
      showToast('请求失败', true);
    })
    .finally(function () {
      btnAddAll.disabled = false;
      btnAddAll.textContent = '添加当前目录所有影片';
    });
}

browse('');
loadPlaylist();

var castVideoId = null;
var castDialog = document.getElementById('castDialog');
var castDialogBody = document.getElementById('castDialogBody');
var castScanning = document.getElementById('castScanning');
var castNoDevices = document.getElementById('castNoDevices');
var castDeviceList = document.getElementById('castDeviceList');

function openCastDialog(videoId) {
  castVideoId = videoId;
  castDialog.style.display = '';
  startCastScan();
}

function closeCastDialog() {
  castDialog.style.display = 'none';
  castVideoId = null;
}

function startCastScan() {
  castScanning.style.display = '';
  castNoDevices.style.display = 'none';
  castDeviceList.style.display = 'none';
  castDeviceList.innerHTML = '';

  fetch('/api/dmr/scan')
    .then(function (r) { return r.json(); })
    .then(function (data) {
      castScanning.style.display = 'none';
      if (data.success && data.devices.length > 0) {
        renderCastDevices(data.devices);
      } else {
        castNoDevices.style.display = '';
      }
    })
    .catch(function () {
      castScanning.style.display = 'none';
      castNoDevices.style.display = '';
    });
}

function renderCastDevices(devices) {
  castDeviceList.style.display = '';
  var html = '';
  for (var i = 0; i < devices.length; i++) {
    var d = devices[i];
    html += '<div class="cast-device-item" data-index="' + i + '">';
    html += '<span class="cast-device-icon">&#128250;</span>';
    html += '<div class="cast-device-info">';
    html += '<div class="cast-device-name">' + escapeHtml(d.name || '未知设备') + '</div>';
    html += '<div class="cast-device-ip">' + escapeHtml(d.ip || '') + '</div>';
    html += '</div>';
    html += '</div>';
  }
  castDeviceList.innerHTML = html;

  var items = castDeviceList.querySelectorAll('.cast-device-item');
  for (var j = 0; j < items.length; j++) {
    items[j].addEventListener('click', function (e) {
      var index = parseInt(e.currentTarget.getAttribute('data-index'), 10);
      executeCast(devices[index]);
    });
  }
}

function executeCast(device) {
  var videoId = castVideoId;
  closeCastDialog();
  showToast('正在投屏到 ' + (device.name || '设备') + ' ...');

  var castPayload = {
    videoId: videoId,
    device: {
      location: device.location,
      avTransportUrl: device.avTransportUrl,
      name: device.name,
      ip: device.ip
    }
  };

  fetch('/api/dmr/cast', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(castPayload)
  })
    .then(function (r) { return r.json(); })
    .then(function (data) {
      if (data.success) {
        showToast('投屏成功！请在电视上查看');
      } else {
        showToast(data.error || '投屏失败', true);
      }
    })
    .catch(function () {
      showToast('投屏请求失败', true);
    });
}

document.getElementById('castDialogClose').addEventListener('click', closeCastDialog);
document.getElementById('castCancelBtn').addEventListener('click', closeCastDialog);
document.getElementById('castRefreshBtn').addEventListener('click', startCastScan);
castDialog.addEventListener('click', function (e) {
  if (e.target === castDialog) closeCastDialog();
});
