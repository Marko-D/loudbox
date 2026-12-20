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
- **Mixing**: blend each song into the next with a crossfade or another mix style, and **make a mix** of similar songs ordered by tempo
- **Find lyrics**: one click searches the web for the song's lyrics
- **Mini player**: shrink the window and it becomes a compact player; pin it on top of other windows
- **Phone remote**: control Loudbox from your phone on the same Wi-Fi: play, pause, skip, volume, search and queue songs
- Shuffle, repeat, queue, media keys, keyboard shortcuts

## Mixing

Turn on **Mixing** in the Queue page and pick a style:

| Style | What it does |
| --- | --- |
| Crossfade | The next song fades in while the current one fades out (2–15 seconds, you choose) |
| Long blend | A slow 20-second blend |
| Quick mix | A fast 3-second blend |
| Fade out, fade in | The song fades out, then the next one fades in |

**Make a mix**: open a song's **⋯** menu and choose **Make a mix**. Loudbox finds about 25 similar songs and orders them by tempo:
- **Same tempo**: songs close to this one's pace
- **Build up**: slow to fast
- **Wind down**: fast to slow
- **Peak**: up, then down

**Where the tempo comes from**:
- Loudbox looks the song up by its title on Deezer's free public music catalogue.
- Deezer doesn't know many remixes. For those, the Windows app can learn a song's tempo by listening to your PC's sound for 30 seconds while the song plays. The sound is analysed as it plays and never recorded.
- Turn listening off with **Learn tempo by listening** in the Queue page.
- The queue shows each known tempo, for example "126 BPM".

Mixing blends songs; it doesn't beat-match. YouTube's player can't change a song's speed finely enough to line up beats.

## Loudbox DJ

Press **Loudbox DJ** in the menu on the left (under Queue; on narrow windows **DJ** in the bottom menu) to open two decks, A and B, with a mixer between them. Press **Esc** or **×** to go back to the normal player.

**Loading songs**: each deck's **Load a song** button opens a picker:
- **Search**: songs on YouTube
- **Library**: your saved songs
- **This PC**: music files on your computer (MP3, WAV, FLAC, M4A, AAC, OGG, Opus). Choose **Add songs from this PC…** once and Loudbox remembers them. It can open only the files you added.

**Songs from this PC** get the full DJ controls:
- the song's waveform, faint behind its deck card, and its tempo, worked out from the file
- **Tempo** slider (±8%) and **Sync**, which matches the other deck's tempo and lines up the beats
- **High / Mid / Low** EQ knobs, a volume fader and a level meter
- **Cue**: while paused, sets the cue point; while playing, jumps back to it
- drag the platter to nudge the song forwards or back

**YouTube songs** show their video on the deck and get **Play**, **Cue**, volume and the crossfader. YouTube's player only changes speed in 5% jumps and keeps its sound to itself, so it can't do fine tempo or EQ, and they have no waveform.

The **Visuals** switch next to the Visuals heading in the left column shows or hides the visuals. Loudbox remembers your choice.

**Visuals** move with the music. Pick a style under **Visuals** on the left (bars, rings, sparks, ribbons, tunnel, stars, hills or blocks), or **Change by itself** to switch every 20 to 30 seconds. The buttons on the visuals shuffle the style or show them full screen (double-click works too; Esc leaves full screen). A third button opens them in their own window, to drag onto another screen or a projector (double-click there for full screen); close that window to bring them back into the mixer. Their colour follows the crossfader. Songs from this PC are read straight from their deck. For YouTube songs the Windows app listens to the PC's sound output, analysed live and never recorded; the browser version pulses on the song's tempo instead.

The **×** in the corner of a deck's video or platter removes its song.

**Up next** (on the right) is the playlist: add songs with **Add songs…** or **Fill with similar songs** at the top of the list, or **Add to auto mix** in the picker. The fastest way to start: type a song in **Start a mix from a song** above the list and pick it. It plays right away, Up next fills with songs like it, and auto mix takes over.
- Drag a song onto deck A or B to load it there, or use its **A** / **B** buttons.
- Drag songs up and down to change the order.

**Auto mix** (on the left): switch it on and the decks take turns through Up next. If Up next is empty, it first fills it with songs like the one on the decks.
- **Transition**: Crossfade, Long blend, Quick mix, Fade out/in or Straight cut. Each button shows its fade curve: deck A's colour going out, deck B's coming in.
- **Crossfade length**: 4 to 15 seconds.
- **Order** sorts Up next by tempo: Same tempo, Build up, Wind down or Peak.
- The next song loads on the free deck a few seconds before the mix point. Two songs from this PC with close tempos are synced first, and the crossfader moves across by itself.
- A note next to the Loudbox DJ title (in the title bar) says what happens next, for example "Next blend in 0:35".
- When Up next is empty, the last song plays out and auto mix switches off.

## Phone remote

1. In Loudbox, click the **phone icon** in the title bar and turn on **Control Loudbox from your phone**.
2. Scan the QR code with your phone's camera. The remote opens in your phone's browser; nothing to install.
3. Your phone must be on the same Wi-Fi as your PC. The first time, Windows may ask whether to allow Loudbox on networks: allow it on **private networks**.
4. If your phone can't connect, Windows may be treating your Wi-Fi as a **Public** network, which blocks it. In **Settings → Network & internet → Wi-Fi**, open your network and choose **Private network**.

The music keeps playing on your PC; your phone is the remote. The remote is off every time Loudbox starts, and nothing is open to your network while it's off. Turning it off disconnects every phone, and the next time you turn it on you get a new QR code (old links stop working).

While **Loudbox DJ** is open, the phone controls the DJ: it shows the deck you hear, Play and Pause stop and resume the decks, Next blends into the next song in Up next, the volume sets the DJ's overall volume, and songs you pick on the phone go into Up next (Play now mixes into them right away).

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
