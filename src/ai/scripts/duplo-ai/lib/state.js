'use strict';

// The per-agent state file: what duplo-ai itself installed, so a later sync
// can prune it or re-apply a changed MCP server. On disk:
//
//   {
//     "version": 1,
//     "marketplaces": ["anthropics/claude-plugins-official"],
//     "plugins": [
//       { "plugin": "atlassian", "marketplace": "anthropics/claude-plugins-official" },
//       { "source": "https://github.com/atlassian/atlassian-mcp-server" }
//     ],
//     "mcp": { "github": "<sha256 of the declared server>" }
//   }
//
// It holds identifiers and fingerprints only, never server config or values.

const fs = require('node:fs');
const path = require('node:path');

const { pluginId, pluginKey } = require('./plan');

function emptyState() {
  return { marketplaces: [], plugins: [], mcp: {} };
}

function isNonEmptyString(v) {
  return typeof v === 'string' && v.length > 0;
}

function isPluginKey(k) {
  if (k === null || typeof k !== 'object' || Array.isArray(k)) return false;
  if (k.source !== undefined) return isNonEmptyString(k.source) && k.plugin === undefined && k.marketplace === undefined;
  return isNonEmptyString(k.plugin) && isNonEmptyString(k.marketplace);
}

function isValid(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return false;
  if (raw.version !== 1) return false;
  if (raw.marketplaces !== undefined
    && !(Array.isArray(raw.marketplaces) && raw.marketplaces.every(isNonEmptyString))) return false;
  if (raw.plugins !== undefined && !(Array.isArray(raw.plugins) && raw.plugins.every(isPluginKey))) return false;
  if (raw.mcp !== undefined) {
    if (raw.mcp === null || typeof raw.mcp !== 'object' || Array.isArray(raw.mcp)) return false;
    if (!Object.values(raw.mcp).every(isNonEmptyString)) return false;
  }
  return true;
}

// Canonical form: unique, sorted, plugin keys reduced to their fields.
function normalize(state) {
  const plugins = new Map();
  for (const key of state.plugins || []) plugins.set(pluginId(key), pluginKey(key));
  const mcp = state.mcp || {};
  return {
    version: 1,
    marketplaces: [...new Set(state.marketplaces || [])].sort(),
    plugins: [...plugins.keys()].sort().map((id) => plugins.get(id)),
    mcp: Object.fromEntries(Object.keys(mcp).sort().map((name) => [name, mcp[name]])),
  };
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
  } catch {
    raw = undefined;
  }
  if (!isValid(raw)) {
    return { state: emptyState(), warning: `state file ${file} is corrupt; treating it as owning nothing` };
  }
  const { marketplaces, plugins, mcp } = normalize(raw);
  return { state: { marketplaces, plugins, mcp }, warning: null };
}

function serialize(state) {
  return `${JSON.stringify(normalize(state), null, 2)}\n`;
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
