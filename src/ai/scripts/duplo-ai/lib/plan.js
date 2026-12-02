'use strict';

// Pure planning: what an agent should have (desiredFor) and what to change
// given what duplo-ai owns (state) and what the agent already has (existing).
//
// Identifiers used to compare entries (and in Existing, which adapters report
// as plain strings):
//   marketplaces  the source string, e.g. "anthropics/claude-plugins-official"
//   plugins       pluginId(ref): "<plugin>@<marketplace>" for marketplace refs,
//                 the marketplace exactly as written in the ref (a source or a
//                 name), or the source URL for { source } refs
//   mcp           the server name
// When an agent knows an entry under more than one identifier (a marketplace
// by name and by source, say), the adapter may list every alias in existing().
//
// State (what duplo-ai installed; see lib/state.js):
//   { marketplaces: string[],
//     plugins: Array<{ plugin, marketplace } | { source }>,
//     mcp: { [name]: fingerprint } }   fingerprint = mcpFingerprint(server)

const crypto = require('node:crypto');

function pluginId(ref) {
  return ref.source !== undefined ? ref.source : `${ref.plugin}@${ref.marketplace}`;
}

// The part of a PluginRef that state keeps.
function pluginKey(ref) {
  return ref.source !== undefined
    ? { source: ref.source }
    : { plugin: ref.plugin, marketplace: ref.marketplace };
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, canonical(value[k])]));
  }
  return value;
}

// sha256 of the declared server as canonical JSON. Declared servers only ever
// hold ${VAR} references, never secret values, so this is safe to store.
function mcpFingerprint(server) {
  return crypto.createHash('sha256').update(JSON.stringify(canonical(server))).digest('hex');
}

// desiredFor(agent, declarations, agentOptions) -> Desired
// Per declaration: if any plugin ref lists the agent, those plugins are
// desired and the declaration's mcp is skipped for this agent (the plugin
// carries it), unless every such ref says includesMcp: false (the plugin
// brings no MCP server for this agent), in which case the mcp servers are
// desired as well. With no ref for the agent every mcp server is desired. A plugin ref's
// marketplace is desired too, so it can be installed. On an mcp name clash
// the later declaration (by file name) wins.
function desiredFor(agent, declarations, agentOptions) {
  const options = agentOptions || {};
  const marketplaces = new Set(options.marketplaces || []);
  const plugins = new Map();
  const mcp = {};

  for (const spec of options.plugins || []) {
    const at = spec.indexOf('@');
    const ref = { agents: [agent], plugin: spec.slice(0, at), marketplace: spec.slice(at + 1) };
    plugins.set(pluginId(ref), ref);
  }

  for (const decl of declarations) {
    const refs = (decl.plugins || []).filter((ref) => ref.agents.includes(agent));
    if (refs.every((ref) => ref.includesMcp === false)) Object.assign(mcp, decl.mcp || {});
    for (const ref of refs) {
      if (ref.marketplace !== undefined) marketplaces.add(ref.marketplace);
      if (!plugins.has(pluginId(ref))) plugins.set(pluginId(ref), ref);
    }
  }

  return { marketplaces: [...marketplaces], plugins: [...plugins.values()], mcp };
}

function setOf(list) {
  return new Set(list || []);
}

// diff(desired, state, existing) -> { add: Desired, remove: Owned }
//   Owned = { marketplaces: string[],
//             plugins: Array<{ id, plugin, marketplace } | { id, source }>,
//             mcp: string[] }
// add: desired entries the agent does not have yet. Never anything in
// existing, except an owned mcp server whose declared config changed: that
// one is in both remove.mcp and add.mcp (remove first, then add).
// remove: entries duplo-ai owns that are no longer desired. Never anything
// outside state.
function diff(desired, state, existing) {
  const have = {
    marketplaces: setOf(existing && existing.marketplaces),
    plugins: setOf(existing && existing.plugins),
    mcp: setOf(existing && existing.mcp),
  };
  const owned = state || {};
  const ownedMcp = owned.mcp || {};
  const wantMarketplaces = setOf(desired.marketplaces);
  const wantPlugins = setOf(desired.plugins.map(pluginId));

  const changed = Object.keys(desired.mcp).filter((name) => have.mcp.has(name)
    && Object.prototype.hasOwnProperty.call(ownedMcp, name)
    && ownedMcp[name] !== mcpFingerprint(desired.mcp[name]));

  const add = {
    marketplaces: desired.marketplaces.filter((src) => !have.marketplaces.has(src)),
    plugins: desired.plugins.filter((ref) => !have.plugins.has(pluginId(ref))),
    mcp: Object.fromEntries(Object.entries(desired.mcp)
      .filter(([name]) => !have.mcp.has(name) || changed.includes(name))),
  };
  const remove = {
    marketplaces: (owned.marketplaces || []).filter((src) => !wantMarketplaces.has(src)),
    plugins: (owned.plugins || [])
      .filter((key) => !wantPlugins.has(pluginId(key)))
      .map((key) => ({ id: pluginId(key), ...key })),
    mcp: [
      ...Object.keys(ownedMcp).filter((name) => !Object.prototype.hasOwnProperty.call(desired.mcp, name)),
      ...changed,
    ],
  };
  return { add, remove };
}

module.exports = { desiredFor, diff, pluginId, pluginKey, mcpFingerprint };
