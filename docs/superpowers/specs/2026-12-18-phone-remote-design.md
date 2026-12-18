# Phone remote — design

## Intent
Control Loudbox playing on the PC from a phone on the same Wi-Fi (couch / another room). Music keeps playing on the PC; the phone is only a remote. No phone app: the remote is a web page Loudbox serves.

## Goals
- Pair by scanning a QR code shown in Loudbox; no typing, no app install.
- Remote page: cover, title, artist; play/pause, previous, next; draggable progress bar; volume; live updates when the song changes on the PC.
- Search from the phone; tap a result to play it, with "Play next" and "Add to queue"; show the "Next up" list.
- Off by default. A "Phone remote" toggle turns it on; turning it off closes the network listener and unpairs every phone.

## Non-goals
- Control from outside the home network (no internet relay, no port forwarding).
- Playing audio on the phone.
- Remote in the browser version (`node server.js`); desktop app only.

## Anti-goals
- Anyone else on the network being able to control or read the player.
- Loudbox listening on the network while the remote is off.

## Constraints
- The app's server listens on 127.0.0.1 only (electron-main.js `startServer`). The remote needs a second listener on the LAN, started only while the remote is on.
- Windows Firewall will prompt once for private networks.
- Player state lives in the page (app/app.js); the main process must relay between phone and page.

## Approaches
1. **Second LAN server in the Electron main process + Server-Sent Events + POST commands (chosen).** Zero new dependencies (Node `http` only), matches the project's no-dependency style. Phone gets state via SSE, sends commands via POST; main process relays to/from the page over IPC.
2. WebSocket server (`ws` package). Two-way on one socket, but adds a dependency for no real gain at this message rate.
3. Expose the existing 127.0.0.1 server on 0.0.0.0. Simplest, but puts the whole app and the YouTube API proxy on the network even when the remote is off — conflicts with the anti-goals.

## Design (as approved)
- **Pairing secret:** random token generated when the remote is turned on; in the QR URL (`http://<lan-ip>:<port>/remote?k=<token>`). Every remote request must carry it; others get 403. Turning the remote off discards the token.
- **Remote page:** `app/remote.html` (+ its own small JS/CSS), phone-first, served only by the LAN server.
- **Endpoints on the LAN server:** `/remote` (page), `/remote/events` (SSE state stream), `/remote/cmd` (POST: play, pause, toggle, next, prev, seek, volume, playNow, playNext, addToQueue), `/api/search` and `/api/suggest` (token-checked, reusing youtube.js).
- **State pushed to phones:** current song (id, title, author, thumbnail), playing, position, duration, volume, next-up list; pushed on change plus a ~1s tick while playing.
- **Desktop UI:** a "Phone remote" button in the title bar opens a panel with the on/off switch, the QR code, the URL as text, and how many phones are connected.
- **QR code:** generated locally (bundled small QR encoder), never via an online service.

## Left to the builder
Port choice and fallback, exact panel layout, QR library choice (must be offline, small, MIT-compatible), how to pick the LAN address when the PC has several.
