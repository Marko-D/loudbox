# Mixing and auto mix — design

Approved by the user on 2026-12-18 (tempo source: "Deezer + listening").

## What and why
Songs blend into each other instead of stopping and starting, with a choice of mix styles. "Make a mix" builds a mix of similar songs from the radio feature, ordered by tempo in a chosen shape. Aimed at amateur mixing: sounding smooth matters more than DJ precision.

## Constraints (checked on this PC)
- Music plays in YouTube's embedded player. The app cannot read its audio and cannot line up beats.
- The player only accepts speeds in 25% steps (0.25 … 2): `setPlaybackRate(1.07)` stays at 1. No tempo nudging or beat-matching.
- Keep the player visible (200×200 or larger, see LICENSE/disclaimer work). Do not download or store audio.

## Design
- **Two YouTube players.** The next song starts before the current one ends; volumes ramp to blend them. Only one is visible at a time, the one that is most audible.
- **Mixing setting:**
  - Crossfade: adjustable 2–15 s (default 8 s)
  - Long blend: about 20 s
  - Quick mix: about 3 s
  - Fade out, fade in: short dip between songs
  - Off: the current behaviour
- **Make a mix** (on any song): about 20–30 similar songs from `/api/radio`, ordered by a shape:
  - Same tempo: close to the first song's tempo
  - Build up: slow to fast
  - Wind down: fast to slow
  - Peak: up, then down
  Songs with no known tempo are slotted in by similarity order.
- **Tempo shown** as "124 BPM" on songs where it is known, and blank otherwise.

## Where tempo comes from
1. **Deezer public API** (no key, CORS open):
   - `https://api.deezer.com/search?q=<artist title>` finds the track.
   - `https://api.deezer.com/track/<id>` gives `bpm`.
   - `bpm` is 0 for about half of tracks (4 of 8 sampled had a tempo). Treat 0 as unknown.
   - Cache the result per video id, including "unknown", so a song is looked up once.
2. **Listening** fills the gaps:
   - Electron captures the PC's sound output.
   - The main process uses `session.setDisplayMediaRequestHandler(... cb({ video: screen, audio: 'loopback' }))`.
   - The page calls `getDisplayMedia({ video: true, audio: true })` and stops the video track at once.
   - A Web Audio analyser then estimates beats per minute while a song plays (ignoring blend periods), and the result is saved per song.
   - Verified on this PC: one audio track at 48 kHz, peak level 0.41 while music played.
   - The listening only analyses the sound in memory; nothing is recorded.
   - Desktop app only. The browser version uses Deezer only.

## Left to the builder
- The exact tempo-detection method: onset energy plus autocorrelation in the 70–180 BPM range, folding half and double tempo values.
- Fade curves.
- Where the setting lives in the UI.
- Making the remote's state and the media keys follow whichever player is current.

## Branch
`mixing`, branched from `phone-remote`, because both change `app/app.js` heavily.
