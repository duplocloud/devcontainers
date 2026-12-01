'use strict';

// Antigravity adapter: drives the Antigravity CLI `agy` (verified against
// agy 1.5.21) and edits its global MCP config.
//
//   existing()          agy plugin list --json        [{ name, source, path, ... }]
//                       ~/.gemini/config/mcp_config.json   { mcpServers: {...} }
//   installPlugin       { source }: agy plugin validate <url> --json  (for its name)
//                                   agy plugin install <url>
//                       { plugin, marketplace }: agy plugin install <plugin>@<marketplace>
//   removePlugin        agy plugin uninstall <name>
//   resolvePlugin       (list only) the installed plugin's name
//   addMcp / removeMcp  edit mcpServers.<name> in ~/.gemini/config/mcp_config.json
//   addMarketplace      not supported: agy only knows its built-in marketplaces
//
// Plugins. `agy plugin list --json` reports a plugin installed from a URL with
// source "antigravity", not the URL; the clone keeps its git remote in
// <path>/.git/config, so that origin is how a { source } ref is recognised.
// Marketplace installs report the marketplace name as source and are known as
// "<name>@<marketplace>". agy has no command to add a marketplace: it installs
// from antigravity-plugins-official and antigravity-plugins-partners (both need
// an `agy` sign-in), so those two are reported as present and any other
// marketplace fails with a message and is never owned.
//
// agy's quirks this guards against:
//   - `plugin install <url>` silently replaces a plugin of the same name, so
//     the URL is validated first (which fetches it read-only and names it) and
//     a same-named plugin from anywhere else is left alone with a failure.
//   - `plugin uninstall <anything>` prints "Uninstalled" and exits 0, so
//     removals uninstall only a name taken from the list, then check the list.
//   - `plugin uninstall --help` uninstalls a plugin called "--help": values
//     starting with "-" are refused.
//
// MCP. `agy mcp add` also exists, but it silently overwrites a server of the
// same name; editing the file keeps every other key and server as it is. The
// entry has the shape `agy mcp add` writes and the docs describe: serverUrl
// (and literal headers) for http, command/args/env for stdio. Antigravity does
// not expand ${VAR} in mcp_config.json, so expandsEnv is false and duplo-ai
// skips such servers before they reach this adapter (addMcp refuses them too).
// A file that is not plain JSON with an object mcpServers (agy also accepts
// comments) is an error and is never rewritten.
//
// List output or config that is not the expected shape is an error, never
// "nothing installed": reading it as empty would make duplo-ai install over,
// and then own, what the user already has.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const safeFile = require('../safe-file');

const QUICK = 30 * 1000;
// Validating or installing a plugin clones a git repo.
const SLOW = 10 * 60 * 1000;

const MARKETPLACES = ['antigravity-plugins-official', 'antigravity-plugins-partners'];

function run(args, timeout = SLOW) {
  const result = spawnSync('agy', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout,
    maxBuffer: 16 * 1024 * 1024,
  });
  const output = `${result.stdout || ''}\n${result.stderr || ''}`.trim();
  if (result.error) {
    const why = result.error.code === 'ETIMEDOUT' ? `timed out after ${timeout / 1000}s` : result.error.message;
    return { ok: false, status: null, stdout: '', output: `agy ${args.join(' ')}: ${why}` };
  }
  return { ok: result.status === 0, status: result.status, stdout: result.stdout || '', output };
}

// The last non-empty line of the CLI's output, where agy puts its error
// (stripped of its "Error: " prefix).
function summary(res) {
  const lines = res.output.split('\n').map((l) => l.trim()).filter(Boolean);
  const last = lines.length ? lines[lines.length - 1] : '';
  return last.replace(/^Error:\s*/, '') || `exit status ${res.status}`;
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Values become CLI arguments; a leading "-" would be read as an option.
function dashed(...values) {
  const bad = values.find((v) => typeof v === 'string' && v.startsWith('-'));
  return bad === undefined ? null : { ok: false, message: `${JSON.stringify(bad)} must not start with "-"` };
}

// Runs fn, turning a throw (an unreadable list, say) into a failed result.
function guard(fn) {
  try {
    return fn();
  } catch (err) {
    return { ok: false, message: err.message };
  }
}

// ---- plugins ----

// The URL a git clone was made from: [remote "origin"] url in .git/config.
function gitOrigin(dir) {
  let text;
  try {
    text = fs.readFileSync(path.join(dir, '.git', 'config'), 'utf8');
  } catch {
    return null;
  }
  let inOrigin = false;
  for (const line of text.split('\n')) {
    const section = /^\s*\[([^\]]*)\]\s*$/.exec(line);
    if (section) {
      inOrigin = /^remote\s+"origin"$/.test(section[1].trim());
      continue;
    }
    const url = inOrigin && /^\s*url\s*=\s*(\S.*?)\s*$/.exec(line);
    if (url) return url[1];
  }
  return null;
}

// One form for comparing repository URLs: no ".git", no trailing "/", and
// the scheme and host in lower case.
function repoKey(url) {
  const bare = url.trim().replace(/\/+$/, '').replace(/\.git$/, '');
  return bare.replace(/^([a-z][a-z0-9+.-]*:\/\/[^/]+)/i, (m) => m.toLowerCase());
}

// [{ name, source, path, origin }] from `agy plugin list --json`. Anything
// other than an array of objects with string name, source and path throws.
function plugins() {
  const command = 'agy plugin list --json';
  const res = run(['plugin', 'list', '--json'], QUICK);
  if (!res.ok) throw new Error(`${command} failed: ${summary(res)}`);
  let parsed;
  try {
    parsed = JSON.parse(res.stdout);
  } catch (err) {
    throw new Error(`${command} printed invalid JSON: ${err.message}`);
  }
  if (!Array.isArray(parsed)) throw new Error(`${command} output is not the expected JSON array`);
  return parsed.map((entry) => {
    if (!isObject(entry) || ['name', 'source', 'path'].some((key) => typeof entry[key] !== 'string')) {
      throw new Error(`${command} output has an entry without string "name", "source", "path"`);
    }
    return { name: entry.name, source: entry.source, path: entry.path, origin: gitOrigin(entry.path) };
  });
}

function bySource(installed, source) {
  const key = repoKey(source);
  return installed.filter((p) => p.origin && repoKey(p.origin) === key);
}

function byMarketplace(installed, ref) {
  return installed.filter((p) => p.name === ref.plugin && p.source === ref.marketplace);
}

function located(ref, installed) {
  return ref.source !== undefined ? bySource(installed, ref.source) : byMarketplace(installed, ref);
}

function names(entries) {
  return [...new Set(entries.map((p) => p.name))];
}

// The name `agy plugin validate` gives a plugin URL, without installing it.
function validatedName(source) {
  const res = run(['plugin', 'validate', source, '--json']);
  let report = null;
  try {
    report = JSON.parse(res.stdout);
  } catch {
    // reported below
  }
  if (isObject(report) && typeof report.name === 'string' && report.name) return { name: report.name };
  const finding = isObject(report) && Array.isArray(report.findings)
    ? report.findings.find((f) => isObject(f) && f.severity === 'error' && typeof f.message === 'string')
    : null;
  const why = finding ? finding.message.split('\n')[0] : summary(res);
  return { error: `agy cannot read a plugin at ${source}: ${why}` };
}

function uninstall(name, stillThere) {
  const refused = dashed(name);
  if (refused) return refused;
  const res = run(['plugin', 'uninstall', name], QUICK);
  if (!res.ok) return { ok: false, message: summary(res) };
  // agy says "Uninstalled" for any name, so check that it is gone.
  if (stillThere(plugins())) return { ok: false, message: `agy still lists plugin ${name} after uninstalling it` };
  return { ok: true, message: '' };
}

function installSource(ref) {
  if (!/^https:\/\/[^/\s]+\/\S+$/i.test(ref.source)) {
    return { ok: false, message: `Antigravity plugin sources must be https:// repository URLs, not ${JSON.stringify(ref.source)}` };
  }
  const before = plugins();
  const have = names(bySource(before, ref.source));
  if (have.length) return { ok: true, owned: false, message: `already installed as ${have.join(', ')}` };

  const validated = validatedName(ref.source);
  if (validated.error) return { ok: false, message: validated.error };
  const name = validated.name;
  const clash = before.find((p) => p.name === name);
  if (clash) {
    const from = clash.origin || clash.source;
    return { ok: false, message: `a plugin named ${name} is already installed (from ${from}); not replacing it` };
  }

  const res = run(['plugin', 'install', ref.source]);
  if (!res.ok) return { ok: false, message: summary(res) };
  const after = plugins();
  if (bySource(after, ref.source).some((p) => p.name === name)) return { ok: true, message: '' };
  // Installed, but not recognisable as this URL (a subfolder URL, say), so a
  // later sync could not tell it is there: take it out again. If that fails
  // too, say so: it stays installed and duplo-ai does not own it.
  const why = `agy did not list plugin ${name} as installed from ${ref.source}; use the repository URL`;
  if (!after.some((p) => p.name === name)) return { ok: false, message: why };
  const cleanup = guard(() => uninstall(name, (list) => list.some((p) => p.name === name)));
  if (cleanup.ok) return { ok: false, message: `${why}; removed it again` };
  return {
    ok: false,
    message: `${why}; plugin ${name} is still installed and not owned by duplo-ai (removing it failed: ${cleanup.message}); remove it with \`agy plugin uninstall ${name}\``,
  };
}

function installFromMarketplace(ref) {
  const installed = plugins();
  const clash = installed.find((p) => p.name === ref.plugin);
  if (clash) {
    if (clash.source === ref.marketplace) return { ok: true, owned: false, message: 'already installed' };
    return { ok: false, message: `a plugin named ${ref.plugin} is already installed (from ${clash.origin || clash.source}); not replacing it` };
  }
  const res = run(['plugin', 'install', `${ref.plugin}@${ref.marketplace}`]);
  if (!res.ok) {
    const why = summary(res);
    const hint = /unknown marketplace/.test(why) && MARKETPLACES.includes(ref.marketplace)
      ? ' (Antigravity marketplaces need an `agy` sign-in)' : '';
    return { ok: false, message: `${why}${hint}` };
  }
  if (!plugins().some((p) => p.name === ref.plugin)) {
    return { ok: false, message: `agy did not list plugin ${ref.plugin} after installing it` };
  }
  return { ok: true, message: '' };
}

// ---- mcp_config.json ----

function configDir() {
  return path.join(os.homedir(), '.gemini', 'config');
}

function mcpFile() {
  return path.join(configDir(), 'mcp_config.json');
}

// -> { snap, doc, servers, indent, newline } for the file as it is now;
// doc is null when there is no file. Anything but a JSON object whose
// mcpServers (if present) is an object throws.
function readMcp() {
  const file = mcpFile();
  const snap = safeFile.snapshot(file, 0o600);
  if (!snap.existed) return { snap, doc: null, servers: {}, indent: 2, newline: true };
  const text = snap.data.toString('utf8');
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (err) {
    throw new Error(`cannot parse ${file} (duplo-ai edits plain JSON only, without comments): ${err.message}`);
  }
  if (!isObject(doc)) throw new Error(`${file} is not a JSON object`);
  const servers = doc.mcpServers === undefined ? {} : doc.mcpServers;
  if (!isObject(servers)) throw new Error(`${file}: "mcpServers" is not an object`);
  const indent = /^[ \t]+(?=")/m.exec(text);
  return { snap, doc, servers, indent: indent ? indent[0] : 2, newline: text.endsWith('\n') };
}

function has(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

// An own, enumerable property, even for a name like "__proto__".
function put(object, key, value) {
  Object.defineProperty(object, key, { value, enumerable: true, writable: true, configurable: true });
}

// Writes doc in place of the file and checks it reads back with `expect`
// true; otherwise puts back exactly what was there.
function commit(current, doc, expect) {
  const { snap } = current;
  const text = JSON.stringify(doc, null, current.indent) + (current.newline ? '\n' : '');
  let written = false;
  try {
    if (!snap.existed) fs.mkdirSync(path.dirname(snap.file), { recursive: true });
    safeFile.write(snap, text);
    written = true;
    if (!expect(readMcp().servers)) throw new Error('it did not read back as written');
    return { ok: true, message: '' };
  } catch (err) {
    let note = 'left as it was';
    if (written) {
      try {
        safeFile.restore(snap);
        note = 'restored';
      } catch (restoreErr) {
        note = `could not restore it: ${restoreErr.message}`;
      }
    }
    return { ok: false, message: `could not write ${snap.file}: ${err.message}; ${note}` };
  }
}

function strings(value) {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (isObject(value)) return Object.values(value).flatMap(strings);
  return [];
}

// The mcpServers entry for a declared server.
function entry(server) {
  if (server.type === 'http') {
    const headers = server.headers || {};
    return { serverUrl: server.url, ...(Object.keys(headers).length ? { headers: { ...headers } } : {}) };
  }
  const args = server.args || [];
  const env = server.env || {};
  return {
    command: server.command,
    ...(args.length ? { args: [...args] } : {}),
    ...(Object.keys(env).length ? { env: { ...env } } : {}),
  };
}

function sameJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

const antigravity = {
  name: 'antigravity',
  expandsEnv: false,

  available() {
    return run(['--version'], QUICK).ok;
  },

  stateFile() {
    return path.join(configDir(), 'duplocloud-ai-state.json');
  },

  existing() {
    const ids = new Set();
    for (const p of plugins()) {
      if (p.origin) {
        const bare = repoKey(p.origin);
        for (const alias of [p.origin, bare, `${bare}.git`, `${bare}/`]) ids.add(alias);
      } else if (p.source !== 'antigravity') {
        ids.add(`${p.name}@${p.source}`);
      }
    }
    return {
      marketplaces: [...MARKETPLACES],
      plugins: [...ids],
      mcp: Object.keys(readMcp().servers),
    };
  },

  addMarketplace(src) {
    const refused = dashed(src);
    if (refused) return refused;
    if (MARKETPLACES.includes(src)) return { ok: true, owned: false, message: 'built into Antigravity' };
    return {
      ok: false,
      message: `Antigravity cannot add plugin marketplaces; it installs from ${MARKETPLACES.join(' and ')}, or a repository URL declared as a source plugin`,
    };
  },

  // duplo-ai never owns an Antigravity marketplace, so there is nothing to remove.
  removeMarketplace(src) {
    return dashed(src) || { ok: true, message: 'kept: Antigravity marketplaces are built in' };
  },

  installPlugin(ref) {
    if (ref.source !== undefined) return dashed(ref.source) || guard(() => installSource(ref));
    return dashed(ref.plugin, ref.marketplace) || guard(() => installFromMarketplace(ref));
  },

  removePlugin(ref) {
    const refused = ref.source !== undefined ? dashed(ref.source) : dashed(ref.plugin, ref.marketplace);
    return refused || guard(() => {
      const found = names(located(ref, plugins()));
      if (found.length === 0) return { ok: true, message: 'already removed' };
      if (found.length > 1) return { ok: false, message: `ambiguous: installed as ${found.join(', ')}` };
      return uninstall(found[0], (list) => names(located(ref, list)).includes(found[0]));
    });
  },

  // Throws when the list cannot be read (sync then keeps the plugin owned).
  resolvePlugin(ref) {
    const found = names(located(ref, plugins()));
    return found.length === 1 ? `plugin:${found[0]}` : null;
  },

  addMcp(name, server) {
    const refused = dashed(name, server.type === 'http' ? server.url : server.command);
    if (refused) return refused;
    if (strings(server).some((v) => v.includes('${'))) {
      return { ok: false, message: `skipped mcp ${name} for antigravity: it references an environment variable and Antigravity cannot expand it` };
    }
    return guard(() => {
      const current = readMcp();
      if (has(current.servers, name)) return { ok: true, owned: false, message: 'already in mcp_config.json' };
      const doc = current.doc || {};
      const servers = { ...current.servers };
      const want = entry(server);
      put(servers, name, want);
      put(doc, 'mcpServers', servers);
      return commit(current, doc, (now) => has(now, name) && sameJson(now[name], want));
    });
  },

  removeMcp(name) {
    const refused = dashed(name);
    if (refused) return refused;
    return guard(() => {
      const current = readMcp();
      if (!has(current.servers, name)) return { ok: true, message: 'already removed' };
      const servers = { ...current.servers };
      delete servers[name];
      put(current.doc, 'mcpServers', servers);
      return commit(current, current.doc, (now) => !has(now, name));
    });
  },
};

module.exports = antigravity;
