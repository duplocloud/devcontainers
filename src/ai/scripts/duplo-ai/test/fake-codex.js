'use strict';

// A stand-in for the `codex` CLI, for test/codex.test.js. Installed as an
// executable named `codex` in a temp dir that is put first on PATH.
//
// It appends each argv (as a JSON line) to $FAKE_CODEX_HOME/argv.log and keeps
// marketplaces and plugins in $FAKE_CODEX_HOME/state.json:
//   { marketplaces: [{ name, source, sourceType }],
//     plugins: [{ pluginId, name, marketplaceName }],   installed plugins
//     catalog: { [marketplace name]: [plugin names] },  what `plugin add` finds
//     fail: ["plugin add", ...],     argv prefixes that exit 1
//     wrapLists: true,               print list JSON in the wrong shape
//     hideHeaders: true,             `mcp get` reports no header tables (config not read back)
//     oauthHang: true }              `mcp add --url` without a bearer var blocks
//                                    like the real CLI's OAuth wait (no browser)
// MCP servers live in $CODEX_HOME/config.toml, written and removed the way
// Codex does it ([mcp_servers.<name>] plus sub-tables), so the adapter's own
// config edits are exercised.
//
// Output text and JSON shapes copy codex-cli 0.172.0.

const fs = require('node:fs');
const path = require('node:path');

const home = process.env.FAKE_CODEX_HOME;
const stateFile = path.join(home, 'state.json');
const configFile = path.join(process.env.CODEX_HOME, 'config.toml');
const args = process.argv.slice(2);

fs.appendFileSync(path.join(home, 'argv.log'), `${JSON.stringify(args)}\n`);

function load() {
  try {
    return JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  } catch {
    return {};
  }
}

const state = { marketplaces: [], plugins: [], catalog: {}, fail: [], wrapLists: false, oauthHang: false, hideHeaders: false, ...load() };

function save() {
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
}

function out(text) {
  process.stdout.write(`${text}\n`);
}

function die(text) {
  process.stderr.write(`${text}\n`);
  process.exit(1);
}

// Positionals only: drop flags and the value of flags that take one.
const VALUE_FLAGS = new Set(['--marketplace', '-m', '--url', '--env', '--bearer-token-env-var']);
function positionals() {
  const rest = args.slice(0);
  const dd = rest.indexOf('--');
  const head = dd === -1 ? rest : rest.slice(0, dd);
  const tail = dd === -1 ? [] : rest.slice(dd + 1);
  const found = [];
  for (let i = 0; i < head.length; i++) {
    if (VALUE_FLAGS.has(head[i])) i++;
    else if (!head[i].startsWith('-')) found.push(head[i]);
  }
  return { found, tail };
}

function flag(name) {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
}

function flagAll(name) {
  return args.flatMap((a, i) => (a === name ? [args[i + 1]] : []));
}

const { found, tail } = positionals();
const cmd = found.join(' ');
const failing = state.fail.find((prefix) => cmd.startsWith(prefix));
if (failing) die(`Error: ${failing} exploded`);

// ---- config.toml (mcp_servers only) ----
function readConfig() {
  try {
    return fs.readFileSync(configFile, 'utf8');
  } catch {
    return '';
  }
}

const HEADER = /^\[mcp_servers\.(?:"([^"]+)"|([^."\]]+))(?:\.([A-Za-z_]+))?\]\s*$/;

// { [name]: { ...top-level keys, env_http_headers: {...}, ... } }
function servers() {
  const result = {};
  let current = null;
  for (const line of readConfig().split('\n')) {
    const header = HEADER.exec(line);
    if (header) {
      const name = header[1] || header[2];
      result[name] = result[name] || {};
      current = header[3] ? (result[name][header[3]] = result[name][header[3]] || {}) : result[name];
    } else if (/^\[/.test(line)) {
      current = null;
    } else if (current) {
      const kv = /^("(?:[^"\\]|\\.)*"|[A-Za-z0-9_-]+)\s*=\s*(.*)$/.exec(line);
      if (kv) current[kv[1].startsWith('"') ? JSON.parse(kv[1]) : kv[1]] = JSON.parse(kv[2]);
    }
  }
  return result;
}

function appendConfig(text) {
  const existing = readConfig();
  fs.mkdirSync(path.dirname(configFile), { recursive: true });
  fs.writeFileSync(configFile, `${existing}${existing && !existing.endsWith('\n') ? '\n' : ''}${existing ? '\n' : ''}${text}`);
}

function dropServer(name) {
  const keep = [];
  let skipping = false;
  for (const line of readConfig().split('\n')) {
    const header = HEADER.exec(line);
    if (header) skipping = (header[1] || header[2]) === name;
    else if (/^\[/.test(line)) skipping = false;
    if (!skipping) keep.push(line);
  }
  fs.writeFileSync(configFile, `${keep.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '')}`);
}

function transport(server) {
  if (server.url !== undefined) {
    return {
      type: 'streamable_http',
      url: server.url,
      bearer_token_env_var: server.bearer_token_env_var || null,
      http_headers: (!state.hideHeaders && server.http_headers) || null,
      env_http_headers: (!state.hideHeaders && server.env_http_headers) || null,
      http_headers_helper: null,
    };
  }
  return { type: 'stdio', command: server.command, args: server.args || [], env: server.env || null, env_vars: server.env_vars || [], cwd: null };
}

function entry(name, server) {
  return {
    name,
    enabled: true,
    disabled_reason: null,
    transport: transport(server),
    startup_timeout_sec: null,
    tool_timeout_sec: null,
    auth_status: server.url === undefined ? 'unsupported' : server.bearer_token_env_var ? 'bearer_token' : 'o_auth',
  };
}

// ---- marketplaces ----
function describeSource(src) {
  const base = src.replace(/@[^/@]+$/, '');
  if (/^[\w.-]+\/[\w.-]+$/.test(base)) {
    return { name: base.split('/')[1], sourceType: 'git', source: `https://github.com/${base}.git` };
  }
  if (src.startsWith('/')) return { name: path.basename(src), sourceType: 'local', source: src };
  return { name: path.basename(src).replace(/\.git$/, ''), sourceType: 'git', source: src.endsWith('.git') ? src : `${src}.git` };
}

function marketplaceEntry(m) {
  return {
    name: m.name,
    root: `/home/x/.codex/.tmp/marketplaces/${m.name}`,
    marketplaceSource: { sourceType: m.sourceType, source: m.source },
  };
}

const [a, b, c] = found;
const key = found.slice(0, 3).join(' ');

if (args[0] === '--version') {
  out('codex-cli 0.172.0');
} else if (key.startsWith('plugin marketplace list')) {
  const list = state.marketplaces.map(marketplaceEntry);
  out(JSON.stringify(state.wrapLists ? list : { marketplaces: list }, null, 2));
} else if (key.startsWith('plugin marketplace add')) {
  const want = describeSource(found[3]);
  const have = state.marketplaces.find((m) => m.name === want.name);
  if (have && have.source !== want.source) {
    die(`Error: marketplace '${want.name}' is already added from a different source; remove it before adding this source`);
  }
  if (!have) {
    state.marketplaces.push(want);
    save();
  }
  out(JSON.stringify({ marketplaceName: want.name, installedRoot: `/home/x/.codex/.tmp/marketplaces/${want.name}`, alreadyAdded: Boolean(have) }, null, 2));
} else if (key.startsWith('plugin marketplace remove')) {
  const name = found[3];
  if (!state.marketplaces.some((m) => m.name === name)) die(`Error: marketplace \`${name}\` is not configured or installed`);
  state.marketplaces = state.marketplaces.filter((m) => m.name !== name);
  save();
  out(JSON.stringify({ marketplaceName: name, installedRoot: `/home/x/.codex/.tmp/marketplaces/${name}` }, null, 2));
} else if (a === 'plugin' && b === 'list') {
  const installed = state.plugins.map((p) => ({ version: '1.0.0', installed: true, enabled: true, ...p }));
  out(JSON.stringify(state.wrapLists ? installed : { installed, available: [] }, null, 2));
} else if (a === 'plugin' && b === 'add') {
  const [name, market] = c.split('@');
  const marketplace = flag('--marketplace') || market;
  const known = state.marketplaces.some((m) => m.name === marketplace);
  const catalog = state.catalog[marketplace];
  if (!known || (catalog && !catalog.includes(name))) die(`Error: plugin \`${name}\` was not found in marketplace \`${marketplace}\``);
  const pluginId = `${name}@${marketplace}`;
  if (!state.plugins.some((p) => p.pluginId === pluginId)) {
    state.plugins.push({ pluginId, name, marketplaceName: marketplace });
    save();
  }
  out(JSON.stringify({ pluginId, name, marketplaceName: marketplace, version: '1.0.0', installedPath: `/home/x/.codex/plugins/cache/${marketplace}/${name}/1.0.0`, authPolicy: 'ON_INSTALL' }, null, 2));
} else if (a === 'plugin' && b === 'remove') {
  const [name, market] = c.split('@');
  const marketplace = flag('--marketplace') || market;
  state.plugins = state.plugins.filter((p) => p.pluginId !== `${name}@${marketplace}`);
  save();
  out(JSON.stringify({ pluginId: `${name}@${marketplace}`, name, marketplaceName: marketplace }, null, 2));
} else if (a === 'mcp' && b === 'add') {
  const name = c;
  if (!/^[A-Za-z0-9_:@/.-]+$/.test(name)) die(`Error: invalid server name '${name}' (use letters, numbers, '-', '_', ':', '@', '/', '.')`);
  const url = flag('--url');
  const bearer = flag('--bearer-token-env-var');
  let text;
  if (url !== undefined) {
    text = `[mcp_servers.${name}]\nurl = ${JSON.stringify(url)}\n${bearer ? `bearer_token_env_var = ${JSON.stringify(bearer)}\n` : ''}`;
  } else {
    const [command, ...rest] = tail;
    const env = flagAll('--env');
    text = `[mcp_servers.${name}]\ncommand = ${JSON.stringify(command)}\nargs = ${JSON.stringify(rest)}\n`;
    if (env.length) {
      text += `\n[mcp_servers.${name}.env]\n${env.map((kv) => `${kv.split('=')[0]} = ${JSON.stringify(kv.slice(kv.indexOf('=') + 1))}`).join('\n')}\n`;
    }
  }
  appendConfig(text);
  out(`Added global MCP server '${name}'.`);
  if (url !== undefined && !bearer && state.oauthHang) {
    out('Detected OAuth support. Starting OAuth flow…');
    out('(Browser launch failed; please copy the URL above manually.)');
    setTimeout(() => {}, 120 * 1000);
  }
} else if (a === 'mcp' && b === 'remove') {
  if (!servers()[c]) {
    out(`No MCP server named '${c}' found.`);
  } else {
    dropServer(c);
    out(`Removed global MCP server '${c}'.`);
  }
} else if (a === 'mcp' && b === 'list') {
  const all = Object.entries(servers()).map(([name, server]) => entry(name, server));
  if (args.includes('--json')) out(JSON.stringify(state.wrapLists ? { servers: all } : all, null, 2));
  else out(all.length ? all.map((e) => e.name).join('\n') : 'No MCP servers configured yet. Try `codex mcp add my-tool -- my-command`.');
} else if (a === 'mcp' && b === 'get') {
  const server = servers()[c];
  if (!server) die(`Error: No MCP server named '${c}' found.`);
  const { auth_status: _auth, ...rest } = entry(c, server);
  out(JSON.stringify({ ...rest, enabled_tools: null, disabled_tools: null }, null, 2));
} else {
  process.stderr.write(`fake codex: unsupported command: ${args.join(' ')}\n`);
  process.exit(2);
}
