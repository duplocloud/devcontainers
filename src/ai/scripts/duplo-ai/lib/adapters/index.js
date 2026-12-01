'use strict';

// Agent adapter registry. Each agent feature's adapter lives next to this file
// (claude.js, codex.js, antigravity.js) and registers itself here:
//
//   register(require('./claude'));
//
// Adapter interface (all methods synchronous):
//   name: 'claude' | 'codex' | 'antigravity'
//   expandsEnv: boolean        can the agent's config expand ${VAR} itself?
//   available(): boolean       is the agent CLI usable right now?
//   stateFile(): string        duplocloud-ai-state.json next to the agent config dir
//   existing(): { marketplaces: string[], plugins: string[], mcp: string[] }
//                              identifiers as described in lib/plan.js
//   addMarketplace(src), installPlugin(ref), removePlugin(ref),
//   addMcp(name, server), removeMcp(name)  -> { ok: boolean, message: string }
//   removeMarketplace(src)     optional, same return shape
//
// installPlugin gets a declaration PluginRef. removePlugin gets the ref parsed
// back from its state identifier: { id, plugin, marketplace } or { id, source }.
// Removing something that is already gone should return ok: true.

const adapters = {};

function register(adapter) {
  adapters[adapter.name] = adapter;
  return adapter;
}

function get(name) {
  return Object.prototype.hasOwnProperty.call(adapters, name) ? adapters[name] : undefined;
}

function list() {
  return Object.values(adapters);
}

module.exports = { adapters, register, get, list };
