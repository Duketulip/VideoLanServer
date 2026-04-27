var loadingEl = document.getElementById('loading');
var errorEl = document.getElementById('error');
var emptyEl = document.getElementById('empty');
var movieGrid = document.getElementById('movieGrid');
var fileCountEl = document.getElementById('fileCount');

function showLoading() {
  loadingEl.style.display = '';
  errorEl.style.display = 'none';
  emptyEl.style.display = 'none';
  movieGrid.style.display = 'none';
}

function showError(msg) {
  loadingEl.style.display = 'none';
  errorEl.style.display = '';
  errorEl.textContent = msg;
  emptyEl.style.display = 'none';
  movieGrid.style.display = 'none';
}

function showEmpty() {
  loadingEl.style.display = 'none';
  errorEl.style.display = 'none';
  emptyEl.style.display = '';
  movieGrid.style.display = 'none';
}

function formatExt(ext) {
  return ext.replace('.', '').toUpperCase();
}

function createMovieCard(file) {
  var card = document.createElement('div');
  card.className = 'movie-card';
  card.setAttribute('role', 'button');
  card.setAttribute('tabindex', '0');

  card.addEventListener('click', function () {
    window.location.href = 'player.html?id=' + encodeURIComponent(file.id);
  });
  card.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      window.location.href = 'player.html?id=' + encodeURIComponent(file.id);
    }
  });

  var thumbnail = document.createElement('div');
  thumbnail.className = 'movie-thumbnail';
  thumbnail.innerHTML = '&#127916;';

  var info = document.createElement('div');
  info.className = 'movie-info';

  var name = document.createElement('div');
  name.className = 'movie-name';
  name.textContent = file.name;

  var meta = document.createElement('div');
  meta.className = 'movie-meta';

  var tag = document.createElement('span');
  tag.className = 'movie-format-tag';
  tag.textContent = formatExt(file.ext);

  var size = document.createElement('span');
  size.textContent = file.sizeFormatted;

  meta.appendChild(tag);
  meta.appendChild(size);
  info.appendChild(name);
  info.appendChild(meta);
  card.appendChild(thumbnail);
  card.appendChild(info);

  return card;
}

function renderMovies(files) {
  if (files.length === 0) {
    showEmpty();
    return;
  }

  loadingEl.style.display = 'none';
  errorEl.style.display = 'none';
  emptyEl.style.display = 'none';
  movieGrid.style.display = '';
  movieGrid.innerHTML = '';

  fileCountEl.textContent = files.length + ' 部影片';

  for (var i = 0; i < files.length; i++) {
    var card = createMovieCard(files[i]);
    movieGrid.appendChild(card);
  }
}

function loadMovies() {
  showLoading();

  fetch('/api/playlist')
    .then(function (res) {
      if (!res.ok) {
        throw new Error('请求失败 (' + res.status + ')');
      }
      return res.json();
    })
    .then(function (data) {
      if (data.success) {
        renderMovies(data.files);
      } else {
        showError(data.error || '加载失败');
      }
    })
    .catch(function (err) {
      showError('无法连接服务器: ' + err.message);
    });
}

loadMovies();
