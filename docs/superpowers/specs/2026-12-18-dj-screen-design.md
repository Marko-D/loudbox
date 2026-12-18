# DJ screen — design

Approved by the user on 2026-12-18 ("sounds right, run with it"). Builds on the mixing work (`mixing` branch).

## What and why
A **DJ** button opens a two-deck mixing screen, in the spirit of DJ apps. It has decks A and B, a mixer, a crossfader, waveforms, and the earlier presets:
- mix styles: Crossfade, Long blend, Quick mix, Fade out/fade in
- mix shapes: Same tempo, Build up, Wind down, Peak

Songs can come from YouTube (search and library) or from audio files on this PC. The audience is amateur DJs. Fun and smooth matter more than pro features.

## Two kinds of deck
- **PC songs** play through Web Audio and get everything:
  - accurate BPM and beat grid from the decoded audio
  - pitch fader ±8% (tape-style: tempo and pitch move together, like vinyl)
  - SYNC: match the other deck's tempo and line up the beat
  - HI/MID/LO EQ
  - level meter
  - scrolling waveform with beat lines, and an overview strip
- **YouTube songs** play in an embedded YouTube player shown on the deck, in place of the platter: at least 200×200, always visible while loaded.
  - Available: play/pause, cue, volume and crossfader.
  - Disabled: pitch, EQ and sync, because the player can't do them.
  - BPM comes from the tempo cache (Deezer or listening) when known.

## Layout (Loudbox colours, original design — not a copy of any DJ app's look or logo)
- **Top:** two scrolling waveforms (A above B) with a centre playhead, plus a title / BPM / time-left line per deck with an overview strip.
- **Left and right decks:**
  - a platter (spins while playing; drag to nudge) or the video
  - a pitch fader with a ±% readout
  - BPM
  - Load button
- **Middle mixer:**
  - per-deck volume fader
  - HI/MID/LO knobs (drag up/down; double-click resets)
  - level meters
- **Bottom row:**
  - SYNC, PLAY, CUE for each deck
  - the crossfader in the centre
- **Auto mix bar:**
  - on/off switch
  - mix style select
  - shape select
  - "Fill with similar songs" button
  - "Up next" count
- **Closing:** a close button, or Esc, returns to the normal player. Opening the DJ screen pauses the normal player; closing it stops the decks.

## Loading songs
- Each deck's **Load** button opens a picker with three tabs:
  - **Search:** YouTube
  - **Library:** saved songs
  - **This PC:** remembered local files, plus "Add files…"
- Each item offers **Load to A**, **Load to B** and **Add to auto mix**.
- **Remembered files:**
  - Desktop app: files are chosen in a Windows file dialog in the main process.
  - Their paths are remembered in an allow-list (userData `dj-local.json`).
  - The page can read only files on that list.
  - Formats: mp3, wav, flac, m4a, aac, ogg, opus; at most 300 MB each.
- **Browser version:** a file input; files last for the session only.

## Auto mix
When on, the decks take turns through the "Up next" list.
1. Before the playing song's mix point, the next song loads on the idle deck.
2. If both are PC songs with known BPM within ±8%, the next song is synced.
3. The transition then runs with the chosen style.
4. The crossfader handle glides to the new side.

Other rules:
- "Fill with similar songs" adds similar YouTube songs (radio of the current song), ordered by the chosen shape.
- The shape select also re-orders the current Up next list.

## Not included
Recording, loops, FX, stems, hot cues, headphone cueing, video/audio tabs.

## Left to the builder
- EQ frequencies: low shelf 250 Hz, peak 1 kHz, high shelf 4 kHz.
- EQ range: knob +12 dB up, −26 dB (near kill) down.
- Waveform resolution.
- Exact styling.
