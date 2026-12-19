const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createLocalLibrary } = require('../djfiles.js');

function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loudbox-dj-'));
  const song = path.join(dir, 'song.mp3'); fs.writeFileSync(song, 'abc');
  const other = path.join(dir, 'notes.txt'); fs.writeFileSync(other, 'x');
  return { dir, song, other, store: path.join(dir, 'dj-local.json') };
}

test('add keeps existing audio files once and remembers them', () => {
  const t = tmp();
  const lib = createLocalLibrary(t.store);
  const added = lib.add([t.song, t.song, t.other, path.join(t.dir, 'missing.mp3')]);
  assert.deepEqual(added.map((x) => x.path), [t.song]);
  assert.deepEqual(createLocalLibrary(t.store).list().map((x) => x.path), [t.song]);
  assert.equal(lib.list()[0].name, 'song');
});

test('read refuses files that were not picked', async () => {
  const t = tmp();
  const lib = createLocalLibrary(t.store);
  await assert.rejects(lib.read(t.song), /not allowed/);
  lib.add([t.song]);
  assert.equal((await lib.read(t.song)).toString(), 'abc');
});

test('read of a deleted file says not found and forgets it', async () => {
  const t = tmp();
  const lib = createLocalLibrary(t.store);
  lib.add([t.song]); fs.unlinkSync(t.song);
  await assert.rejects(lib.read(t.song), /not found/);
  assert.equal(lib.list().length, 0);
});

test('remove forgets a file', () => {
  const t = tmp();
  const lib = createLocalLibrary(t.store);
  lib.add([t.song]); lib.remove(t.song);
  assert.equal(createLocalLibrary(t.store).list().length, 0);
});

test('the size limit is 100 MB, so a decoded file fits in memory', () => {
  assert.equal(require('../djfiles.js').MAX_BYTES, 100 * 1024 * 1024);
});

test('clear forgets every file, also after a restart, and none can be read any more', async () => {
  const t = tmp();
  const second = path.join(t.dir, 'two.mp3'); fs.writeFileSync(second, 'def');
  const lib = createLocalLibrary(t.store);
  lib.add([t.song, second]);
  lib.clear();
  assert.equal(lib.list().length, 0);
  assert.equal(createLocalLibrary(t.store).list().length, 0);
  await assert.rejects(lib.read(t.song), /not allowed/);
  assert.ok(fs.existsSync(t.song)); // the files themselves stay on the PC
});
