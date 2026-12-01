'use strict';

// sync(agent, { adapter, declDir, agentOptionsFile }) -> { changed, failed, lines }
//
// Brings one agent in line with the declarations and its agent options.
// Adapter methods are synchronous and return { ok, message }; a throw counts
// as a failure. Only successful operations change the state file.

const { loadDeclarations, loadAgentOptions } = require('./declarations');
const { desiredFor, diff, pluginId, pluginKey, mcpFingerprint } = require('./plan');
const { readState, writeState, sameState } = require('./state');

function strings(value) {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value !== null && typeof value === 'object') return Object.values(value).flatMap(strings);
  return [];
}

// True when any string in the server (url, command, args, headers, env)
// holds a ${VAR} reference.
function referencesEnv(server) {
  return strings(server).some((v) => v.includes('${'));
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

const ADD = { done: 'added', todo: 'add' };
const INSTALL = { done: 'installed', todo: 'install' };
const REMOVE = { done: 'removed', todo: 'remove' };

function sync(agent, { adapter, declDir, agentOptionsFile }) {
  const report = { changed: 0, failed: 0, lines: [] };
  const say = (line) => report.lines.push(`${agent}: ${line}`);
  const fail = (line) => {
    report.failed++;
    say(line);
  };

  const { declarations, errors } = loadDeclarations(declDir);
  const loaded = loadAgentOptions(agentOptionsFile);
  const loadErrors = [...errors, ...loaded.errors];
  for (const error of loadErrors) fail(`invalid ${error}`);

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
    plugins: new Map(state.plugins.map((key) => [pluginId(key), key])),
    mcp: { ...state.mcp },
  };

  function run(verb, what, fn, onOk) {
    const result = attempt(fn);
    if (result.ok && verb === REMOVE && /^kept:/.test(result.message || '')) {
      // The adapter declined to remove it (a user plugin still uses it), so it
      // stays registered and duplo-ai just stops owning it.
      onOk();
      say(`kept ${what} (${result.message.replace(/^kept:\s*/, '')}); released ownership`);
    } else if (result.ok) {
      report.changed++;
      onOk();
      say(`${verb.done} ${what}${result.message ? ` (${result.message})` : ''}`);
    } else {
      fail(`failed to ${verb.todo} ${what}: ${result.message || 'unknown error'}`);
    }
    return result.ok;
  }

  // With any invalid input we cannot tell "no longer declared" from "failed
  // to load", so nothing is removed this run. Adds still happen.
  const pruning = loadErrors.length === 0;
  if (!pruning) say(`not pruning: invalid input (${loadErrors.length} error${loadErrors.length === 1 ? '' : 's'} above)`);

  // Removals first, so a changed mcp server (in both remove and add) is
  // removed before it is added back.
  const removedMcp = new Set();
  if (pruning) {
    for (const ref of remove.plugins) {
      run(REMOVE, `plugin ${ref.id}`, () => adapter.removePlugin(ref), () => owned.plugins.delete(ref.id));
    }
    for (const name of remove.mcp) {
      run(REMOVE, `mcp ${name}`, () => adapter.removeMcp(name), () => {
        delete owned.mcp[name];
        removedMcp.add(name);
      });
    }
  }

  for (const src of add.marketplaces) {
    run(ADD, `marketplace ${src}`, () => adapter.addMarketplace(src), () => owned.marketplaces.add(src));
  }
  for (const ref of add.plugins) {
    const id = pluginId(ref);
    run(INSTALL, `plugin ${id}`, () => adapter.installPlugin(ref), () => owned.plugins.set(id, pluginKey(ref)));
  }
  for (const [name, server] of Object.entries(add.mcp)) {
    // A changed server whose removal was skipped or failed keeps its old
    // fingerprint and is retried on the next sync.
    if (remove.mcp.includes(name) && !removedMcp.has(name)) continue;
    run(ADD, `mcp ${name}`, () => adapter.addMcp(name, server), () => {
      owned.mcp[name] = mcpFingerprint(server);
    });
  }

  // removeMarketplace is optional. Without it a stale marketplace stays
  // registered and stays owned, so a later adapter can still prune it.
  if (pruning && typeof adapter.removeMarketplace === 'function') {
    for (const src of remove.marketplaces) {
      run(REMOVE, `marketplace ${src}`, () => adapter.removeMarketplace(src), () => owned.marketplaces.delete(src));
    }
  }

  const next = {
    marketplaces: [...owned.marketplaces],
    plugins: [...owned.plugins.values()],
    mcp: owned.mcp,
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
