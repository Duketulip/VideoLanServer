var dgram = require('dgram');
var http = require('http');

var SSDP_MULTICAST = '239.255.255.250';
var SSDP_PORT = 1900;
var DMR_TYPE = 'urn:schemas-upnp-org:device:MediaRenderer:1';
var AVT_TYPE = 'urn:schemas-upnp-org:service:AVTransport:1';
var SCAN_TIMEOUT = 3000;

function DMRManager() {
  this.devices = [];
  this.lastScan = 0;
}

DMRManager.prototype.scan = function (callback) {
  var self = this;
  var results = [];
  var socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  var timer = null;
  var done = false;

  function finish(err) {
    if (done) return;
    done = true;
    clearTimeout(timer);
    try { socket.close(); } catch (e) {}
    self.devices = results;
    self.lastScan = Date.now();
    callback(err, results);
  }

  socket.on('message', function (msg, rinfo) {
    var text = msg.toString();
    if (text.indexOf('200 OK') === -1) return;

    var location = '';
    var st = '';
    var usn = '';
    var lines = text.split('\r\n');
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var lower = line.toLowerCase();
      if (lower.startsWith('location:')) location = line.substring(9).trim();
      else if (lower.startsWith('st:')) st = line.substring(3).trim();
      else if (lower.startsWith('usn:')) usn = line.substring(4).trim();
    }

    if (!location) return;

    var alreadyExists = results.some(function (d) { return d.location === location; });
    if (alreadyExists) return;

    var device = { location: location, st: st, usn: usn };
    results.push(device);
  });

  socket.on('error', function () {});

  socket.bind(0, function () {
    try {
      socket.addMembership(SSDP_MULTICAST);
    } catch (e) {}

    var search = 'M-SEARCH * HTTP/1.1\r\n' +
      'HOST: ' + SSDP_MULTICAST + ':' + SSDP_PORT + '\r\n' +
      'MAN: "ssdp:discover"\r\n' +
      'MX: 3\r\n' +
      'ST: ' + DMR_TYPE + '\r\n' +
      'Content-Length: 0\r\n\r\n';

    var buf = Buffer.from(search);
    try {
      socket.send(buf, 0, buf.length, SSDP_PORT, SSDP_MULTICAST);
    } catch (e) {}
  });

  timer = setTimeout(function () {
    finish(null, results);
  }, SCAN_TIMEOUT);
};

DMRManager.prototype.getDeviceDescription = function (device, callback) {
  var url;
  try {
    url = new URL(device.location);
  } catch (e) {
    return callback(new Error('Invalid location URL'));
  }

  var opts = {
    hostname: url.hostname,
    port: url.port || 80,
    path: url.pathname || '/',
    method: 'GET',
    timeout: 5000
  };

  var req = http.request(opts, function (res) {
    var body = '';
    res.on('data', function (chunk) { body += chunk; });
    res.on('end', function () {
      device.xml = body;
      device.name = extractXML(body, 'friendlyName');
      device.avTransportUrl = findServiceControlURL(body, AVT_TYPE);

      var ipMatch = device.location.match(/https?:\/\/([^:\/]+)/);
      device.ip = ipMatch ? ipMatch[1] : '';

      callback(null, device);
    });
  });

  req.on('error', function (err) { callback(err); });
  req.end();
};

function extractXML(xml, tag) {
  var re = new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)<\\/' + tag + '>', 'i');
  var m = xml.match(re);
  return m ? m[1].trim() : tag;
}

function findServiceControlURL(xml, serviceType) {
  var serviceRe = new RegExp('<service>[\\s\\S]*?<serviceType>' + escapeRegex(serviceType) + '<\\/serviceType>[\\s\\S]*?<controlURL>([\\s\\S]*?)<\\/controlURL>[\\s\\S]*?<\\/service>', 'i');
  var m = xml.match(serviceRe);
  var url = m ? m[1].trim() : '';
  if (url && url.charAt(0) !== '/') {
    url = '/' + url;
  }
  return url;
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

DMRManager.prototype.resolveAll = function (devices, callback) {
  var self = this;
  var remaining = devices.length;
  var resolved = [];

  if (remaining === 0) {
    return callback(null, []);
  }

  for (var i = 0; i < devices.length; i++) {
    (function (dev) {
      self.getDeviceDescription(dev, function (err, result) {
        if (!err && result && result.avTransportUrl) {
          resolved.push(result);
        }
        remaining--;
        if (remaining === 0) {
          callback(null, resolved);
        }
      });
    })(devices[i]);
  }
};

DMRManager.prototype.cast = function (device, videoUrl, videoName, callback) {
  var avtUrl = device.avTransportUrl;
  if (!avtUrl) {
    return callback(new Error('设备不支持投屏'));
  }

  var baseUrl;
  try {
    baseUrl = new URL(device.location);
  } catch (e) {
    return callback(new Error('设备地址无效'));
  }

  var path = avtUrl;

  function xmlEscape(str) {
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  var escapedUri = xmlEscape(videoUrl);
  var escapedName = xmlEscape(videoName || 'Video');

  var didlMeta = '<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/" ' +
    'xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/">' +
    '<item id="0" parentID="-1" restricted="1">' +
    '<dc:title>' + escapedName + '</dc:title>' +
    '<upnp:class>object.item.videoItem</upnp:class>' +
    '<res protocolInfo="http-get:*:video/*:*" size="*">' + escapedUri + '</res>' +
    '</item></DIDL-Lite>';

  var setAVT = '<?xml version="1.0" encoding="utf-8"?>' +
    '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">' +
    '<s:Body>' +
    '<u:SetAVTransportURI xmlns:u="' + AVT_TYPE + '">' +
    '<InstanceID>0</InstanceID>' +
    '<CurrentURI>' + escapedUri + '</CurrentURI>' +
    '<CurrentURIMetaData>' + didlMeta + '</CurrentURIMetaData>' +
    '</u:SetAVTransportURI>' +
    '</s:Body>' +
    '</s:Envelope>';

  var playCmd = '<?xml version="1.0" encoding="utf-8"?>' +
    '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">' +
    '<s:Body>' +
    '<u:Play xmlns:u="' + AVT_TYPE + '">' +
    '<InstanceID>0</InstanceID>' +
    '<Speed>1</Speed>' +
    '</u:Play>' +
    '</s:Body>' +
    '</s:Envelope>';

  var self = this;
  self.sendSOAP(baseUrl.hostname, baseUrl.port || 80, path, setAVT, AVT_TYPE + '#SetAVTransportURI', function (err) {
    if (err) return callback(err);

    setTimeout(function () {
      self.sendSOAP(baseUrl.hostname, baseUrl.port || 80, path, playCmd, AVT_TYPE + '#Play', function (err2) {
        if (err2) return callback(err2);
        callback(null, { status: 'ok', message: '投屏成功' });
      });
    }, 500);
  });
};

DMRManager.prototype.sendSOAP = function (host, port, path, body, action, callback) {
  var content = Buffer.from(body);
  var opts = {
    hostname: host,
    port: port,
    path: path,
    method: 'POST',
    headers: {
      'Content-Type': 'text/xml; charset="utf-8"',
      'Content-Length': content.length,
      'SOAPACTION': '"' + action + '"'
    },
    timeout: 10000
  };

  var req = http.request(opts, function (res) {
    var data = '';
    res.on('data', function (chunk) { data += chunk; });
    res.on('end', function () {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        callback(null, data);
      } else {
        callback(new Error('设备返回错误: ' + res.statusCode));
      }
    });
  });

  req.on('error', function (err) { callback(err); });
  req.write(content);
  req.end();
};

function createDMRManager() {
  return new DMRManager();
}

module.exports = { createDMRManager };
