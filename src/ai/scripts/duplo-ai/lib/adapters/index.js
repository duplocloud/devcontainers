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
// installPlugin gets a declaration PluginRef. removePlugin gets the owned
// entry from state plus its identifier: { id, plugin, marketplace } or
// { id, source }. Removing something that is already gone should return
// ok: true. A changed mcp server duplo-ai owns is re-applied as removeMcp
// then addMcp.
//
// removeMarketplace: pruning a marketplace duplo-ai added can break plugins
// the user installed from it by hand. Before removing, check whether any
// installed plugin other than ones duplo-ai is removing still comes from that
// marketplace; if so, leave it registered and return
// { ok: true, message: 'kept: still used by <plugin>' }. duplo-ai then drops
// ownership of it (it is never removed later) and reports it as kept.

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

register(require('./claude'));
