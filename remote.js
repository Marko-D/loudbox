// Phone remote: a small server that runs only while "Phone remote" is on.
// It listens on the home network, and every request must carry the secret key
// from the QR code. Phones get the player state as Server-Sent Events and send
// commands as small JSON POSTs; electron-main.js passes them to the page.
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const qrcode = require('qrcode-generator');

const FIRST_PORT = 47171;
const LAST_PORT = 47181;
const MAX_BODY = 4096;
const FILES = {
  '/remote': ['remote.html', 'text/html; charset=utf-8'],
  '/remote.js': ['remote.js', 'text/javascript; charset=utf-8'],
  '/remote.css': ['remote.css', 'text/css; charset=utf-8'],
  '/icon.svg': ['icon.svg', 'image/svg+xml'],
};

// Adapters a phone on the home Wi-Fi can't reach: VPNs and virtual machine / container networks.
const VIRTUAL = /vEthernet|VirtualBox|VMware|Hyper-V|WSL|Docker|TAP|TUN|WireGuard|Tailscale|ZeroTier|VPN|Loopback/i;
// Only home/office network ranges (not VPN carrier ranges or self-assigned 169.254.x).
const PRIVATE = /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/;

function lanAddress(interfaces = os.networkInterfaces()) {
  const found = [];
  for (const [name, list] of Object.entries(interfaces)) {
    if (VIRTUAL.test(name)) continue;
    for (const i of list || []) {
      if ((i.family === 'IPv4' || i.family === 4) && !i.internal && PRIVATE.test(i.address)) found.push({ name, address: i.address });
    }
  }
  // Wi-Fi first, then wired, then anything else; within each, 192.168.x before 10.x before 172.x
  const kind = (n) => (/wi-?fi|wlan|wireless/i.test(n) ? 0 : /ethernet|^eth|^en/i.test(n) ? 1 : 2);
  const range = (a) => (a.startsWith('192.168.') ? 0 : a.startsWith('10.') ? 1 : 2);
  found.sort((a, b) => kind(a.name) - kind(b.name) || range(a.address) - range(b.address));
  return found[0]?.address || null;
}

const SIMPLE = ['toggle', 'play', 'pause', 'next', 'prev'];
const SONG = ['playNow', 'playNext', 'addToQueue'];

function validateCommand(body) {
  if (!body || typeof body !== 'object') return null;
  const { type } = body;
  if (SIMPLE.includes(type)) return { type };
  if (type === 'seek') {
    const t = Number(body.t);
    return Number.isFinite(t) && t >= 0 ? { type, t } : null;
  }
  if (type === 'volume') {
    const v = Number(body.v);
    return Number.isFinite(v) ? { type, v: Math.max(0, Math.min(100, Math.round(v))) } : null;
  }
  if (SONG.includes(type)) {
    const s = body.song;
    if (!s || typeof s.id !== 'string' || !/^[\w-]{11}$/.test(s.id)) return null;
    return { type, song: { id: s.id, title: String(s.title || '').slice(0, 300), author: String(s.author || '').slice(0, 200) } };
  }
  return null;
}

// QR code as an SVG, made on this PC (no online service sees the secret key).
function qrSvg(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount(), q = 4, size = n + q * 2;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + q} ${r + q}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

function createRemoteServer({ appDir, handleApi, onCommand, onClientsChange = () => {}, host, port = FIRST_PORT }) {
  let server = null;
  let token = null;
  let lastState = null;
  const clients = new Set();

  const keyOk = (req, u) => {
    const given = String(req.headers['x-loudbox-key'] || u.searchParams.get('k') || '');
    if (!token || given.length !== token.length) return false;
    return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(token));
  };
  const send = (res, status, type, body) => {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(body);
  };
  const changed = () => onClientsChange(clients.size);

  async function handle(req, res) {
    const u = new URL(req.url, 'http://x');
    // The page's own files hold no player data and can't control anything, so they load
    // without the key; that lets an old link show "This link expired" instead of a bare error.
    const file = req.method === 'GET' && FILES[u.pathname];
    if (file) {
      return fs.readFile(path.join(appDir, file[0]), (err, data) => (err ? send(res, 404, 'text/plain', 'Not found') : send(res, 200, file[1], data)));
    }
    if (!keyOk(req, u)) return send(res, 403, 'text/plain', 'Forbidden');
    if (req.method === 'GET' && u.pathname === '/remote/check') { res.writeHead(204); return res.end(); }
    if (req.method === 'GET' && u.pathname === '/remote/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify(lastState)}\n\n`);
      const ping = setInterval(() => res.write(': ping\n\n'), 20000);
      clients.add(res);
      changed();
      req.on('close', () => { clearInterval(ping); if (clients.delete(res)) changed(); });
      return;
    }
    if (req.method === 'POST' && u.pathname === '/remote/cmd') {
      let size = 0, body = '', tooBig = false;
      req.on('data', (c) => { size += c.length; if (size > MAX_BODY) tooBig = true; else body += c; });
      req.on('end', () => {
        let cmd = null;
        if (!tooBig) { try { cmd = validateCommand(JSON.parse(body)); } catch {} }
        if (!cmd) return send(res, 400, 'text/plain', 'Bad command');
        try { onCommand(cmd); } catch {}
        res.writeHead(204); res.end();
      });
      return;
    }
    if (req.method === 'GET' && (u.pathname === '/api/search' || u.pathname === '/api/suggest')) {
      if (await handleApi(req, res)) return;
    }
    send(res, 404, 'text/plain', 'Not found');
  }

  function listen(h, p) {
    return new Promise((resolve, reject) => {
      const s = http.createServer((req, res) => handle(req, res).catch(() => { if (!res.headersSent) send(res, 500, 'text/plain', 'Error'); }));
      s.once('error', reject);
      s.listen(p, h, () => resolve(s));
    });
  }

  async function start() {
    if (server) await stop();
    const h = host || lanAddress();
    if (!h) throw new Error('Connect this PC to Wi-Fi or a network first.');
    token = crypto.randomBytes(32).toString('hex');
    const ports = port === 0 ? [0] : Array.from({ length: LAST_PORT - port + 1 }, (_, i) => port + i);
    let lastErr;
    for (const p of ports) {
      try { server = await listen(h, p); break; } catch (e) { lastErr = e; if (e.code !== 'EADDRINUSE') break; }
    }
    if (!server) { token = null; throw lastErr; }
    const actual = server.address().port;
    return { host: h, port: actual, url: `http://${h}:${actual}/remote?k=${token}` };
  }

  function stop() {
    token = null;
    for (const res of clients) res.end();
    const had = clients.size > 0;
    clients.clear();
    if (had) changed();
    const s = server;
    server = null;
    if (!s) return Promise.resolve();
    return new Promise((resolve) => { s.close(() => resolve()); s.closeAllConnections?.(); });
  }

  function publish(state) {
    lastState = state;
    const msg = `data: ${JSON.stringify(state)}\n\n`;
    for (const res of clients) res.write(msg);
  }

  return {
    start, stop, publish,
    clientCount: () => clients.size,
    get token() { return token; },
  };
}

module.exports = { lanAddress, validateCommand, createRemoteServer, qrSvg };
