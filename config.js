const path = require('path');

const config = {
  port: 8080,
  dataDir: path.join(__dirname, 'data'),
  videoExtensions: [
    '.mp4', '.mkv', '.avi', '.mov', '.webm',
    '.flv', '.wmv', '.m4v', '.mpg', '.mpeg', '.3gp'
  ],
  videoMimeTypes: {
    '.mp4': 'video/mp4',
    '.mkv': 'video/x-matroska',
    '.avi': 'video/x-msvideo',
    '.mov': 'video/quicktime',
    '.webm': 'video/webm',
    '.flv': 'video/x-flv',
    '.wmv': 'video/x-ms-wmv',
    '.m4v': 'video/mp4',
    '.mpg': 'video/mpeg',
    '.mpeg': 'video/mpeg',
    '.3gp': 'video/3gpp'
  }
};

function loadConfig() {
  const args = process.argv.slice(2);
  const parsed = {};

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--port' && args[i + 1]) {
      parsed.port = parseInt(args[++i], 10);
    }
  }

  return {
    port: parsed.port || config.port,
    dataDir: config.dataDir,
    videoExtensions: config.videoExtensions,
    videoMimeTypes: config.videoMimeTypes
  };
}

module.exports = { config, loadConfig };
