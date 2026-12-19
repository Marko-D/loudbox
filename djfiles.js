// Songs from this PC for the DJ screen. The page may read only files the user picked in the
// Windows file dialog; their paths are remembered in a small allow-list file.
const fs = require('fs');
const path = require('path');

const AUDIO = ['.mp3', '.wav', '.flac', '.m4a', '.aac', '.ogg', '.opus'];
const MAX_BYTES = 100 * 1024 * 1024; // the page decodes the whole file for its waveform
const key = (p) => path.resolve(p).toLowerCase(); // Windows paths ignore case

function createLocalLibrary(storeFile) {
  let items = [];
  try { items = JSON.parse(fs.readFileSync(storeFile, 'utf8')).filter((x) => x && typeof x.path === 'string'); } catch {}
  const persist = () => { try { fs.writeFileSync(storeFile, JSON.stringify(items)); } catch {} };
  const find = (p) => items.find((x) => key(x.path) === key(p));
  const isAudio = (p) => AUDIO.includes(path.extname(p).toLowerCase());

  return {
    list: () => items.slice(),
    add(paths) {
      const added = [];
      for (const raw of paths || []) {
        if (typeof raw !== 'string' || !isAudio(raw)) continue;
        const p = path.resolve(raw);
        if (find(p)) continue;
        let st; try { st = fs.statSync(p); } catch { continue; }
        if (!st.isFile()) continue;
        const item = { path: p, name: path.basename(p, path.extname(p)), size: st.size };
        items.push(item); added.push(item);
      }
      if (added.length) persist();
      return added;
    },
    remove(p) { const before = items.length; items = items.filter((x) => key(x.path) !== key(p)); if (items.length !== before) persist(); },
    clear() { if (items.length) { items = []; persist(); } },
    async read(p) {
      const item = typeof p === 'string' && find(p);
      if (!item || !isAudio(item.path)) throw new Error('not allowed');
      let st;
      try { st = await fs.promises.stat(item.path); } catch { this.remove(item.path); throw new Error('not found'); }
      if (st.size > MAX_BYTES) throw new Error('too big');
      return fs.promises.readFile(item.path);
    },
  };
}

module.exports = { createLocalLibrary, AUDIO, MAX_BYTES };
