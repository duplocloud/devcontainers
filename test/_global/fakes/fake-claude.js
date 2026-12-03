'use strict';

// A stand-in for the `claude` CLI, for test/claude.test.js. Installed as an
// executable named `claude` in a temp dir that is put first on PATH.
//
// It appends each argv (as a JSON line) to $FAKE_CLAUDE_HOME/argv.log and
// keeps what it has installed in $FAKE_CLAUDE_HOME/state.json:
//   { marketplaces: [{ name, source, repo | url }],
//     plugins: [{ id, scope }],
//     mcp: { [name]: server },
//     mcpListExtra: [lines],       extra `claude mcp list` output lines
//     fail: ["plugin install", ...],   argv prefixes that exit 1
//     wrapLists: true }               print list JSON as an object, not an array
//
// Output text and JSON shapes copy Claude Code 2.1.333.

const fs = require('node:fs');
const path = require('node:path');

const home = process.env.FAKE_CLAUDE_HOME;
const stateFile = path.join(home, 'state.json');
const args = process.argv.slice(2);

fs.appendFileSync(path.join(home, 'argv.log'), `${JSON.stringify(args)}\n`);

function load() {
  try {
    return JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  } catch {
    return {};
  }
}

const state = { marketplaces: [], plugins: [], mcp: {}, mcpListExtra: [], fail: [], wrapLists: false, ...load() };

function save() {
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
}

function out(text) {
  process.stdout.write(`${text}\n`);
}

function die(text) {
  process.stdout.write(`${text}\n`);
  process.exit(1);
}

function scope() {
  const i = args.findIndex((a) => a === '--scope' || a === '-s');
  return i === -1 ? undefined : args[i + 1];
}

const cmd = args.filter((a) => !a.startsWith('-')).join(' ');
if (state.fail.some((prefix) => cmd.startsWith(prefix))) die(`✘ ${prefix(cmd)} exploded`);

function prefix(text) {
  return text.split(' ').slice(0, 2).join(' ');
}

function marketplaceName(src) {
  return src.replace(/\.git$/, '').split(/[/:]/).pop();
}

const [a, b, c, d] = args;

if (a === '--version') {
  out('2.1.333 (Claude Code)');
} else if (a === 'plugin' && b === 'marketplace' && c === 'list') {
  out(JSON.stringify(state.wrapLists ? { marketplaces: state.marketplaces } : state.marketplaces, null, 2));
} else if (a === 'plugin' && b === 'marketplace' && c === 'add') {
  const name = marketplaceName(d);
  if (!state.marketplaces.some((m) => m.name === name)) {
    state.marketplaces.push(/^[\w.-]+\/[\w.-]+$/.test(d)
      ? { name, source: 'github', repo: d, installLocation: `/home/x/.claude/plugins/marketplaces/${name}` }
      : { name, source: 'git', url: d, installLocation: `/home/x/.claude/plugins/marketplaces/${name}` });
    save();
  }
  out(`Adding marketplace…✔ Successfully added marketplace: ${name} (declared in user settings)`);
} else if (a === 'plugin' && b === 'marketplace' && (c === 'remove' || c === 'rm')) {
  if (!state.marketplaces.some((m) => m.name === d)) die(`✘ Failed to remove marketplace: Marketplace '${d}' not found`);
  state.marketplaces = state.marketplaces.filter((m) => m.name !== d);
  save();
  out(`✔ Successfully removed marketplace: ${d}`);
} else if (a === 'plugin' && b === 'list') {
  const list = state.plugins.map((p) => ({ version: 'abc123', enabled: true, ...p }));
  out(JSON.stringify(state.wrapLists ? { plugins: list } : list, null, 2));
} else if (a === 'plugin' && (b === 'install' || b === 'i')) {
  const [name, market] = c.split('@');
  if (!state.marketplaces.some((m) => m.name === market)) {
    die(`Installing plugin "${c}"...✘ Failed to install plugin "${c}": Plugin "${name}" not found in marketplace "${market}".`);
  }
  if (!state.plugins.some((p) => p.id === c)) {
    state.plugins.push({ id: c, scope: scope() || 'user' });
    save();
  }
  out(`Installing plugin "${c}"...✔ Successfully installed plugin: ${c} (scope: ${scope() || 'user'})`);
} else if (a === 'plugin' && (b === 'uninstall' || b === 'remove')) {
  const want = scope() || 'user';
  if (!state.plugins.some((p) => p.id === c && p.scope === want)) {
    die(`✘ Failed to uninstall plugin "${c}": Plugin "${c}" not found in installed plugins`);
  }
  state.plugins = state.plugins.filter((p) => !(p.id === c && p.scope === want));
  save();
  out(`✔ Successfully uninstalled plugin: ${c.split('@')[0]} (scope: ${want})`);
} else if (a === 'mcp' && b === 'add-json') {
  if (state.mcp[c]) die(`MCP server ${c} already exists in user config`);
  const server = JSON.parse(d);
  state.mcp[c] = server;
  save();
  out(`Added ${server.type} MCP server ${c} to user config`);
} else if (a === 'mcp' && b === 'remove') {
  if (!state.mcp[c]) die(`No MCP server named "${c}" in user scope`);
  delete state.mcp[c];
  save();
  out(`Removed MCP server ${c} from user config`);
} else if (a === 'mcp' && b === 'list') {
  const lines = Object.entries(state.mcp).map(([name, s]) => (s.type === 'stdio'
    ? `${name}: ${[s.command, ...(s.args || [])].join(' ')} - ✔ Connected`
    : `${name}: ${s.url} (HTTP) - ✔ Connected`));
  lines.push(...state.mcpListExtra);
  if (lines.length === 0) {
    out('No MCP servers configured. Use `claude mcp add` to add a server.');
  } else {
    out('Checking MCP server health…\n');
    lines.forEach(out);
    out('\nMCP config diagnostics ⚠\n');
    out('For help configuring MCP servers, see: https://code.claude.com/docs/en/mcp\n');
    out('[Has warnings] User config (available in all your projects)');
    out('Location: /home/x/.claude.json');
    out(' └ [Warning] [github] mcpServers.github: Missing environment variables: MCP_GITHUB_TOKEN');
  }
} else {
  process.stderr.write(`fake claude: unsupported command: ${args.join(' ')}\n`);
  process.exit(2);
}
