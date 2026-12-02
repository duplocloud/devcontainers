'use strict';

// Claude Code adapter: drives the `claude` CLI (verified against 2.1.333).
//
//   existing()          claude plugin marketplace list --json
//                       claude plugin list --json
//                       claude mcp list            (text; no --json option)
//   addMarketplace      claude plugin marketplace add <source> --scope user
//                       (owned: false when its name was already listed)
//   removeMarketplace   claude plugin marketplace remove <name>
//   installPlugin       claude plugin install <plugin>@<marketplace name> --scope user
//   removePlugin        claude plugin uninstall <plugin>@<marketplace name> --scope user
//   resolvePlugin       (lists only) the installed "<plugin>@<marketplace name>"
//   addMcp              claude mcp add-json <name> <json> --scope user
//   removeMcp           claude mcp remove <name> --scope user
//
// Declarations name a marketplace by source ("anthropics/claude-plugins-official")
// while Claude names plugins "<plugin>@<marketplace name>"
// ("atlassian@claude-plugins-official"). `plugin marketplace list --json`
// maps one to the other, and existing() lists every marketplace and plugin
// under its name and its source so either form matches.
//
// Claude stores MCP config as given and expands ${VAR} in it when it
// connects, so header and env references are passed through untouched.
//
// `marketplace remove` runs without --scope: with --scope user Claude only
// drops the settings entry and keeps the marketplace registered.
//
// List output that is not the expected JSON array is an error, never "nothing
// installed": reading it as empty would make duplo-ai install over, and then
// own, what the user already has.

const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const QUICK = 30 * 1000;
// Adding a marketplace or installing a plugin clones a git repo, and
// `mcp list` health-checks every server.
const SLOW = 10 * 60 * 1000;

function run(args, timeout = SLOW) {
  const result = spawnSync('claude', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout,
    maxBuffer: 16 * 1024 * 1024,
  });
  const output = `${result.stdout || ''}\n${result.stderr || ''}`.trim();
  if (result.error) {
    const why = result.error.code === 'ETIMEDOUT' ? `timed out after ${timeout / 1000}s` : result.error.message;
    return { ok: false, status: null, stdout: '', output: `claude ${args.join(' ')}: ${why}` };
  }
  return { ok: result.status === 0, status: result.status, stdout: result.stdout || '', output };
}

// The last non-empty line of the CLI's output, which is where Claude puts
// its result or error.
function summary(res) {
  const lines = res.output.split('\n').map((l) => l.trim()).filter(Boolean);
  const last = lines.length ? lines[lines.length - 1] : '';
  return last || `exit status ${res.status}`;
}

function result(res) {
  return res.ok ? { ok: true, message: '' } : { ok: false, message: summary(res) };
}

// Runs a list command and returns its JSON array, each entry an object with
// a string `key`. Anything else throws.
function list(args, key) {
  const command = `claude ${args.join(' ')}`;
  const res = run(args, QUICK);
  if (!res.ok) throw new Error(`${command} failed: ${summary(res)}`);
  let parsed;
  try {
    parsed = JSON.parse(res.stdout);
  } catch (err) {
    throw new Error(`${command} printed invalid JSON: ${err.message}`);
  }
  if (!Array.isArray(parsed)) throw new Error(`${command} output is not a JSON array`);
  for (const entry of parsed) {
    if (entry === null || typeof entry !== 'object' || typeof entry[key] !== 'string') {
      throw new Error(`${command} output has an entry without a string "${key}"`);
    }
  }
  return parsed;
}

// [{ name, source: "github", repo } | { name, source: "git" | "url", url } | ...]
function marketplaces() {
  return list(['plugin', 'marketplace', 'list', '--json'], 'name');
}

// [{ id: "<plugin>@<marketplace name>", scope, ... }]
function plugins() {
  return list(['plugin', 'list', '--json'], 'id');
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

// The owner/repo of a GitHub https, ssh or git URL (with or without .git),
// or null.
function githubRepo(url) {
  const bare = url.replace(/\.git$/, '');
  const match = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([^/]+\/[^/]+?)$/.exec(bare);
  return match ? match[1] : null;
}

// Every identifier a marketplace may be declared by: its name and source.
// A git URL is also known without .git and, on GitHub, as owner/repo, so a
// marketplace the user added by URL matches a declaration by owner/repo (and
// is never added again and taken over).
function aliases(market) {
  const names = [market.name];
  if (typeof market.path === 'string' && market.path) names.push(market.path);
  let repo = market.source === 'github' && typeof market.repo === 'string' && market.repo ? market.repo : null;
  if (typeof market.url === 'string' && market.url) {
    const bare = market.url.replace(/\.git$/, '');
    names.push(market.url, bare, `${bare}.git`);
    repo = repo || githubRepo(market.url);
  }
  if (repo) names.push(repo, `https://github.com/${repo}`, `https://github.com/${repo}.git`);
  return [...new Set(names)];
}

// The marketplace a declared name or source refers to, or undefined.
function findMarketplace(list, ref) {
  return list.find((m) => m.name === ref) || list.find((m) => aliases(m).includes(ref));
}

function splitId(id) {
  const at = id.lastIndexOf('@');
  return at === -1 ? { plugin: id, marketplace: '' } : { plugin: id.slice(0, at), marketplace: id.slice(at + 1) };
}

// Installed entries a { plugin, marketplace } ref refers to. With the
// marketplace registered that is "<plugin>@<its name>". Without it (the user
// removed the marketplace) the ref can still match by plugin name an
// installed plugin whose marketplace is no longer registered; built-ins never
// match.
function locate(ref, markets, installed) {
  const market = findMarketplace(markets, ref.marketplace);
  if (market) return installed.filter((p) => p.id === `${ref.plugin}@${market.name}`);
  const registered = new Set(markets.map((m) => m.name));
  return installed.filter((p) => {
    const { plugin, marketplace } = splitId(p.id);
    if (plugin !== ref.plugin || marketplace === 'builtin') return false;
    return marketplace === ref.marketplace || !registered.has(marketplace);
  });
}

function uniqueIds(entries) {
  return [...new Set(entries.map((p) => p.id))];
}

// Server names from `claude mcp list`. Each server is one line,
// "<name>: <url or command> - <status>"; names may hold spaces and colons
// ("claude.ai Google Drive", "plugin:atlassian:atlassian") but not ": ".
// The diagnostics section that may follow is not a server list.
function parseMcpList(text) {
  const names = [];
  for (const line of text.split('\n')) {
    if (/^MCP config diagnostics/.test(line)) break;
    const match = /^(\S[^\n]*?): \S.* - \S/.exec(line);
    if (match) names.push(match[1]);
  }
  return names;
}

const claude = {
  name: 'claude',
  expandsEnv: true,

  available() {
    return run(['--version'], QUICK).ok;
  },

  stateFile() {
    const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
    return path.join(configDir, 'duplocloud-ai-state.json');
  },

  existing() {
    const markets = marketplaces();
    const installed = plugins();
    const mcp = run(['mcp', 'list']);
    if (!mcp.ok) throw new Error(`claude mcp list failed: ${summary(mcp)}`);

    const pluginIds = new Set();
    for (const { id } of installed) {
      const { plugin, marketplace } = splitId(id);
      pluginIds.add(id);
      const market = markets.find((m) => m.name === marketplace);
      if (market) aliases(market).forEach((alias) => pluginIds.add(`${plugin}@${alias}`));
    }
    return {
      marketplaces: [...new Set(markets.flatMap(aliases))],
      plugins: [...pluginIds],
      mcp: parseMcpList(mcp.stdout),
    };
  },

  // Claude reports success when the marketplace is already registered, so
  // the names listed before and after the add tell whether it added one.
  // When it did not, the marketplace was already there (added by the user,
  // perhaps from another form of its source) and is never duplo-ai's.
  addMarketplace(src) {
    return dashed(src) || guard(() => {
      const before = new Set(marketplaces().map((m) => m.name));
      const res = run(['plugin', 'marketplace', 'add', src, '--scope', 'user']);
      if (!res.ok) return result(res);
      const after = marketplaces();
      const market = findMarketplace(after, src);
      const added = market ? !before.has(market.name) : after.some((m) => !before.has(m.name));
      return added ? { ok: true, message: '' } : { ok: true, owned: false, message: 'already added' };
    });
  },

  removeMarketplace(src) {
    return dashed(src) || guard(() => {
      const market = findMarketplace(marketplaces(), src);
      if (!market) return { ok: true, message: 'already removed' };
      const user = plugins().find((p) => splitId(p.id).marketplace === market.name);
      if (user) return { ok: true, message: `kept: still used by ${user.id}` };
      return result(run(['plugin', 'marketplace', 'remove', market.name]));
    });
  },

  installPlugin(ref) {
    if (ref.source !== undefined) {
      return { ok: false, message: 'Claude installs plugins from a marketplace; declare plugin and marketplace instead of source' };
    }
    return dashed(ref.plugin, ref.marketplace) || guard(() => {
      const market = findMarketplace(marketplaces(), ref.marketplace);
      const id = `${ref.plugin}@${market ? market.name : ref.marketplace}`;
      return result(run(['plugin', 'install', id, '--scope', 'user']));
    });
  },

  removePlugin(ref) {
    if (ref.source !== undefined) return { ok: true, message: 'not installed: Claude has no source plugins' };
    return dashed(ref.plugin, ref.marketplace) || guard(() => {
      const ids = uniqueIds(locate(ref, marketplaces(), plugins()).filter((p) => p.scope === 'user'));
      if (ids.length === 0) return { ok: true, message: 'already removed' };
      if (ids.length > 1) return { ok: false, message: `ambiguous: installed as ${ids.join(', ')}` };
      return result(run(['plugin', 'uninstall', ids[0], '--scope', 'user']));
    });
  },

  // Throws when the lists cannot be read (sync then keeps the plugin owned).
  resolvePlugin(ref) {
    if (ref.source !== undefined) return null;
    const ids = uniqueIds(locate(ref, marketplaces(), plugins()));
    return ids.length === 1 ? ids[0] : null;
  },

  addMcp(name, server) {
    return dashed(name) || result(run(['mcp', 'add-json', name, JSON.stringify(server), '--scope', 'user'], QUICK));
  },

  removeMcp(name) {
    const refused = dashed(name);
    if (refused) return refused;
    const res = run(['mcp', 'remove', name, '--scope', 'user'], QUICK);
    if (!res.ok && /No MCP server named/.test(res.output)) return { ok: true, message: 'already removed' };
    return result(res);
  },
};

module.exports = claude;
