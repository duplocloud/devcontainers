'use strict';

// Safe edits of an agent's own config file (Codex config.toml, Antigravity
// mcp_config.json):
//
//   const snap = snapshot(file, 0o600);   // the file as it is now
//   write(snap, data);                    // replace it
//   restore(snap);                        // put back exactly what was there
//
// The file is replaced at its real path, so a symlinked config stays a
// symlink and its target is what changes. Writes go through a unique temp
// file next to it with the original mode, then a rename, so a reader never
// sees half a file. restore() writes the snapshot's bytes back unchanged, or
// removes the file when there was none.

const fs = require('node:fs');
const path = require('node:path');

// -> { file, name, existed, data: Buffer, mode }
// `file` is the real path when the file exists; `name` is the basename as
// given, used for the temp file. A missing file gets `mode` when created.
function snapshot(file, mode = 0o600) {
  const name = path.basename(file);
  if (!fs.existsSync(file)) return { file, name, existed: false, data: Buffer.alloc(0), mode };
  const real = fs.realpathSync(file);
  return { file: real, name, existed: true, data: fs.readFileSync(real), mode: fs.statSync(real).mode & 0o7777 };
}

function write(snap, data) {
  const tmp = path.join(path.dirname(snap.file), `.${snap.name}.duplo-ai.${process.pid}.${Date.now()}.tmp`);
  try {
    fs.writeFileSync(tmp, data, { mode: snap.mode, flag: 'wx' });
    fs.chmodSync(tmp, snap.mode);
    fs.renameSync(tmp, snap.file);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

function restore(snap) {
  if (snap.existed) write(snap, snap.data);
  else fs.rmSync(snap.file, { force: true });
}

module.exports = { snapshot, write, restore };
