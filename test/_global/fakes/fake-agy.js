'use strict';

// A stand-in for the Antigravity CLI `agy`, for test/antigravity.test.js.
// Installed as an executable named `agy` in a temp dir that is put first on
// PATH, with HOME pointing at a temp home.
//
// It appends each argv (as a JSON line) to $FAKE_AGY_HOME/argv.log and keeps
// its setup in $FAKE_AGY_HOME/state.json:
//   { plugins: [{ name, source, origin? }],   installed plugins; origin is the
//                                              git remote of a URL install
//     repos: { [url]: name },                 what `plugin validate` / `install <url>` find
//     catalog: { [marketplace]: [names] },    marketplace plugins (signed in)
//     fail: ["plugin install", ...],          argv prefixes that exit 1
//     wrapLists: true,                        print list JSON in the wrong shape
//     noOrigin: true,                         URL installs keep no .git (origin unknown)
//     stickyUninstall: true }                 uninstall says "Uninstalled" but keeps it
// Installed plugins also exist on disk the way agy lays them out:
// ~/.gemini/config/plugins/<name>/, with .git/config naming the origin for a
// URL install. MCP servers are not the CLI's business here: the adapter edits
// ~/.gemini/config/mcp_config.json itself.
//
// Output text and JSON shapes copy agy 1.5.21, including its quirks:
// `plugin uninstall <anything>` prints "Uninstalled plugin" and exits 0, a
// URL install replaces a same-named plugin, and a marketplace install while
// signed out fails with "unknown marketplace".

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const home = process.env.FAKE_AGY_HOME;
const stateFile = path.join(home, 'state.json');
const pluginsDir = path.join(os.homedir(), '.gemini', 'config', 'plugins');
const args = process.argv.slice(2);

fs.appendFileSync(path.join(home, 'argv.log'), `${JSON.stringify(args)}\n`);

function load() {
  try {
    return JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  } catch {
    return {};
  }
}

const state = { plugins: [], repos: {}, catalog: {}, fail: [], wrapLists: false, ...load() };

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

const cmd = args.filter((a) => !a.startsWith('-')).join(' ');
const failing = state.fail.find((prefix) => cmd.startsWith(prefix));
if (failing) die(`Error: ${failing} exploded`);

function repoName(url) {
  const bare = url.replace(/\.git$/, '');
  return state.repos[bare] || state.repos[url];
}

// Lays a plugin out on disk the way agy does.
function place(plugin) {
  const dir = path.join(pluginsDir, plugin.name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, '.gemini-plugin'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ name: plugin.name, version: '1.0.0' }));
  if (plugin.origin) {
    fs.mkdirSync(path.join(dir, '.git'));
    fs.writeFileSync(path.join(dir, '.git', 'config'), [
      '[core]',
      '\trepositoryformatversion = 0',
      '[remote "origin"]',
      `\turl = ${plugin.origin}`,
      '\tfetch = +refs/heads/main:refs/remotes/origin/main',
      '',
    ].join('\n'));
  }
}

for (const plugin of state.plugins) {
  if (!fs.existsSync(path.join(pluginsDir, plugin.name))) place(plugin);
}

function install(plugin) {
  const replaced = state.plugins.some((p) => p.name === plugin.name);
  state.plugins = state.plugins.filter((p) => p.name !== plugin.name).concat(plugin);
  save();
  place(plugin);
  return replaced;
}

const [group, sub, target] = args;

if (args[0] === '--version') {
  out('1.5.21');
} else if (group === 'plugin' && sub === 'list') {
  if (args[2] !== '--json') {
    out(state.plugins.length ? 'Installed plugins:' : 'No plugins installed.');
    process.exit(0);
  }
  const list = state.plugins.map((p) => ({
    name: p.name,
    enabled: true,
    version: '1.0.0',
    source: p.source,
    path: path.join(pluginsDir, p.name),
    skills: [],
  }));
  out(JSON.stringify(state.wrapLists ? { plugins: list } : list, null, 2));
} else if (group === 'plugin' && sub === 'validate') {
  process.stderr.write(`Fetching ${target}...\n`);
  const name = repoName(target);
  const report = {
    dir: '.',
    source: target,
    ...(name ? { manifest: '.gemini-plugin/plugin.json', name } : {}),
    agentPluginsSpec: false,
    components: { agents: 0, hooks: 0, mcpServers: 0, rules: 0, sidecars: 0, skills: 1 },
    findings: name ? [] : [{ severity: 'error', file: '.', message: `can't clone ${target}.git: git clone failed: exit status 128` }],
  };
  out(JSON.stringify(report, null, 2));
  if (!name) die('Error: validation failed: 1 error, 0 warnings');
} else if (group === 'plugin' && sub === 'install') {
  if (/^https:\/\//.test(target)) {
    const origin = `${target.replace(/\.git$/, '')}.git`;
    out(`Cloning plugin from ${origin}...`);
    const name = repoName(target);
    if (!name) die(`Error: failed to clone plugin: git clone failed: exit status 128, output: Cloning into '/tmp/plugin-install-1'...`);
    const replaced = install({ name, source: 'antigravity', ...(state.noOrigin ? {} : { origin }) });
    out(`  [ok]    ${name}`);
    out(`          Installed to ${path.join(pluginsDir, name)}${replaced ? ' (replaced existing installation)' : ''}`);
  } else if (target && target.includes('@')) {
    const at = target.indexOf('@');
    const name = target.slice(0, at);
    const market = target.slice(at + 1);
    if (!state.catalog[market]) die(`Error: unknown marketplace: ${market}`);
    if (!state.catalog[market].includes(name)) die(`Error: plugin "${name}" not found in ${market}`);
    install({ name, source: market });
    out(`Installed plugin "${name}" from ${market}`);
  } else {
    die(`Error: install target must be a directory or <plugin>@<marketplace>: ${target}`);
  }
} else if (group === 'plugin' && sub === 'uninstall') {
  if (state.stickyUninstall) {
    out(`Uninstalled plugin "${target}"`);
    process.exit(0);
  }
  state.plugins = state.plugins.filter((p) => p.name !== target);
  save();
  fs.rmSync(path.join(pluginsDir, target), { recursive: true, force: true });
  out(`Uninstalled plugin "${target}"`);
} else {
  die(`Error: unknown command: ${args.join(' ')}`);
}
