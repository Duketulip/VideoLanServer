const dgram = require('dgram');
const crypto = require('crypto');
const os = require('os');
const path = require('path');

var SSDP_MULTICAST = '239.255.255.250';
var SSDP_PORT = 1900;
var SSDP_BROADCAST = '255.255.255.255';
var NOTIFY_INTERVAL = 60000;

function getLocalIP(cfg) {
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

var UPNP_NS = {
  DEVICE: 'urn:schemas-upnp-org:device-1-0',
  SERVICE: 'urn:schemas-upnp-org:service-1-0',
  DIDL: 'urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/',
  DIDL_DC: 'http://purl.org/dc/elements/1.1/',
  DIDL_UPNP: 'urn:schemas-upnp-org:metadata-1-0/upnp/',
  DIDL_DLNA: 'urn:schemas-dlna-org:metadata-1-0/',
  SOAP_ENV: 'http://schemas.xmlsoap.org/soap/envelope/',
  SOAP_ENC: 'http://schemas.xmlsoap.org/soap/encoding/',
  CDS: 'urn:schemas-upnp-org:service:ContentDirectory:1',
  CMS: 'urn:schemas-upnp-org:service:ConnectionManager:1'
};

var DEVICE_TYPE = 'urn:schemas-upnp-org:device:MediaServer:1';
var CDS_TYPE = 'urn:schemas-upnp-org:service:ContentDirectory:1';
var CMS_TYPE = 'urn:schemas-upnp-org:service:ConnectionManager:1';

function DLNAServer(server, app, cfg, playlist) {
  this.server = server;
  this.app = app;
  this.cfg = cfg;
  this.playlist = playlist;
  this.deviceId = 'uuid:' + crypto.randomUUID();
  this.localIP = getLocalIP(cfg);
  this.baseUrl = 'http://' + this.localIP + ':' + cfg.port;
  this.ssdpSocket = null;
  this.notifyTimer = null;
  this.running = false;

  this.setupRoutes();
}

DLNAServer.prototype.setupRoutes = function () {
  var self = this;

  this.app.get('/upnp/device.xml', function (req, res) {
    res.set('Content-Type', 'text/xml; charset=utf-8');
    res.send(self.getDeviceDesc());
  });

  this.app.get('/upnp/ContentDirectory/SCPD', function (req, res) {
    res.set('Content-Type', 'text/xml; charset=utf-8');
    res.send(self.getCDSSCPD());
  });

  this.app.get('/upnp/ConnectionManager/SCPD', function (req, res) {
    res.set('Content-Type', 'text/xml; charset=utf-8');
    res.send(self.getCMSSCPD());
  });

  this.app.post('/upnp/ContentDirectory/control', function (req, res) {
    var body = '';
    req.on('data', function (chunk) { body += chunk; });
    req.on('end', function () {
      var soapAction = req.headers['soapaction'] || '';
      var response = self.handleControl(body, soapAction);
      res.set('Content-Type', 'text/xml; charset=utf-8');
      res.send(response);
    });
  });

  this.app.post('/upnp/ConnectionManager/control', function (req, res) {
    var body = '';
    req.on('data', function (chunk) { body += chunk; });
    req.on('end', function () {
      var soapAction = req.headers['soapaction'] || '';
      var response = self.handleCMControl(body, soapAction);
      res.set('Content-Type', 'text/xml; charset=utf-8');
      res.send(response);
    });
  });
};

DLNAServer.prototype.handleControl = function (body, soapAction) {
  if (soapAction.indexOf('Browse') !== -1) {
    return this.handleBrowse(body);
  }
  return this.soapError('u:IncompatibleAction', 'Action not supported');
};

DLNAServer.prototype.extractParam = function (body, paramName) {
  var re = new RegExp('<' + paramName + '[^>]*>([\\s\\S]*?)<\\/' + paramName + '>', 'i');
  var match = body.match(re);
  return match ? match[1].trim() : '';
};

DLNAServer.prototype.handleBrowse = function (body) {
  var objectId = this.extractParam(body, 'ObjectID');
  var browseFlag = this.extractParam(body, 'BrowseFlag');
  var startingIndex = parseInt(this.extractParam(body, 'StartingIndex')) || 0;
  var requestedCount = parseInt(this.extractParam(body, 'RequestedCount')) || 0;

  var didl = '';
  var totalMatches = 0;

  if (objectId === '0' || objectId === '') {
    if (browseFlag === 'BrowseMetadata') {
      didl = this.getRootContainerXML();
      totalMatches = 1;
    } else {
      didl = this.getMoviesXML(startingIndex, requestedCount);
      totalMatches = this.playlist.count();
    }
  } else {
    if (browseFlag === 'BrowseMetadata') {
      var item = this.playlist.getById(objectId);
      if (item) {
        didl = this.getItemXML(item);
        totalMatches = 1;
      }
    }
  }

  var escapedResult = didl.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  return '<?xml version="1.0" encoding="utf-8"?>' +
    '<s:Envelope xmlns:s="' + UPNP_NS.SOAP_ENV + '" s:encodingStyle="' + UPNP_NS.SOAP_ENC + '">' +
    '<s:Body>' +
    '<u:BrowseResponse xmlns:u="' + UPNP_NS.CDS + '">' +
    '<Result>' + escapedResult + '</Result>' +
    '<NumberReturned>' + totalMatches + '</NumberReturned>' +
    '<TotalMatches>' + totalMatches + '</TotalMatches>' +
    '<UpdateID>0</UpdateID>' +
    '</u:BrowseResponse>' +
    '</s:Body>' +
    '</s:Envelope>';
};

DLNAServer.prototype.handleCMControl = function (body, soapAction) {
  if (soapAction.indexOf('GetProtocolInfo') !== -1) {
    return '<?xml version="1.0" encoding="utf-8"?>' +
      '<s:Envelope xmlns:s="' + UPNP_NS.SOAP_ENV + '" s:encodingStyle="' + UPNP_NS.SOAP_ENC + '">' +
      '<s:Body>' +
      '<u:GetProtocolInfoResponse xmlns:u="' + UPNP_NS.CMS + '">' +
      '<Source>http-get:*:video/mp4:*,http-get:*:video/x-matroska:*,http-get:*:video/x-msvideo:*,http-get:*:video/quicktime:*,http-get:*:video/webm:*,http-get:*:video/mpeg:*</Source>' +
      '<Sink></Sink>' +
      '</u:GetProtocolInfoResponse>' +
      '</s:Body>' +
      '</s:Envelope>';
  }
  return this.soapError('u:IncompatibleAction', 'Action not supported');
};

DLNAServer.prototype.soapError = function (errorCode, desc) {
  return '<?xml version="1.0" encoding="utf-8"?>' +
    '<s:Envelope xmlns:s="' + UPNP_NS.SOAP_ENV + '" s:encodingStyle="' + UPNP_NS.SOAP_ENC + '">' +
    '<s:Body>' +
    '<s:Fault>' +
    '<faultcode>s:Client</faultcode>' +
    '<faultstring>UPnPError</faultstring>' +
    '<detail>' +
    '<UPnPFault xmlns="urn:schemas-upnp-org:control-1-0">' +
    '<errorCode>401</errorCode>' +
    '<errorDescription>' + desc + '</errorDescription>' +
    '</UPnPFault>' +
    '</detail>' +
    '</s:Fault>' +
    '</s:Body>' +
    '</s:Envelope>';
};

DLNAServer.prototype.getDeviceDesc = function () {
  return '<?xml version="1.0"?>' +
    '<root xmlns="' + UPNP_NS.DEVICE + '">' +
    '<specVersion><major>1</major><minor>0</minor></specVersion>' +
    '<device>' +
    '<deviceType>' + DEVICE_TYPE + '</deviceType>' +
    '<friendlyName>Video LAN Server</friendlyName>' +
    '<manufacturer>VideoLAN</manufacturer>' +
    '<manufacturerURL>' + this.baseUrl + '</manufacturerURL>' +
    '<modelDescription>WiFi\u5c40\u57df\u7f51\u7535\u5f71\u70b9\u64ad\u670d\u52a1\u5668</modelDescription>' +
    '<modelName>Video LAN Server</modelName>' +
    '<UDN>' + this.deviceId + '</UDN>' +
    '<serviceList>' +
    '<service>' +
    '<serviceType>' + CDS_TYPE + '</serviceType>' +
    '<serviceId>urn:upnp-org:serviceId:ContentDirectory</serviceId>' +
    '<controlURL>/upnp/ContentDirectory/control</controlURL>' +
    '<eventSubURL>/upnp/ContentDirectory/event</eventSubURL>' +
    '<SCPDURL>/upnp/ContentDirectory/SCPD</SCPDURL>' +
    '</service>' +
    '<service>' +
    '<serviceType>' + CMS_TYPE + '</serviceType>' +
    '<serviceId>urn:upnp-org:serviceId:ConnectionManager</serviceId>' +
    '<controlURL>/upnp/ConnectionManager/control</controlURL>' +
    '<eventSubURL>/upnp/ConnectionManager/event</eventSubURL>' +
    '<SCPDURL>/upnp/ConnectionManager/SCPD</SCPDURL>' +
    '</service>' +
    '</serviceList>' +
    '</device>' +
    '</root>';
};

DLNAServer.prototype.getCDSSCPD = function () {
  return '<?xml version="1.0"?>' +
    '<scpd xmlns="' + UPNP_NS.SERVICE + '">' +
    '<specVersion><major>1</major><minor>0</minor></specVersion>' +
    '<actionList>' +
    '<action><name>Browse</name><argumentList>' +
    '<argument><name>ObjectID</name><direction>in</direction><relatedStateVariable>A_ARG_TYPE_ObjectID</relatedStateVariable></argument>' +
    '<argument><name>BrowseFlag</name><direction>in</direction><relatedStateVariable>A_ARG_TYPE_BrowseFlag</relatedStateVariable></argument>' +
    '<argument><name>Filter</name><direction>in</direction><relatedStateVariable>A_ARG_TYPE_Filter</relatedStateVariable></argument>' +
    '<argument><name>StartingIndex</name><direction>in</direction><relatedStateVariable>A_ARG_TYPE_Index</relatedStateVariable></argument>' +
    '<argument><name>RequestedCount</name><direction>in</direction><relatedStateVariable>A_ARG_TYPE_Count</relatedStateVariable></argument>' +
    '<argument><name>SortCriteria</name><direction>in</direction><relatedStateVariable>A_ARG_TYPE_SortCriteria</relatedStateVariable></argument>' +
    '<argument><name>Result</name><direction>out</direction><relatedStateVariable>A_ARG_TYPE_Result</relatedStateVariable></argument>' +
    '<argument><name>NumberReturned</name><direction>out</direction><relatedStateVariable>A_ARG_TYPE_Count</relatedStateVariable></argument>' +
    '<argument><name>TotalMatches</name><direction>out</direction><relatedStateVariable>A_ARG_TYPE_Count</relatedStateVariable></argument>' +
    '<argument><name>UpdateID</name><direction>out</direction><relatedStateVariable>A_ARG_TYPE_UpdateID</relatedStateVariable></argument>' +
    '</argumentList></action>' +
    '<action><name>GetSearchCapabilities</name><argumentList>' +
    '<argument><name>SearchCaps</name><direction>out</direction><relatedStateVariable>A_ARG_TYPE_SearchCriteria</relatedStateVariable></argument>' +
    '</argumentList></action>' +
    '<action><name>GetSortCapabilities</name><argumentList>' +
    '<argument><name>SortCaps</name><direction>out</direction><relatedStateVariable>A_ARG_TYPE_SortCriteria</relatedStateVariable></argument>' +
    '</argumentList></action>' +
    '</actionList>' +
    '<serviceStateTable>' +
    '<stateVariable><name>A_ARG_TYPE_ObjectID</name><sendEventsAttribute>no</sendEventsAttribute><dataType>string</dataType></stateVariable>' +
    '<stateVariable><name>A_ARG_TYPE_BrowseFlag</name><sendEventsAttribute>no</sendEventsAttribute><dataType>string</dataType>' +
    '<allowedValueList><allowedValue>BrowseMetadata</allowedValue><allowedValue>BrowseDirectChildren</allowedValue></allowedValueList></stateVariable>' +
    '<stateVariable><name>A_ARG_TYPE_Filter</name><sendEventsAttribute>no</sendEventsAttribute><dataType>string</dataType></stateVariable>' +
    '<stateVariable><name>A_ARG_TYPE_Index</name><sendEventsAttribute>no</sendEventsAttribute><dataType>ui4</dataType></stateVariable>' +
    '<stateVariable><name>A_ARG_TYPE_Count</name><sendEventsAttribute>no</sendEventsAttribute><dataType>ui4</dataType></stateVariable>' +
    '<stateVariable><name>A_ARG_TYPE_SortCriteria</name><sendEventsAttribute>no</sendEventsAttribute><dataType>string</dataType></stateVariable>' +
    '<stateVariable><name>A_ARG_TYPE_Result</name><sendEventsAttribute>no</sendEventsAttribute><dataType>string</dataType></stateVariable>' +
    '<stateVariable><name>A_ARG_TYPE_UpdateID</name><sendEventsAttribute>no</sendEventsAttribute><dataType>ui4</dataType></stateVariable>' +
    '<stateVariable><name>A_ARG_TYPE_SearchCriteria</name><sendEventsAttribute>no</sendEventsAttribute><dataType>string</dataType></stateVariable>' +
    '</serviceStateTable>' +
    '</scpd>';
};

DLNAServer.prototype.getCMSSCPD = function () {
  return '<?xml version="1.0"?>' +
    '<scpd xmlns="' + UPNP_NS.SERVICE + '">' +
    '<specVersion><major>1</major><minor>0</minor></specVersion>' +
    '<actionList>' +
    '<action><name>GetProtocolInfo</name><argumentList>' +
    '<argument><name>Source</name><direction>out</direction><relatedStateVariable>SourceProtocolInfo</relatedStateVariable></argument>' +
    '<argument><name>Sink</name><direction>out</direction><relatedStateVariable>SinkProtocolInfo</relatedStateVariable></argument>' +
    '</argumentList></action>' +
    '</actionList>' +
    '<serviceStateTable>' +
    '<stateVariable><name>SourceProtocolInfo</name><sendEventsAttribute>no</sendEventsAttribute><dataType>string</dataType></stateVariable>' +
    '<stateVariable><name>SinkProtocolInfo</name><sendEventsAttribute>no</sendEventsAttribute><dataType>string</dataType></stateVariable>' +
    '</serviceStateTable>' +
    '</scpd>';
};

DLNAServer.prototype.getRootContainerXML = function () {
  var count = this.playlist.count();
  return '<DIDL-Lite xmlns="' + UPNP_NS.DIDL + '" ' +
    'xmlns:dc="' + UPNP_NS.DIDL_DC + '" ' +
    'xmlns:upnp="' + UPNP_NS.DIDL_UPNP + '" ' +
    'xmlns:dlna="' + UPNP_NS.DIDL_DLNA + '">' +
    '<container id="0" parentID="-1" restricted="1">' +
    '<dc:title>Video LAN Server</dc:title>' +
    '<upnp:class>object.container</upnp:class>' +
    '<childCount>' + count + '</childCount>' +
    '</container>' +
    '</DIDL-Lite>';
};

DLNAServer.prototype.getMoviesXML = function (start, count) {
  var files = this.playlist.getAll();
  var xml = '<DIDL-Lite xmlns="' + UPNP_NS.DIDL + '" ' +
    'xmlns:dc="' + UPNP_NS.DIDL_DC + '" ' +
    'xmlns:upnp="' + UPNP_NS.DIDL_UPNP + '" ' +
    'xmlns:dlna="' + UPNP_NS.DIDL_DLNA + '">';

  var end = count > 0 ? Math.min(start + count, files.length) : files.length;
  for (var i = start; i < end; i++) {
    xml += this.getItemXML(files[i]);
  }

  xml += '</DIDL-Lite>';
  return xml;
};

DLNAServer.prototype.getItemXML = function (item) {
  var mimeType = this.cfg.videoMimeTypes[item.ext] || 'video/mp4';
  var escapedName = item.name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  var dlnaFlags = 'DLNA.ORG_OP=01;DLNA.ORG_FLAGS=01700000000000000000000000000000';
  var protocolInfo = 'http-get:*:' + mimeType + ':' + dlnaFlags;

  return '<item id="' + item.id + '" parentID="0" restricted="1">' +
    '<dc:title>' + escapedName + '</dc:title>' +
    '<dc:creator>Video LAN Server</dc:creator>' +
    '<upnp:class>object.item.videoItem</upnp:class>' +
    '<res protocolInfo="' + protocolInfo + '" size="' + item.size + '">' +
    this.baseUrl + '/video/' + item.id +
    '</res>' +
    '</item>';
};

DLNAServer.prototype.start = function () {
  var self = this;
  if (this.running) return;
  this.running = true;

  this.ssdpSocket = dgram.createSocket({ type: 'udp4', reuseAddr: true });

  this.ssdpSocket.on('message', function (msg, rinfo) {
    self.handleSSDPMessage(msg.toString(), rinfo);
  });

  this.ssdpSocket.on('error', function (err) {
    console.log('  [DLNA] SSDP socket error: ' + err.message);
  });

  this.ssdpSocket.bind(SSDP_PORT, function () {
    try {
      self.ssdpSocket.addMembership(SSDP_MULTICAST);
    } catch (e) {
      console.log('  [DLNA] \u8b66\u544a: \u65e0\u6cd5\u52a0\u5165\u591a\u64ad\u7ec4, SSDP \u53d1\u73b0\u529f\u80fd\u53ef\u80fd\u4e0d\u53ef\u7528');
      console.log('  [DLNA] \u539f\u56e0: ' + e.message);
    }

    try {
      self.ssdpSocket.setBroadcast(true);
      self.ssdpSocket.setMulticastTTL(4);
    } catch (e) {}

    self.announce('ssdp:alive');
    console.log('  [DLNA] \u5df2\u542f\u52a8, \u6b63\u5728\u5e7f\u64ad\u670d\u52a1...');
  });

  this.notifyTimer = setInterval(function () {
    self.announce('ssdp:alive');
  }, NOTIFY_INTERVAL);
};

DLNAServer.prototype.stop = function () {
  this.running = false;

  if (this.notifyTimer) {
    clearInterval(this.notifyTimer);
    this.notifyTimer = null;
  }

  if (this.ssdpSocket) {
    this.announce('ssdp:byebye');
    this.ssdpSocket.close();
    this.ssdpSocket = null;
  }
};

DLNAServer.prototype.announce = function (nts) {
  if (!this.ssdpSocket) return;

  var msg = 'NOTIFY * HTTP/1.1\r\n' +
    'HOST: ' + SSDP_MULTICAST + ':' + SSDP_PORT + '\r\n' +
    'CACHE-CONTROL: max-age=1800\r\n' +
    'LOCATION: ' + this.baseUrl + '/upnp/device.xml\r\n' +
    'NT: ' + DEVICE_TYPE + '\r\n' +
    'NTS: ' + nts + '\r\n' +
    'SERVER: UPnP/1.0 VideoLAN/1.0\r\n' +
    'USN: ' + this.deviceId + '::' + DEVICE_TYPE + '\r\n' +
    'Content-Length: 0\r\n\r\n';

  var buf = Buffer.from(msg);

  try {
    this.ssdpSocket.send(buf, 0, buf.length, SSDP_PORT, SSDP_MULTICAST);
  } catch (e) {}
};

DLNAServer.prototype.handleSSDPMessage = function (msg, rinfo) {
  if (!this.running) return;

  if (msg.indexOf('M-SEARCH') === -1) return;

  var st = '';
  var lines = msg.split('\r\n');
  for (var i = 0; i < lines.length; i++) {
    if (lines[i].toLowerCase().startsWith('st:')) {
      st = lines[i].substring(3).trim();
      break;
    }
  }

  if (st === DEVICE_TYPE || st === 'ssdp:all' || st === 'upnp:rootdevice') {
    var response = 'HTTP/1.1 200 OK\r\n' +
      'CACHE-CONTROL: max-age=1800\r\n' +
      'EXT:\r\n' +
      'LOCATION: ' + this.baseUrl + '/upnp/device.xml\r\n' +
      'SERVER: UPnP/1.0 VideoLAN/1.0\r\n' +
      'ST: ' + DEVICE_TYPE + '\r\n' +
      'USN: ' + this.deviceId + '::' + DEVICE_TYPE + '\r\n' +
      'Content-Length: 0\r\n\r\n';

    var buf = Buffer.from(response);
    try {
      this.ssdpSocket.send(buf, 0, buf.length, rinfo.port, rinfo.address);
    } catch (e) {}
  }
};

function createDLNAServer(server, app, cfg, playlist) {
  return new DLNAServer(server, app, cfg, playlist);
}

module.exports = { createDLNAServer };
