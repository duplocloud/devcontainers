'use strict';

// The per-agent state file: what duplo-ai itself installed, so a later sync
// can prune it. Shape on disk: { version: 1, marketplaces, plugins, mcp },
// each an array of identifiers (see lib/plan.js).

const fs = require('node:fs');
const path = require('node:path');

const KEYS = ['marketplaces', 'plugins', 'mcp'];

function emptyState() {
  return { marketplaces: [], plugins: [], mcp: [] };
}

function isValid(raw) {
  return raw !== null && typeof raw === 'object' && !Array.isArray(raw)
    && KEYS.every((k) => raw[k] === undefined
      || (Array.isArray(raw[k]) && raw[k].every((v) => typeof v === 'string')));
}

// readState(file) -> { state, warning }
// Missing file: owns nothing, no warning. Unreadable or corrupt: owns
// nothing, with a warning. Never throws.
function readState(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return { state: emptyState(), warning: null };
    return { state: emptyState(), warning: `state file ${file} is unreadable (${err.message}); treating it as owning nothing` };
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    raw = undefined;
  }
  if (!isValid(raw)) {
    return { state: emptyState(), warning: `state file ${file} is corrupt; treating it as owning nothing` };
  }
  const state = emptyState();
  for (const k of KEYS) state[k] = [...new Set(raw[k] || [])];
  return { state, warning: null };
}

function serialize(state) {
  const out = { version: 1 };
  for (const k of KEYS) out[k] = [...new Set(state[k] || [])].sort();
  return `${JSON.stringify(out, null, 2)}\n`;
}

// writeState(file, state): creates parent dirs and replaces the file
// atomically (temp file in the same dir, then rename). Throws on failure.
function writeState(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, serialize(state));
    fs.renameSync(tmp, file);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

function sameState(a, b) {
  return serialize(a) === serialize(b);
}

module.exports = { emptyState, readState, writeState, sameState };
