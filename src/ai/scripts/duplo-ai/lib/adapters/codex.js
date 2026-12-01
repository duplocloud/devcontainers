'use strict';

// Codex adapter: drives the `codex` CLI (verified against codex-cli 0.172.0).
//
//   existing()          codex plugin marketplace list --json   { marketplaces: [...] }
//                       codex plugin list --json               { installed: [...] }
//                       codex mcp list --json                  [ ... ]
//   addMarketplace      codex plugin marketplace add <source> --json
//   removeMarketplace   codex plugin marketplace remove <name> --json
//   installPlugin       codex plugin add <plugin>@<marketplace name> --json
//   removePlugin        codex plugin remove <plugin>@<marketplace name> --json
//   resolvePlugin       (lists only) the installed "<plugin>@<marketplace name>"
//   addMcp              codex mcp add <name> --url <url> [--bearer-token-env-var VAR]
//                       codex mcp add <name> [--env K=V ...] -- <command> [args...]
//                       then, for headers, a config.toml edit (see below)
//   removeMcp           codex mcp remove <name>
//
// Declarations name a marketplace by source ("anthropics/claude-plugins-official")
// while Codex names plugins "<plugin>@<marketplace name>". existing() lists
// every marketplace under its name and source forms, and every plugin under
// each of them, so either form matches.
//
// Headers. Codex does not expand ${VAR} in MCP config (expandsEnv is true
// only because addMcp maps what it can and refuses the rest, so the core must
// not skip those servers up front):
//   Authorization: Bearer ${VAR}   -> --bearer-token-env-var VAR
//   <Name>: ${VAR} (whole value)   -> [mcp_servers.<n>.env_http_headers]  Name = "VAR"
//   <Name>: literal (no ${})       -> [mcp_servers.<n>.http_headers]
// `codex mcp add` has no flag for the last two, so they are appended to
// $CODEX_HOME/config.toml as sub-tables of the server Codex just created, and
// checked with `codex mcp get --json`; on any mismatch the server is removed
// again. Anything else that references a variable (a prefix or suffix around
// it, several variables, a default, ${VAR} in url, command, args or env) is
// skipped with a message: a resolved value is never written.
//
// Without a bearer variable `mcp add --url` probes for OAuth and, with no
// browser, waits for a callback that never comes. The server is already in
// the config by then, so a timeout with the server present is a success
// ("run codex mcp login <name>").
//
// List output that is not the expected shape is an error, never "nothing
// installed": reading it as empty would make duplo-ai install over, and then
// own, what the user already has.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const QUICK = 30 * 1000;
// Adding a marketplace or installing a plugin clones a git repo.
const SLOW = 10 * 60 * 1000;
// `mcp add` only writes config, unless it waits for OAuth.
const ADD_MCP = 20 * 1000;

function run(args, timeout = SLOW) {
  const result = spawnSync('codex', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout,
    maxBuffer: 16 * 1024 * 1024,
  });
  const output = `${result.stdout || ''}\n${result.stderr || ''}`.trim();
  if (result.error) {
    const timedOut = result.error.code === 'ETIMEDOUT';
    const why = timedOut ? `timed out after ${timeout / 1000}s` : result.error.message;
    return { ok: false, timedOut, status: null, stdout: '', output: `codex ${args.join(' ')}: ${why}` };
  }
  return { ok: result.status === 0, timedOut: false, status: result.status, stdout: result.stdout || '', output };
}

// The last non-empty line of the CLI's output, which is where Codex puts its
// error (stripped of its "Error: " prefix).
function summary(res) {
  const lines = res.output.split('\n').map((l) => l.trim()).filter(Boolean);
  const last = lines.length ? lines[lines.length - 1] : '';
  return last.replace(/^Error:\s*/, '') || `exit status ${res.status}`;
}

function result(res) {
  return res.ok ? { ok: true, message: '' } : { ok: false, message: summary(res) };
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Runs a list command and returns its entries. `wrap` is the property of the
// JSON object that holds them, or null when the output itself is the array.
// Each entry must be an object with these string properties. Anything else
// throws.
function list(args, wrap, keys) {
  const command = `codex ${args.join(' ')}`;
  const res = run(args, QUICK);
  if (!res.ok) throw new Error(`${command} failed: ${summary(res)}`);
  let parsed;
  try {
    parsed = JSON.parse(res.stdout);
  } catch (err) {
    throw new Error(`${command} printed invalid JSON: ${err.message}`);
  }
  const entries = wrap === null ? parsed : isObject(parsed) ? parsed[wrap] : undefined;
  if (!Array.isArray(entries)) {
    throw new Error(`${command} output is not the expected ${wrap === null ? 'JSON array' : `object with a "${wrap}" array`}`);
  }
  for (const entry of entries) {
    if (!isObject(entry) || keys.some((key) => typeof entry[key] !== 'string')) {
      throw new Error(`${command} output has an entry without string ${keys.map((k) => `"${k}"`).join(', ')}`);
    }
  }
  return entries;
}

// [{ name, root, marketplaceSource: { sourceType, source } }]
function marketplaces() {
  return list(['plugin', 'marketplace', 'list', '--json'], 'marketplaces', ['name']);
}

// [{ pluginId: "<plugin>@<marketplace name>", name, marketplaceName, ... }]
function plugins() {
  return list(['plugin', 'list', '--json'], 'installed', ['pluginId', 'name', 'marketplaceName']);
}

// [{ name, transport: {...} }]
function mcpServers() {
  return list(['mcp', 'list', '--json'], null, ['name']);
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

// Every identifier a marketplace may be declared by: its name and source.
function aliases(market) {
  const names = [market.name];
  const info = isObject(market.marketplaceSource) ? market.marketplaceSource : {};
  if (typeof info.source === 'string' && info.source) {
    const source = info.source;
    names.push(source);
    const bare = source.replace(/\.git$/, '');
    names.push(bare, `${bare}.git`);
    const github = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([^/]+\/[^/]+?)$/.exec(bare);
    if (github) {
      names.push(github[1], `https://github.com/${github[1]}`, `https://github.com/${github[1]}.git`);
    }
  }
  return [...new Set(names)];
}

function findMarketplace(markets, ref) {
  return markets.find((m) => m.name === ref) || markets.find((m) => aliases(m).includes(ref));
}

// Installed entries a { plugin, marketplace } ref refers to. With the
// marketplace registered that is "<plugin>@<its name>". Without it (the user
// removed the marketplace) the ref can still match by plugin name an
// installed plugin whose marketplace is no longer registered.
function locate(ref, markets, installed) {
  const market = findMarketplace(markets, ref.marketplace);
  if (market) return installed.filter((p) => p.pluginId === `${ref.plugin}@${market.name}`);
  const registered = new Set(markets.map((m) => m.name));
  return installed.filter((p) => p.name === ref.plugin
    && (p.marketplaceName === ref.marketplace || !registered.has(p.marketplaceName)));
}

function uniqueIds(entries) {
  return [...new Set(entries.map((p) => p.pluginId))];
}

// ---- MCP header mapping ----

const VAR = '[A-Za-z_][A-Za-z0-9_]*';
const BEARER = new RegExp(`^Bearer \\$\\{(${VAR})\\}$`, 'i');
const WHOLE = new RegExp(`^\\$\\{(${VAR})\\}$`);
const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

function skipped(name, why) {
  return { ok: false, message: `skipped mcp ${name} for codex: ${why}` };
}

// -> { bearer, envHeaders, headers } | { error }
function mapHeaders(headers) {
  const mapped = { bearer: null, envHeaders: {}, headers: {} };
  const seen = new Set();
  for (const [header, value] of Object.entries(headers || {})) {
    const lower = header.toLowerCase();
    if (seen.has(lower)) return { error: `header ${header} is declared twice (names differ only in case)` };
    seen.add(lower);
    if (!HEADER_NAME.test(header)) return { error: `header name ${JSON.stringify(header)} cannot be expressed` };
    const bearer = lower === 'authorization' ? BEARER.exec(value) : null;
    const whole = WHOLE.exec(value);
    if (bearer) mapped.bearer = bearer[1];
    else if (whole) mapped.envHeaders[header] = whole[1];
    else if (value.includes('${')) {
      return { error: `header ${header} mixes text and ${'${VAR}'}; Codex can only send a variable as the whole header value (or Authorization: Bearer \${VAR})` };
    } else if (/[\u0000-\u001f\u007f]/.test(value) || /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(value)) {
      return { error: `header ${header} has control characters or invalid unicode` };
    } else mapped.headers[header] = value;
  }
  return mapped;
}

function tomlTable(name, table, entries) {
  const keys = Object.keys(entries);
  if (keys.length === 0) return '';
  return `\n[mcp_servers.${JSON.stringify(name)}.${table}]\n${keys.map((k) => `${JSON.stringify(k)} = ${JSON.stringify(entries[k])}`).join('\n')}\n`;
}

function configFile() {
  return path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'config.toml');
}

// config.toml as it is now, for putting back byte for byte. The file is
// replaced at its real path (a symlinked config.toml stays a symlink) through
// a unique temp file with the original mode.
function snapshotConfig() {
  let file = configFile();
  const existed = fs.existsSync(file);
  if (!existed) return { file, existed, data: Buffer.alloc(0), mode: 0o600 };
  file = fs.realpathSync(file);
  return { file, existed, data: fs.readFileSync(file), mode: fs.statSync(file).mode & 0o7777 };
}

function writeConfig(snap, data) {
  const tmp = path.join(path.dirname(snap.file), `.config.toml.duplo-ai.${process.pid}.${Date.now()}.tmp`);
  try {
    fs.writeFileSync(tmp, data, { mode: snap.mode });
    fs.chmodSync(tmp, snap.mode);
    fs.renameSync(tmp, snap.file);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

// Appends text to the config as it is now (after `codex mcp add` wrote the server).
function appendConfig(text) {
  const snap = snapshotConfig();
  const lead = snap.data.length && snap.data[snap.data.length - 1] !== 0x0a ? '\n' : '';
  writeConfig(snap, Buffer.concat([snap.data, Buffer.from(lead + text)]));
}

function restoreConfig(snap) {
  if (snap.existed) writeConfig(snap, snap.data);
  else fs.rmSync(snap.file, { force: true });
}

function same(a, b) {
  return JSON.stringify(Object.entries(a || {}).sort()) === JSON.stringify(Object.entries(b || {}).sort());
}

// Server as Codex reports it, or null.
function getServer(name) {
  const res = run(['mcp', 'get', name, '--json'], QUICK);
  if (!res.ok) return null;
  try {
    const parsed = JSON.parse(res.stdout);
    return isObject(parsed) && isObject(parsed.transport) ? parsed.transport : null;
  } catch {
    return null;
  }
}

function rollback(name) {
  run(['mcp', 'remove', name], QUICK);
}

const codex = {
  name: 'codex',
  expandsEnv: true,

  available() {
    return run(['--version'], QUICK).ok;
  },

  stateFile() {
    const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
    return path.join(home, 'duplocloud-ai-state.json');
  },

  existing() {
    const markets = marketplaces();
    const installed = plugins();
    const servers = mcpServers();

    const pluginIds = new Set();
    for (const { pluginId, name, marketplaceName } of installed) {
      pluginIds.add(pluginId);
      const market = markets.find((m) => m.name === marketplaceName);
      if (market) aliases(market).forEach((alias) => pluginIds.add(`${name}@${alias}`));
    }
    return {
      marketplaces: [...new Set(markets.flatMap(aliases))],
      plugins: [...pluginIds],
      mcp: servers.map((s) => s.name),
    };
  },

  addMarketplace(src) {
    return dashed(src) || guard(() => {
      const res = run(['plugin', 'marketplace', 'add', src, '--json']);
      if (!res.ok) return result(res);
      let added = null;
      try {
        added = JSON.parse(res.stdout);
      } catch {
        // The add worked; without the result we cannot tell, so claim it as before.
      }
      // Codex already had it (the user's own, maybe `owner/repo@ref`, which
      // its list does not echo): not ours to prune later.
      if (isObject(added) && added.alreadyAdded === true) return { ok: true, owned: false, message: 'already added' };
      return { ok: true, message: '' };
    });
  },

  removeMarketplace(src) {
    return dashed(src) || guard(() => {
      const market = findMarketplace(marketplaces(), src);
      if (!market) return { ok: true, message: 'already removed' };
      const user = plugins().find((p) => p.marketplaceName === market.name);
      if (user) return { ok: true, message: `kept: still used by ${user.pluginId}` };
      return result(run(['plugin', 'marketplace', 'remove', market.name, '--json']));
    });
  },

  installPlugin(ref) {
    if (ref.source !== undefined) {
      return { ok: false, message: 'Codex installs plugins from a marketplace; declare plugin and marketplace instead of source' };
    }
    return dashed(ref.plugin, ref.marketplace) || guard(() => {
      const market = findMarketplace(marketplaces(), ref.marketplace);
      const id = `${ref.plugin}@${market ? market.name : ref.marketplace}`;
      return result(run(['plugin', 'add', id, '--json']));
    });
  },

  removePlugin(ref) {
    if (ref.source !== undefined) return { ok: true, message: 'not installed: Codex has no source plugins' };
    return dashed(ref.plugin, ref.marketplace) || guard(() => {
      const ids = uniqueIds(locate(ref, marketplaces(), plugins()));
      if (ids.length === 0) return { ok: true, message: 'already removed' };
      if (ids.length > 1) return { ok: false, message: `ambiguous: installed as ${ids.join(', ')}` };
      return result(run(['plugin', 'remove', ids[0], '--json']));
    });
  },

  // Throws when the lists cannot be read (sync then keeps the plugin owned).
  resolvePlugin(ref) {
    if (ref.source !== undefined) return null;
    const ids = uniqueIds(locate(ref, marketplaces(), plugins()));
    return ids.length === 1 ? ids[0] : null;
  },

  // opts.timeout overrides the wait for `mcp add` (tests).
  addMcp(name, server, opts = {}) {
    const timeout = opts.timeout || ADD_MCP;
    const http = server.type === 'http';
    const refused = dashed(name, http ? server.url : server.command);
    if (refused) return refused;

    let args;
    let extra = { envHeaders: {}, headers: {} };
    if (http) {
      if (server.url.includes('${')) return skipped(name, 'its url references an environment variable and Codex cannot expand it');
      const mapped = mapHeaders(server.headers);
      if (mapped.error) return skipped(name, mapped.error);
      extra = mapped;
      args = ['mcp', 'add', name, '--url', server.url, ...(mapped.bearer ? ['--bearer-token-env-var', mapped.bearer] : [])];
    } else {
      const env = Object.entries(server.env || {});
      const argv = [server.command, ...(server.args || [])];
      if (argv.some((v) => v.includes('${'))) {
        return skipped(name, 'its command or args reference an environment variable and Codex cannot expand it');
      }
      const bad = env.find(([key, value]) => value.includes('${') || key.startsWith('-'));
      if (bad) return skipped(name, `env ${bad[0]} references an environment variable and Codex cannot expand it`);
      args = ['mcp', 'add', name, ...env.flatMap(([key, value]) => ['--env', `${key}=${value}`]), '--', ...argv];
    }

    const tables = tomlTable(name, 'env_http_headers', extra.envHeaders) + tomlTable(name, 'http_headers', extra.headers);
    // Taken before Codex touches the config, so a failure puts back exactly
    // what the user had, whether or not Codex can still read the file.
    let before = null;
    if (tables) {
      try {
        before = snapshotConfig();
      } catch (err) {
        return { ok: false, message: `cannot read ${configFile()}: ${err.message}` };
      }
    }

    const res = run(args, timeout);
    let message = '';
    if (!res.ok) {
      // A server the CLI wrote before waiting on OAuth (no browser here) is
      // there; anything else is a real failure.
      const found = http ? guard(() => getServer(name)) : null;
      if (!(found && found.url === server.url)) return result(res);
      message = `OAuth sign-in not completed; run \`codex mcp login ${name}\``;
    } else if (http && !extra.bearer && /OAuth/.test(res.stdout)) {
      message = `OAuth sign-in may be pending; run \`codex mcp login ${name}\``;
    }

    if (tables) {
      try {
        appendConfig(tables);
        const have = getServer(name);
        if (!have || !same(have.env_http_headers, extra.envHeaders) || !same(have.http_headers, extra.headers)) {
          throw new Error('Codex did not read the headers back as written');
        }
      } catch (err) {
        let note = 'restored config.toml';
        try {
          restoreConfig(before);
        } catch (restoreErr) {
          note = `could not restore config.toml: ${restoreErr.message}`;
          rollback(name);
        }
        return { ok: false, message: `could not write headers for mcp ${name}: ${err.message}; ${note}` };
      }
    }
    return { ok: true, message };
  },

  removeMcp(name) {
    const refused = dashed(name);
    if (refused) return refused;
    const res = run(['mcp', 'remove', name], QUICK);
    if (res.ok && /No MCP server named/.test(res.output)) return { ok: true, message: 'already removed' };
    return result(res);
  },
};

module.exports = codex;
