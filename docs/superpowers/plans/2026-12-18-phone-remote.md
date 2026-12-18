# Phone Remote Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a phone on the same Wi-Fi control Loudbox (desktop app) through a web page paired by QR code.

**Architecture:** A second HTTP server (`remote.js`) runs in the Electron main process only while the remote is on, bound to the LAN, guarded by a random token. Phones get player state over Server-Sent Events and send commands by POST; the main process relays commands to the page over IPC and relays the page's state back to phones.

**Tech Stack:** Node `http`/`crypto`/`os`, Electron IPC, `node:test`, `qrcode-generator` (MIT, no deps) for an offline QR SVG.

**Spec:** `docs/superpowers/specs/2026-12-18-phone-remote-design.md`

## Global Constraints
- Off by default; nothing listens on the network while the remote is off.
- Every remote request needs the token; wrong or missing token → 403.
- No online services for pairing or QR; QR generated locally.
- Desktop app only; `server.js` (browser version) is unchanged.
- Remote port 47171, falling back up to 47181 if busy.
- No new runtime dependency except `qrcode-generator`.

## Review Focus
- PC has no LAN IPv4 address (offline, only VPN/loopback) → turning on fails with a readable message, nothing listens. Test in Task 1 (`lanAddress` returns null on loopback-only input) and Task 4 (panel shows the message).
- Phone uses an old QR after the remote was turned off and on → page says "This link expired. Scan the QR code again." instead of blank controls. Test in Task 1 (old token → 403) and Task 3 (page handles 403).
- Phone sleeps / Wi-Fi blips → page reconnects by itself and shows current state on reconnect (server sends a snapshot to every new SSE client). Test in Task 1.
- Command arrives before the YouTube player is ready or with an empty queue → ignored without errors. Covered in Task 4 by guarding on `playerReady`.
- Malformed or oversized POST body → 400 and the server keeps running. Test in Task 1 (non-JSON, unknown type, bad id, body > 4 KB).

---

### Task 1: Remote server core (`remote.js`)

**Files:**
- Create: `remote.js`, `test/remote.test.js`
- Modify: `package.json` (add `"test": "node --test"`; add `remote.js` to `build.files`)

**Interfaces:**
- Produces:
  - `lanAddress(interfaces = os.networkInterfaces()) -> string | null` — first non-internal IPv4, preferring 192.168.x, then 10.x, then 172.16–31.x; null if none.
  - `validateCommand(body: object) -> object | null` — returns a cleaned command or null. Allowed: `{type:'toggle'|'play'|'pause'|'next'|'prev'}`, `{type:'seek', t:number>=0}`, `{type:'volume', v:0..100 (rounded)}`, `{type:'playNow'|'playNext'|'addToQueue', song:{id:/^[\w-]{11}$/, title:string≤300, author:string≤200}}`.
  - `createRemoteServer({ appDir, handleApi, onCommand, onClientsChange }) -> { start(): Promise<{url, port, host}>, stop(): Promise<void>, publish(state: object): void, clientCount(): number, token: string|null }`. `start` makes a new 32-byte hex token, listens on `lanAddress()` (or `host` option for tests) port 47171..47181. Routes (all need `?k=<token>` or header `x-loudbox-key`): `GET /remote` → `appDir/remote.html`; `GET /remote.js`, `/remote.css`, `/icon.svg` → files from `appDir`; `GET /remote/events` → SSE, sends the last published state immediately, then each `publish`; `POST /remote/cmd` → JSON body ≤ 4096 bytes, `validateCommand`, `onCommand(cmd)`, 204; `GET /api/search`, `/api/suggest` → `handleApi`. Everything else 404. `stop` ends SSE clients, closes the server, clears the token.
- Consumes: nothing.

- [ ] **Step 1: Write failing tests** in `test/remote.test.js` (node:test, real HTTP on `host:'127.0.0.1'`):
  - `lanAddress` picks `192.168.1.20` from a mix with `127.0.0.1` and `10.0.0.5`; returns null for loopback-only.
  - `validateCommand`: `{type:'volume',v:150}` → v 100; `{type:'seek',t:-1}` → null; `{type:'playNow',song:{id:'bad'}}` → null; `{type:'rm -rf'}` → null.
  - request without token → 403; with a token from a previous `start()` after `stop()`/`start()` → 403.
  - `GET /remote?k=…` → 200, `text/html`.
  - POST valid `{type:'next'}` → 204 and `onCommand` called with it; non-JSON → 400; 5000-byte body → 400; unknown type → 400; server still answers afterwards.
  - SSE: after `publish({a:1})`, a new client's first event data equals `{"a":1}`; `clientCount()` becomes 1, then 0 after the client disconnects; `onClientsChange` called with those counts.
  - after `stop()`, connecting fails (ECONNREFUSED).
- [ ] **Step 2: Run** `npm test` — Expected: FAIL, `Cannot find module '../remote'`.
- [ ] **Step 3: Implement `remote.js`** with the interfaces above. Token compare with `crypto.timingSafeEqual` on equal-length buffers. SSE: `Content-Type: text/event-stream`, `Cache-Control: no-store`, a `: ping` comment every 20 s.
- [ ] **Step 4: Run** `npm test` — Expected: all pass.
- [ ] **Step 5: Commit** `remote.js test/remote.test.js package.json` — "Phone remote: LAN server with token, SSE state and commands".

### Task 2: Electron wiring and QR code

**Files:**
- Modify: `electron-main.js`, `electron-preload.js`, `package.json` (dependency `qrcode-generator`), `remote.js` (add `qrSvg`), `test/remote.test.js`

**Interfaces:**
- Consumes: `createRemoteServer`, `lanAddress` (Task 1).
- Produces:
  - `qrSvg(text: string) -> string` in `remote.js` — SVG markup (`<svg …viewBox…>`), error-correction level M, 4-module quiet zone.
  - Preload `window.loudboxRemote`: `enable() -> Promise<{ok:true,url,qr,clients} | {ok:false,error}>`, `disable() -> Promise<void>`, `status() -> Promise<{on:boolean,url?,qr?,clients:number}>`, `publish(state) -> void`, `onCommand(cb(cmd))`, `onClients(cb(n))`.
  - IPC channels: `remote:enable`, `remote:disable`, `remote:status` (invoke), `remote:state` (page → main, send), `remote:cmd` and `remote:clients` (main → page).
  - `enable()` error text when no LAN address: "Connect this PC to Wi-Fi or a network first."

- [ ] **Step 1: Failing test** — `qrSvg('http://192.168.1.20:47171/remote?k=abc')` starts with `<svg` and contains `viewBox`.
- [ ] **Step 2: Run** `npm test` — Expected: FAIL (`qrSvg is not a function`).
- [ ] **Step 3: Install** `npm install qrcode-generator@2.0.4`; implement `qrSvg`; in `electron-main.js` create one remote server (appDir `app`, `handleApi` from `youtube.js`), add the IPC handlers, forward commands with `win.webContents.send('remote:cmd', cmd)`, call `stop()` on `before-quit`. Add the preload bridge.
- [ ] **Step 4: Run** `npm test` — Expected: pass. Run `npm start`, in DevTools console `await loudboxRemote.enable()` → `ok:true` with a `http://<lan-ip>:47171/remote?k=` URL; `await loudboxRemote.disable()`; `status()` → `on:false`.
- [ ] **Step 5: Commit** — "Phone remote: Electron bridge and offline QR code".

### Task 3: Phone remote page

**Files:**
- Create: `app/remote.html`, `app/remote.js`, `app/remote.css`

**Interfaces:**
- Consumes: Task 1 routes; state shape from Task 4: `{ song: {id,title,author}|null, playing:boolean, t:number, dur:number, volume:number, upNext: [{id,title,author}] (max 20) }`.
- Produces: nothing other tasks call.

Page (phone-first, Loudbox's colours): cover (`https://i.ytimg.com/vi/<id>/mqdefault.jpg`), title, artist; prev / play-pause / next; seek bar (sends `seek` on release, shows local ticking between events while playing); volume slider (sends `volume` on change); search box (calls `/api/search?q=…&k=…`, results list; tap = `playNow`, a ⋯ button offers "Play next" / "Add to queue"); "Next up" list. Reads the token from `location.search` (`k`), sends it as `x-loudbox-key` on POST and `?k=` on SSE/search. States: "Connecting…", connected, "Lost connection — retrying…" (EventSource error), and on 403 from any request: "This link expired. Scan the QR code again." with controls hidden. Titles inserted with `textContent` only.

- [ ] **Step 1: Build the page** as described.
- [ ] **Step 2: Verify** with the remote enabled (Task 2): open the URL in the browser pane at 375×812 — controls render, play/pause/next change the desktop player within ~1 s, search returns results, a wrong `k` shows the expired message. No console errors.
- [ ] **Step 3: Commit** — "Phone remote: phone control page".

### Task 4: Desktop panel and player bridge

**Files:**
- Modify: `app/index.html`, `app/app.js`, `app/styles.css`

**Interfaces:**
- Consumes: `window.loudboxRemote` (Task 2); existing `togglePlay`, `next`, `prev`, `setVolume`, `playQueue`, `playNext`, `addToQueue`, `meta`, `cache`, `currentId`, `player`, `playerReady`, `isPlaying`.
- Produces: state publishing in the shape listed in Task 3.

- A title-bar button "Phone remote" (desktop app only, hidden when `window.loudboxRemote` is missing) opens a panel: switch On/Off; when on: QR SVG, the URL as selectable text, "N phones connected", hint "Your phone must be on the same Wi-Fi. If Windows asks, allow Loudbox on private networks."; when enabling fails, the error text.
- Commands: `toggle/play/pause/next/prev/seek/volume` map to existing functions (`play`/`pause`/`seek` only when `playerReady`); `playNow` → put song into `cache`, `playQueue([id])`; `playNext`/`addToQueue` → put into `cache`, call the existing function.
- Publishing: `loudboxRemote.publish(state)` on song change, play/pause change, volume change, queue change, and every 1 s while playing (reuse the existing progress interval). Skip when no phone is connected.
- The remote stays off on every app start (spec: off by default).

- [ ] **Step 1: Implement** the panel, command handling and publishing.
- [ ] **Step 2: Verify** end to end: `npm start`, turn on, open the URL in the browser pane at phone size: every control works both ways (change song on PC → phone updates within ~1 s); turn off → phone shows "Lost connection" and the URL no longer answers; turn on again → old URL shows the expired message. Panel hides in the browser version (`node server.js`).
- [ ] **Step 3: Commit** — "Phone remote: desktop panel and player bridge".

### Task 5: Docs and release check

**Files:**
- Modify: `README.md` (feature bullet + short "Phone remote" section: same Wi-Fi, scan QR, firewall prompt, turning off unpairs).

- [ ] **Step 1: Update README.**
- [ ] **Step 2: Run** `npm test` — all pass; `npx electron-builder --win portable --publish never` builds and the packaged app's remote turns on (confirms `remote.js` and `qrcode-generator` are packaged).
- [ ] **Step 3: Commit** — "README: phone remote".
