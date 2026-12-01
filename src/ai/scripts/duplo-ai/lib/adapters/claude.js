'use strict';

// Claude Code adapter: drives the `claude` CLI (verified against 2.1.333).
//
//   existing()          claude plugin marketplace list --json
//                       claude plugin list --json
//                       claude mcp list            (text; no --json option)
//   addMarketplace      claude plugin marketplace add <source> --scope user
//   removeMarketplace   claude plugin marketplace remove <name>
//   installPlugin       claude plugin install <plugin>@<marketplace name> --scope user
//   removePlugin        claude plugin uninstall <plugin>@<marketplace name> --scope user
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

function json(args) {
  const res = run(args);
  if (!res.ok) throw new Error(`claude ${args.join(' ')} failed: ${summary(res)}`);
  try {
    return JSON.parse(res.stdout);
  } catch (err) {
    throw new Error(`claude ${args.join(' ')} printed invalid JSON: ${err.message}`);
  }
}

// [{ name, source: "github", repo } | { name, source: "git" | "url", url } | ...]
function marketplaces() {
  const list = json(['plugin', 'marketplace', 'list', '--json']);
  return Array.isArray(list) ? list.filter((m) => m && typeof m.name === 'string') : [];
}

// [{ id: "<plugin>@<marketplace name>", scope, ... }]
function plugins() {
  const list = json(['plugin', 'list', '--json']);
  return Array.isArray(list) ? list.filter((p) => p && typeof p.id === 'string') : [];
}

// Every identifier a marketplace may be declared by: its name and source.
function aliases(market) {
  const names = [market.name];
  for (const key of ['repo', 'url', 'path']) {
    if (typeof market[key] === 'string' && market[key]) names.push(market[key]);
  }
  if (market.source === 'github' && typeof market.repo === 'string') {
    names.push(`https://github.com/${market.repo}`, `https://github.com/${market.repo}.git`);
  }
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

  addMarketplace(src) {
    return result(run(['plugin', 'marketplace', 'add', src, '--scope', 'user']));
  },

  removeMarketplace(src) {
    const market = findMarketplace(marketplaces(), src);
    if (!market) return { ok: true, message: 'already removed' };
    const user = plugins().find((p) => splitId(p.id).marketplace === market.name);
    if (user) return { ok: true, message: `kept: still used by ${user.id}` };
    return result(run(['plugin', 'marketplace', 'remove', market.name]));
  },

  installPlugin(ref) {
    if (ref.source !== undefined) {
      return { ok: false, message: 'Claude installs plugins from a marketplace; declare plugin and marketplace instead of source' };
    }
    const market = findMarketplace(marketplaces(), ref.marketplace);
    const id = `${ref.plugin}@${market ? market.name : ref.marketplace}`;
    return result(run(['plugin', 'install', id, '--scope', 'user']));
  },

  removePlugin(ref) {
    if (ref.source !== undefined) return { ok: true, message: 'not installed: Claude has no source plugins' };
    const market = findMarketplace(marketplaces(), ref.marketplace);
    const id = `${ref.plugin}@${market ? market.name : ref.marketplace}`;
    if (!plugins().some((p) => p.id === id && p.scope === 'user')) return { ok: true, message: 'already removed' };
    return result(run(['plugin', 'uninstall', id, '--scope', 'user']));
  },

  addMcp(name, server) {
    return result(run(['mcp', 'add-json', name, JSON.stringify(server), '--scope', 'user'], QUICK));
  },

  removeMcp(name) {
    const res = run(['mcp', 'remove', name, '--scope', 'user'], QUICK);
    if (!res.ok && /No MCP server named/.test(res.output)) return { ok: true, message: 'already removed' };
    return result(res);
  },
};

module.exports = claude;
