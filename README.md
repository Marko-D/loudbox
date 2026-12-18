# Loudbox

A desktop music player for Windows that plays YouTube videos as songs.

## Download

Open the [latest release](../../releases/latest) and pick one file:

- **Loudbox-Setup-x.y.z.exe**: the installer (recommended). Run it and follow the steps.
- **Loudbox-Portable-x.y.z.exe**: a single file that runs without installing.

To update, run the new installer over your existing install. Your library, playlists and history are kept.

Windows will show *"Windows protected your PC"* because the app isn't code-signed. Click **More info → Run anyway**.

Prefer the browser? Run it from source (see below) with `node server.js`.

## Features

- **Search** songs and artists, with suggestions as you type (no API key needed)
- **Library and playlists**: save songs, build playlists, import whole YouTube playlists by link
- **Radio**: start a radio from any song for an endless queue of similar music
- **Find lyrics**: one click searches the web for the song's lyrics
- **Mini player**: shrink the window and it becomes a compact player; pin it on top of other windows
- **Phone remote**: control Loudbox from your phone on the same Wi-Fi: play, pause, skip, volume, search and queue songs
- Shuffle, repeat, queue, media keys, keyboard shortcuts

## Phone remote

1. In Loudbox, click the **phone icon** in the title bar and turn on **Control Loudbox from your phone**.
2. Scan the QR code with your phone's camera. The remote opens in your phone's browser; nothing to install.
3. Your phone must be on the same Wi-Fi as your PC. The first time, Windows may ask whether to allow Loudbox on networks: allow it on **private networks**.
4. If your phone can't connect, Windows may be treating your Wi-Fi as a **Public** network, which blocks it. In **Settings → Network & internet → Wi-Fi**, open your network and choose **Private network**.

The music keeps playing on your PC; your phone is the remote. The remote is off every time Loudbox starts, and nothing is open to your network while it's off. Turning it off disconnects every phone, and the next time you turn it on you get a new QR code (old links stop working).

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| Space | Play / pause |
| Shift + ← / → | Previous / next song |
| ← / → | Back / forward 10 seconds |
| ↑ / ↓ | Volume |
| Ctrl + K or / | Search |
| S / R | Shuffle / repeat |
| L | Find lyrics on the web |
| P | Pin on top |
| M | Mute |

## Notes

- Your library lives on your own computer. Nothing is uploaded anywhere.
- Some videos can't be played outside YouTube because their owners disabled embedding; Loudbox skips them.
- Songs play in YouTube's own embedded player, which stays visible while a song plays. Loudbox doesn't download songs or show lyrics.
- Search and radio read public YouTube pages. If YouTube changes its pages, these may stop working until Loudbox is updated.

## Build from source

Requires [Node.js](https://nodejs.org) 20 or newer.

```powershell
npm install
npm run dist
```

The installer and portable `.exe` are written to `dist/`. Keep the project in a short folder path (under ~100 characters), because the installer tool fails on very long paths.

To run it in a browser instead of as an app: `node server.js`, then open http://localhost:4517.

### Making a release

Releases are built on GitHub, not locally. Bump `version` in `package.json`, create a draft release for the new tag (for example `v1.3.0`), then push the tag. The **Release** workflow builds both `.exe` files and attaches them to the draft. Publish the draft once they appear.

## Disclaimer

Loudbox is an independent project. It is not affiliated with, endorsed by or sponsored by YouTube or Google. YouTube is a trademark of Google LLC. All songs and videos belong to their owners and are played through YouTube's embedded player.

## License

[MIT](LICENSE)
