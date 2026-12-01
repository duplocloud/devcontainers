'use strict';

// Pure planning: what an agent should have (desiredFor) and what to change
// given what duplo-ai owns (state) and what the agent already has (existing).
//
// Identifiers. State and Existing hold plain strings:
//   marketplaces  the source string, e.g. "anthropics/claude-plugins-official"
//   plugins       "<plugin>@<marketplace>" for marketplace refs, exactly as
//                 written in the ref (the marketplace may be a source or a
//                 name), or the source URL for { source } refs
//   mcp           the server name
// Adapters must report Existing with the same identifiers. When an agent
// knows an entry under more than one identifier (a marketplace by name and by
// source, say), the adapter may list every alias.

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
// scp-like git source, e.g. git@github.com:owner/repo.git (but not name@https://...)
const SCP = /^[^@\s/:]+@[^@\s/:]+:(?!\/\/)/;

function pluginId(ref) {
  return ref.source !== undefined ? ref.source : `${ref.plugin}@${ref.marketplace}`;
}

// Inverse of pluginId: { id, plugin, marketplace } or { id, source }.
function parsePluginId(id) {
  const at = id.indexOf('@');
  if (at <= 0 || SCHEME.test(id) || SCP.test(id)) return { id, source: id };
  return { id, plugin: id.slice(0, at), marketplace: id.slice(at + 1) };
}

// desiredFor(agent, declarations, agentOptions) -> Desired
// Per declaration: if any plugin ref lists the agent, those plugins are
// desired and the declaration's mcp is skipped for this agent (the plugin
// carries it). Otherwise every mcp server is desired. A plugin ref's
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
    if (refs.length === 0) {
      Object.assign(mcp, decl.mcp || {});
      continue;
    }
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
// add: desired entries the agent does not have yet (never anything in existing).
// remove: entries duplo-ai owns that are no longer desired (never anything
// outside state).
function diff(desired, state, existing) {
  const have = {
    marketplaces: setOf(existing && existing.marketplaces),
    plugins: setOf(existing && existing.plugins),
    mcp: setOf(existing && existing.mcp),
  };
  const want = {
    marketplaces: setOf(desired.marketplaces),
    plugins: setOf(desired.plugins.map(pluginId)),
    mcp: setOf(Object.keys(desired.mcp)),
  };
  const owned = state || {};

  const add = {
    marketplaces: desired.marketplaces.filter((src) => !have.marketplaces.has(src)),
    plugins: desired.plugins.filter((ref) => !have.plugins.has(pluginId(ref))),
    mcp: Object.fromEntries(Object.entries(desired.mcp).filter(([name]) => !have.mcp.has(name))),
  };
  const remove = {
    marketplaces: (owned.marketplaces || []).filter((src) => !want.marketplaces.has(src)),
    plugins: (owned.plugins || []).filter((id) => !want.plugins.has(id)),
    mcp: (owned.mcp || []).filter((name) => !want.mcp.has(name)),
  };
  return { add, remove };
}

module.exports = { desiredFor, diff, pluginId, parsePluginId };
