'use strict';

// sync(agent, { adapter, declDir, agentOptionsFile }) -> { changed, failed, lines }
//
// Brings one agent in line with the declarations and its agent options.
// Adapter methods are synchronous and return { ok, message }; a throw counts
// as a failure. Only successful operations change the state file.

const { loadDeclarations, loadAgentOptions } = require('./declarations');
const { desiredFor, diff, pluginId, parsePluginId } = require('./plan');
const { readState, writeState, sameState } = require('./state');

// True when any header or stdio env value holds a ${VAR} reference.
function referencesEnv(server) {
  const values = [...Object.values(server.headers || {}), ...Object.values(server.env || {})];
  return values.some((v) => v.includes('${'));
}

function attempt(fn) {
  try {
    const result = fn();
    if (result && typeof result.ok === 'boolean') return result;
    return { ok: false, message: 'adapter returned no result' };
  } catch (err) {
    return { ok: false, message: err.message };
  }
}

function sync(agent, { adapter, declDir, agentOptionsFile }) {
  const report = { changed: 0, failed: 0, lines: [] };
  const say = (line) => report.lines.push(`${agent}: ${line}`);
  const fail = (line) => {
    report.failed++;
    say(line);
  };

  const { declarations, errors } = loadDeclarations(declDir);
  const loaded = loadAgentOptions(agentOptionsFile);
  for (const error of [...errors, ...loaded.errors]) fail(`invalid ${error}`);

  const desired = desiredFor(agent, declarations, loaded.options);
  if (!adapter.expandsEnv) {
    for (const [name, server] of Object.entries(desired.mcp)) {
      if (!referencesEnv(server)) continue;
      delete desired.mcp[name];
      say(`skipped mcp ${name}: it references an environment variable (\${...}) and ${agent} cannot expand them, so it is not written`);
    }
  }

  if (!attempt(() => ({ ok: adapter.available() === true })).ok) {
    const why = `${agent} is not available`;
    say(`${why}; nothing synced`);
    for (const src of desired.marketplaces) fail(`failed to add marketplace ${src}: ${why}`);
    for (const ref of desired.plugins) fail(`failed to install plugin ${pluginId(ref)}: ${why}`);
    for (const name of Object.keys(desired.mcp)) fail(`failed to add mcp ${name}: ${why}`);
    return report;
  }

  const stateFile = adapter.stateFile();
  const { state, warning } = readState(stateFile);
  if (warning) say(`warning: ${warning}`);

  let existing;
  try {
    existing = adapter.existing();
  } catch (err) {
    fail(`cannot read existing ${agent} config: ${err.message}`);
    return report;
  }

  const { add, remove } = diff(desired, state, existing);
  const owned = {
    marketplaces: new Set(state.marketplaces),
    plugins: new Set(state.plugins),
    mcp: new Set(state.mcp),
  };

  function run(verb, what, fn, onOk) {
    const result = attempt(fn);
    if (result.ok) {
      report.changed++;
      onOk();
      say(`${verb.done} ${what}${result.message ? ` (${result.message})` : ''}`);
    } else {
      fail(`failed to ${verb.todo} ${what}: ${result.message || 'unknown error'}`);
    }
  }
  const ADD = { done: 'added', todo: 'add' };
  const INSTALL = { done: 'installed', todo: 'install' };
  const REMOVE = { done: 'removed', todo: 'remove' };

  for (const src of add.marketplaces) {
    run(ADD, `marketplace ${src}`, () => adapter.addMarketplace(src), () => owned.marketplaces.add(src));
  }
  for (const ref of add.plugins) {
    const id = pluginId(ref);
    run(INSTALL, `plugin ${id}`, () => adapter.installPlugin(ref), () => owned.plugins.add(id));
  }
  for (const [name, server] of Object.entries(add.mcp)) {
    run(ADD, `mcp ${name}`, () => adapter.addMcp(name, server), () => owned.mcp.add(name));
  }
  for (const id of remove.plugins) {
    run(REMOVE, `plugin ${id}`, () => adapter.removePlugin(parsePluginId(id)), () => owned.plugins.delete(id));
  }
  for (const name of remove.mcp) {
    run(REMOVE, `mcp ${name}`, () => adapter.removeMcp(name), () => owned.mcp.delete(name));
  }
  // removeMarketplace is optional. Without it a stale marketplace stays
  // registered and stays owned, so a later adapter can still prune it.
  if (typeof adapter.removeMarketplace === 'function') {
    for (const src of remove.marketplaces) {
      run(REMOVE, `marketplace ${src}`, () => adapter.removeMarketplace(src), () => owned.marketplaces.delete(src));
    }
  }

  const next = {
    marketplaces: [...owned.marketplaces],
    plugins: [...owned.plugins],
    mcp: [...owned.mcp],
  };
  if (warning || !sameState(next, state)) {
    try {
      writeState(stateFile, next);
    } catch (err) {
      fail(`cannot write state file ${stateFile}: ${err.message}`);
    }
  }

  if (report.lines.length === 0) say('up to date');
  return report;
}

module.exports = { sync, referencesEnv };
