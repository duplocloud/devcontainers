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
//   resolvePlugin(ref)         optional: string | null, the id the agent knows
//                              the installed plugin by (for Claude
//                              "atlassian@claude-plugins-official"), or null
//                              when it cannot be resolved or is not installed.
//                              May throw when the agent cannot be read.
//
// An add/install result may carry owned: false ({ ok: true, owned: false }) when
// the agent reported the entry was already there; duplo-ai then does not record
// ownership, so it is never pruned.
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
//
// resolvePlugin: one plugin can be desired under two identifiers, for example
// "atlassian@claude-plugins-official" from agent options and
// "atlassian@anthropics/claude-plugins-official" from a declaration. Before
// removing an owned plugin, duplo-ai resolves it and every desired ref; when
// it resolves to the same non-null id as a desired ref it is not removed,
// ownership moves from that identifier to the desired one, and duplo-ai
// reports "kept plugin <id> (still desired as <other>)". A throw fails that removal
// and keeps ownership. Adapters without resolvePlugin always remove.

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
register(require('./codex'));
register(require('./antigravity'));
