const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { lanAddress, validateCommand, createRemoteServer } = require('../remote');

const ifaces = (list) => ({ eth: list.map(([address, internal = false]) => ({ family: 'IPv4', address, internal })) });

test('lanAddress prefers a 192.168 address over 10.x and loopback', () => {
  assert.equal(lanAddress(ifaces([['127.0.0.1', true], ['10.0.0.5'], ['192.168.1.20']])), '192.168.1.20');
});

test('lanAddress returns null when only loopback exists', () => {
  assert.equal(lanAddress(ifaces([['127.0.0.1', true]])), null);
});

test('validateCommand clamps volume to 100', () => {
  assert.deepEqual(validateCommand({ type: 'volume', v: 150 }), { type: 'volume', v: 100 });
});

test('validateCommand rejects negative seek, bad song id and unknown types', () => {
  assert.equal(validateCommand({ type: 'seek', t: -1 }), null);
  assert.equal(validateCommand({ type: 'playNow', song: { id: 'bad' } }), null);
  assert.equal(validateCommand({ type: 'rm -rf' }), null);
});

test('validateCommand keeps a valid song and trims long titles', () => {
  const cmd = validateCommand({ type: 'playNext', song: { id: 'dQw4w9WgXcQ', title: 'x'.repeat(400), author: 'A', extra: 1 } });
  assert.equal(cmd.song.id, 'dQw4w9WgXcQ');
  assert.equal(cmd.song.title.length, 300);
  assert.equal(cmd.song.extra, undefined);
});

// ---- server ----

function req(url, { method = 'GET', body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request(url, { method, headers }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'] || '', body: data }));
    });
    r.on('error', reject);
    if (body !== undefined) r.write(body);
    r.end();
  });
}

function setup(t, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lbx-remote-'));
  fs.writeFileSync(path.join(dir, 'remote.html'), '<!doctype html><title>Remote</title>');
  const commands = [];
  const clientCounts = [];
  const server = createRemoteServer({
    appDir: dir,
    host: '127.0.0.1',
    port: 0,
    handleApi: async () => false,
    onCommand: (c) => commands.push(c),
    onClientsChange: (n) => clientCounts.push(n),
    ...extra,
  });
  t.after(() => server.stop());
  return { server, commands, clientCounts };
}

test('live data, commands, search and the key check need the token', async (t) => {
  const { server } = setup(t);
  const { url } = await server.start();
  const base = new URL(url).origin;
  assert.equal((await req(`${base}/remote/events`)).status, 403);
  assert.equal((await req(`${base}/remote/cmd`, { method: 'POST', body: '{"type":"next"}' })).status, 403);
  assert.equal((await req(`${base}/api/search?q=x`)).status, 403);
  assert.equal((await req(`${base}/remote/check?k=wrong`)).status, 403);
  assert.equal((await req(`${base}/remote/check?k=${new URL(url).searchParams.get('k')}`)).status, 204);
});

test('the remote page itself loads without the token, so an old link can say it expired', async (t) => {
  const { server } = setup(t);
  const { url } = await server.start();
  const res = await req(`${new URL(url).origin}/remote?k=old`);
  assert.equal(res.status, 200);
  assert.match(res.type, /text\/html/);
});

test('the remote page is served with the token', async (t) => {
  const { server } = setup(t);
  const { url } = await server.start();
  const res = await req(url);
  assert.equal(res.status, 200);
  assert.match(res.type, /text\/html/);
});

test('a token from before restarting the remote is rejected', async (t) => {
  const { server } = setup(t);
  const first = await server.start();
  await server.stop();
  const second = await server.start();
  const oldKey = new URL(first.url).searchParams.get('k');
  const res = await req(`${new URL(second.url).origin}/remote/check?k=${oldKey}`);
  assert.equal(res.status, 403);
});

test('a valid command is accepted and passed on', async (t) => {
  const { server, commands } = setup(t);
  const { url } = await server.start();
  const u = new URL(url);
  const res = await req(`${u.origin}/remote/cmd`, { method: 'POST', body: '{"type":"next"}', headers: { 'x-loudbox-key': u.searchParams.get('k'), 'content-type': 'application/json' } });
  assert.equal(res.status, 204);
  assert.deepEqual(commands, [{ type: 'next' }]);
});

test('bad commands get 400 and the server keeps answering', async (t) => {
  const { server, commands } = setup(t);
  const { url } = await server.start();
  const u = new URL(url);
  const key = u.searchParams.get('k');
  const post = (body) => req(`${u.origin}/remote/cmd`, { method: 'POST', body, headers: { 'x-loudbox-key': key } });
  assert.equal((await post('not json')).status, 400);
  assert.equal((await post(JSON.stringify({ type: 'next', pad: 'x'.repeat(5000) }))).status, 400);
  assert.equal((await post('{"type":"explode"}')).status, 400);
  assert.equal(commands.length, 0);
  assert.equal((await req(url)).status, 200);
});

test('a new phone gets the last published state first, and connections are counted', async (t) => {
  const { server, clientCounts } = setup(t);
  const { url } = await server.start();
  const u = new URL(url);
  server.publish({ a: 1 });
  const first = await new Promise((resolve, reject) => {
    const r = http.get(`${u.origin}/remote/events?k=${u.searchParams.get('k')}`, (res) => {
      assert.match(res.headers['content-type'], /text\/event-stream/);
      let buf = '';
      res.on('data', (c) => {
        buf += c;
        const m = buf.match(/data: (.*)\n\n/);
        if (m) { assert.equal(server.clientCount(), 1); r.destroy(); resolve(m[1]); }
      });
    });
    r.on('error', (e) => { if (e.code !== 'ECONNRESET') reject(e); });
  });
  assert.equal(first, '{"a":1}');
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(server.clientCount(), 0);
  assert.deepEqual(clientCounts, [1, 0]);
});

test('after stopping, nothing listens', async (t) => {
  const { server } = setup(t);
  const { url } = await server.start();
  await server.stop();
  await assert.rejects(req(url), /ECONNREFUSED/);
  assert.equal(server.token, null);
});

test('qrSvg makes an SVG for the remote link', () => {
  const { qrSvg } = require('../remote');
  const svg = qrSvg('http://192.168.1.20:47171/remote?k=' + 'a'.repeat(64));
  assert.match(svg, /^<svg/);
  assert.match(svg, /viewBox/);
});

const named = (map) => Object.fromEntries(Object.entries(map).map(([name, address]) => [name, [{ family: 'IPv4', address, internal: false }]]));

test('lanAddress ignores VPN, Tailscale and self-assigned addresses', () => {
  assert.equal(lanAddress(named({ 'OpenVPN TAP-Windows6': '10.8.0.2' })), null);
  assert.equal(lanAddress(named({ Tailscale: '100.101.5.6' })), null);
  assert.equal(lanAddress(named({ 'Wi-Fi': '169.254.10.3' })), null);
});

test('lanAddress prefers real Wi-Fi over virtual adapters', () => {
  assert.equal(lanAddress(named({ 'VirtualBox Host-Only Network': '192.168.56.1', 'Wi-Fi': '10.0.0.7' })), '10.0.0.7');
  assert.equal(lanAddress(named({ 'vEthernet (WSL)': '172.20.0.1', Ethernet: '192.168.1.40' })), '192.168.1.40');
});
