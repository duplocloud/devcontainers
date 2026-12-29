'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const claude = require('../lib/adapters/claude');
const registry = require('../lib/adapters');
const { sync } = require('../lib/sync');

const OFFICIAL = 'anthropics/claude-plugins-official';
const OFFICIAL_ENTRY = {
  name: 'claude-plugins-official',
  source: 'github',
  repo: OFFICIAL,
  installLocation: '/home/x/.claude/plugins/marketplaces/claude-plugins-official',
};

// Puts a fake `claude` (test/fake-claude.js) first on PATH with the given
// starting state. Returns helpers to read its argv log and state.
function fakeClaude(t, initial = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'duplo-ai-claude-'));
  const bin = path.join(dir, 'bin');
  const home = path.join(dir, 'home');
  fs.mkdirSync(bin);
  fs.mkdirSync(home);
  fs.writeFileSync(path.join(bin, 'claude'),
    `#!${process.execPath}\nrequire(${JSON.stringify(path.join(__dirname, 'fake-claude.js'))});\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(home, 'state.json'), JSON.stringify(initial));
  fs.writeFileSync(path.join(home, 'argv.log'), '');

  const saved = { PATH: process.env.PATH, FAKE_CLAUDE_HOME: process.env.FAKE_CLAUDE_HOME };
  process.env.PATH = `${bin}${path.delimiter}${process.env.PATH}`;
  process.env.FAKE_CLAUDE_HOME = home;
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });

  return {
    dir,
    calls: () => fs.readFileSync(path.join(home, 'argv.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)),
    state: () => JSON.parse(fs.readFileSync(path.join(home, 'state.json'), 'utf8')),
    clearCalls: () => fs.writeFileSync(path.join(home, 'argv.log'), ''),
  };
}

// Calls that change something (not --version or list).
function writes(calls) {
  return calls.filter((argv) => argv[0] !== '--version' && !argv.includes('list'));
}

function withEnv(t, vars) {
  const saved = {};
  for (const [key, value] of Object.entries(vars)) {
    saved[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

test('claude adapter: is registered as "claude" and expands env', () => {
  assert.equal(registry.get('claude'), claude);
  assert.equal(claude.name, 'claude');
  assert.equal(claude.expandsEnv, true);
});

test('claude adapter: available() is true with claude on PATH, false without', (t) => {
  const fake = fakeClaude(t);
  assert.equal(claude.available(), true);
  assert.deepEqual(fake.calls(), [['--version']]);

  withEnv(t, { PATH: fs.mkdtempSync(path.join(fake.dir, 'empty-')) });
  assert.equal(claude.available(), false);
});

test('claude adapter: stateFile() honours CLAUDE_CONFIG_DIR, else ~/.claude', (t) => {
  withEnv(t, { CLAUDE_CONFIG_DIR: '/cfg/claude' });
  assert.equal(claude.stateFile(), '/cfg/claude/duplocloud-ai-state.json');
  process.env.CLAUDE_CONFIG_DIR = '';
  assert.equal(claude.stateFile(), path.join(os.homedir(), '.claude', 'duplocloud-ai-state.json'));
  delete process.env.CLAUDE_CONFIG_DIR;
  assert.equal(claude.stateFile(), path.join(os.homedir(), '.claude', 'duplocloud-ai-state.json'));
});

test("claude adapter: installPlugin calls 'plugin install <name>@<marketplace> --scope user'", (t) => {
  const fake = fakeClaude(t, { marketplaces: [OFFICIAL_ENTRY] });

  const bySource = claude.installPlugin({ agents: ['claude'], plugin: 'atlassian', marketplace: OFFICIAL });
  assert.equal(bySource.ok, true, bySource.message);
  const byName = claude.installPlugin({ agents: ['claude'], plugin: 'review', marketplace: 'claude-plugins-official' });
  assert.equal(byName.ok, true, byName.message);

  assert.deepEqual(writes(fake.calls()), [
    ['plugin', 'install', 'atlassian@claude-plugins-official', '--scope', 'user'],
    ['plugin', 'install', 'review@claude-plugins-official', '--scope', 'user'],
  ]);
});

test('claude adapter: installPlugin reports the CLI error and does not install source plugins', (t) => {
  const fake = fakeClaude(t, { marketplaces: [OFFICIAL_ENTRY] });

  const missing = claude.installPlugin({ agents: ['claude'], plugin: 'x', marketplace: 'acme-tools' });
  assert.equal(missing.ok, false);
  assert.match(missing.message, /not found in marketplace "acme-tools"/);

  const source = claude.installPlugin({ agents: ['claude'], source: 'https://github.com/atlassian/atlassian-mcp-server' });
  assert.equal(source.ok, false);
  assert.match(source.message, /marketplace/);
  assert.deepEqual(writes(fake.calls()), [['plugin', 'install', 'x@acme-tools', '--scope', 'user']]);
});

test('claude adapter: addMcp http passes headersHelper through beside headers', (t) => {
  const fake = fakeClaude(t);
  const server = {
    type: 'http',
    url: 'https://api.githubcopilot.com/mcp/',
    headers: { Authorization: 'Bearer ${MCP_GITHUB_TOKEN}' },
    headersHelper: '/usr/local/bin/gh-token --header',
  };

  const result = claude.addMcp('github', server);
  assert.equal(result.ok, true, result.message);
  const [argv] = writes(fake.calls());
  assert.deepEqual(JSON.parse(argv[3]), server);
});

test('claude adapter: addMcp http passes headers with ${VAR} unexpanded', (t) => {
  const fake = fakeClaude(t);
  withEnv(t, { MCP_GITHUB_TOKEN: 'secret-value' });
  const server = {
    type: 'http',
    url: 'https://api.githubcopilot.com/mcp/',
    headers: { Authorization: 'Bearer ${MCP_GITHUB_TOKEN}' },
  };

  const result = claude.addMcp('github', server);
  assert.equal(result.ok, true, result.message);

  const [argv] = writes(fake.calls());
  assert.deepEqual(argv.slice(0, 3), ['mcp', 'add-json', 'github']);
  assert.deepEqual(argv.slice(4), ['--scope', 'user']);
  assert.deepEqual(JSON.parse(argv[3]), server);
  assert.doesNotMatch(argv.join(' '), /secret-value/);
});

test('claude adapter: addMcp stdio passes command, args and env', (t) => {
  const fake = fakeClaude(t);
  const server = { type: 'stdio', command: 'gk', args: ['mcp'], env: { GK_HOME: '${HOME}/.gk' } };

  assert.equal(claude.addMcp('gitkraken', server).ok, true);
  const [argv] = writes(fake.calls());
  assert.deepEqual(JSON.parse(argv[3]), server);

  const again = claude.addMcp('gitkraken', server);
  assert.equal(again.ok, false);
  assert.match(again.message, /already exists/);
});

test('claude adapter: existing() parses mcp list', (t) => {
  fakeClaude(t, {
    mcp: {
      github: { type: 'http', url: 'https://api.githubcopilot.com/mcp/' },
      gk: { type: 'stdio', command: 'gk', args: ['mcp'] },
    },
    mcpListExtra: [
      'plugin:atlassian:atlassian: https://mcp.atlassian.com/v2/mcp (HTTP) - ! Needs authentication',
      'claude.ai Google Drive: https://drivemcp.googleapis.com/mcp/v1 - ✔ Connected',
      'broken: https://example.com/mcp (HTTP) - ✘ Failed to connect — HTTP 400: bad request: Authorization header is badly formatted',
    ],
  });

  assert.deepEqual(claude.existing().mcp.sort(), [
    'broken',
    'claude.ai Google Drive',
    'github',
    'gk',
    'plugin:atlassian:atlassian',
  ]);
});

test('claude adapter: existing() with nothing configured', (t) => {
  fakeClaude(t);
  assert.deepEqual(claude.existing(), { marketplaces: [], plugins: [], mcp: [] });
});

test('claude adapter: existing() lists marketplaces and plugins by name and by source', (t) => {
  fakeClaude(t, {
    marketplaces: [
      OFFICIAL_ENTRY,
      { name: 'acme-tools', source: 'git', url: 'https://git.example.com/acme/tools.git' },
    ],
    plugins: [
      { id: 'atlassian@claude-plugins-official', scope: 'user' },
      { id: 'review@acme-tools', scope: 'project' },
      { id: 'cc-plugin-verbs@builtin', scope: 'user' },
    ],
  });

  const have = claude.existing();
  for (const id of ['claude-plugins-official', OFFICIAL, 'acme-tools', 'https://git.example.com/acme/tools.git']) {
    assert.ok(have.marketplaces.includes(id), `marketplaces should include ${id}: ${have.marketplaces}`);
  }
  for (const id of [
    'atlassian@claude-plugins-official',
    `atlassian@${OFFICIAL}`,
    'review@acme-tools',
    'review@https://git.example.com/acme/tools.git',
    'cc-plugin-verbs@builtin',
  ]) {
    assert.ok(have.plugins.includes(id), `plugins should include ${id}: ${have.plugins}`);
  }
});

test('claude adapter: existing() throws when the CLI fails', (t) => {
  fakeClaude(t, { fail: ['plugin list'] });
  assert.throws(() => claude.existing(), /plugin list/);
});

test('claude adapter: addMarketplace calls plugin marketplace add <src> --scope user', (t) => {
  const fake = fakeClaude(t);
  assert.equal(claude.addMarketplace(OFFICIAL).ok, true);
  assert.deepEqual(writes(fake.calls()), [['plugin', 'marketplace', 'add', OFFICIAL, '--scope', 'user']]);
});

test('claude adapter: a marketplace added by git URL is also known by its GitHub owner/repo', (t) => {
  fakeClaude(t, {
    marketplaces: [
      { name: 'tools', source: 'git', url: 'https://github.com/acme/tools.git' },
      { name: 'other', source: 'git', url: 'git@github.com:acme/other.git' },
      { name: 'third', source: 'git', url: 'ssh://git@github.com/acme/third' },
      { name: 'elsewhere', source: 'git', url: 'https://git.example.com/acme/elsewhere.git' },
    ],
    plugins: [{ id: 'review@tools', scope: 'user' }],
  });

  const have = claude.existing();
  for (const id of [
    'acme/tools', 'https://github.com/acme/tools', 'https://github.com/acme/tools.git',
    'acme/other', 'git@github.com:acme/other', 'git@github.com:acme/other.git',
    'acme/third', 'ssh://git@github.com/acme/third.git',
    'https://git.example.com/acme/elsewhere',
  ]) {
    assert.ok(have.marketplaces.includes(id), `marketplaces should include ${id}: ${have.marketplaces}`);
  }
  assert.ok(!have.marketplaces.includes('acme/elsewhere'), have.marketplaces.join(','));
  assert.ok(have.plugins.includes('review@acme/tools'), have.plugins.join(','));
});

test('claude adapter: addMarketplace does not take ownership of a marketplace already listed', (t) => {
  const fake = fakeClaude(t, {
    marketplaces: [{ name: 'tools', source: 'git', url: 'https://git.example.com/acme/tools.git' }],
  });
  const existing = claude.addMarketplace('acme/tools');
  assert.equal(existing.ok, true, existing.message);
  assert.equal(existing.owned, false);

  const fresh = claude.addMarketplace(OFFICIAL);
  assert.equal(fresh.ok, true, fresh.message);
  assert.notEqual(fresh.owned, false);
  assert.deepEqual(writes(fake.calls()), [
    ['plugin', 'marketplace', 'add', 'acme/tools', '--scope', 'user'],
    ['plugin', 'marketplace', 'add', OFFICIAL, '--scope', 'user'],
  ]);
});

test('claude adapter: sync never owns or removes a marketplace the user added by git URL', (t) => {
  const USER_MARKET = { name: 'tools', source: 'git', url: 'https://github.com/acme/tools.git' };
  const fake = fakeClaude(t, { marketplaces: [USER_MARKET] });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'duplo-ai-claude-sync-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  withEnv(t, { CLAUDE_CONFIG_DIR: path.join(root, 'claude') });
  const agentOptionsFile = path.join(root, 'claude.json');
  const fx = { adapter: claude, declDir: path.join(root, 'ai.d'), agentOptionsFile };

  fs.writeFileSync(agentOptionsFile, JSON.stringify({ plugins: [], marketplaces: ['acme/tools'] }));
  const first = sync('claude', fx);
  assert.equal(first.failed, 0, first.lines.join('\n'));
  assert.deepEqual(writes(fake.calls()), []);

  fs.writeFileSync(agentOptionsFile, JSON.stringify({ plugins: [], marketplaces: [] }));
  const second = sync('claude', fx);
  assert.equal(second.failed, 0, second.lines.join('\n'));
  assert.deepEqual(writes(fake.calls()), []);
  assert.deepEqual(fake.state().marketplaces, [USER_MARKET]);
});

test('claude adapter: a failing command returns ok false with its output', (t) => {
  fakeClaude(t, { fail: ['plugin marketplace add'] });
  const result = claude.addMarketplace(OFFICIAL);
  assert.equal(result.ok, false);
  assert.match(result.message, /exploded/);
});

test('claude adapter: removePlugin uninstalls from user scope by marketplace name', (t) => {
  const fake = fakeClaude(t, {
    marketplaces: [OFFICIAL_ENTRY],
    plugins: [{ id: 'atlassian@claude-plugins-official', scope: 'user' }],
  });

  const result = claude.removePlugin({ id: `atlassian@${OFFICIAL}`, plugin: 'atlassian', marketplace: OFFICIAL });
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(writes(fake.calls()), [['plugin', 'uninstall', 'atlassian@claude-plugins-official', '--scope', 'user']]);
  assert.deepEqual(fake.state().plugins, []);
});

test('claude adapter: removing what is already gone is ok', (t) => {
  fakeClaude(t, { marketplaces: [OFFICIAL_ENTRY] });

  const plugin = claude.removePlugin({ id: `atlassian@${OFFICIAL}`, plugin: 'atlassian', marketplace: OFFICIAL });
  assert.equal(plugin.ok, true, plugin.message);
  const orphan = claude.removePlugin({ id: 'x@gone/market', plugin: 'x', marketplace: 'gone/market' });
  assert.equal(orphan.ok, true, orphan.message);
  const source = claude.removePlugin({ id: 'https://example.com/p', source: 'https://example.com/p' });
  assert.equal(source.ok, true, source.message);
  const mcp = claude.removeMcp('github');
  assert.equal(mcp.ok, true, mcp.message);
  const market = claude.removeMarketplace('acme/tools');
  assert.equal(market.ok, true, market.message);
});

test('claude adapter: removeMcp calls mcp remove <name> --scope user', (t) => {
  const fake = fakeClaude(t, { mcp: { github: { type: 'http', url: 'https://api.githubcopilot.com/mcp/' } } });
  assert.equal(claude.removeMcp('github').ok, true);
  assert.deepEqual(writes(fake.calls()), [['mcp', 'remove', 'github', '--scope', 'user']]);
  assert.deepEqual(fake.state().mcp, {});
});

test('claude adapter: removeMarketplace removes it by name', (t) => {
  const fake = fakeClaude(t, { marketplaces: [OFFICIAL_ENTRY] });
  const result = claude.removeMarketplace(OFFICIAL);
  assert.equal(result.ok, true, result.message);
  assert.doesNotMatch(result.message, /^kept/);
  assert.deepEqual(writes(fake.calls()), [['plugin', 'marketplace', 'remove', 'claude-plugins-official']]);
});

test('claude adapter: removeMarketplace keeps a marketplace a plugin still uses', (t) => {
  const fake = fakeClaude(t, {
    marketplaces: [OFFICIAL_ENTRY],
    plugins: [{ id: 'mine@claude-plugins-official', scope: 'user' }],
  });
  const result = claude.removeMarketplace(OFFICIAL);
  assert.equal(result.ok, true);
  assert.equal(result.message, 'kept: still used by mine@claude-plugins-official');
  assert.deepEqual(writes(fake.calls()), []);
});

test('claude adapter: sync installs once, then is up to date, then prunes', (t) => {
  fakeClaude(t, {
    plugins: [{ id: 'cc-plugin-verbs@builtin', scope: 'user' }],
    mcp: { mine: { type: 'http', url: 'https://example.com/mcp' } },
  });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'duplo-ai-claude-sync-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  withEnv(t, { CLAUDE_CONFIG_DIR: path.join(root, 'claude') });
  const declDir = path.join(root, 'ai.d');
  const agentOptionsFile = path.join(root, 'ai-agents', 'claude.json');
  fs.mkdirSync(declDir);
  fs.mkdirSync(path.dirname(agentOptionsFile));
  fs.writeFileSync(path.join(declDir, 'atlassian.json'), JSON.stringify({
    feature: 'atlassian',
    plugins: [{ agents: ['claude'], plugin: 'atlassian', marketplace: OFFICIAL }],
    mcp: { atlassian: { type: 'http', url: 'https://mcp.atlassian.com/v2/mcp' } },
  }));
  fs.writeFileSync(path.join(declDir, 'github.json'), JSON.stringify({
    feature: 'github',
    mcp: {
      github: {
        type: 'http',
        url: 'https://api.githubcopilot.com/mcp/',
        headers: { Authorization: 'Bearer ${MCP_GITHUB_TOKEN}' },
      },
      mine: { type: 'http', url: 'https://other.example.com/mcp' },
    },
  }));
  const fx = { adapter: claude, declDir, agentOptionsFile };

  const first = sync('claude', fx);
  assert.equal(first.failed, 0, first.lines.join('\n'));
  assert.equal(first.changed, 3, first.lines.join('\n'));
  assert.deepEqual(JSON.parse(fs.readFileSync(claude.stateFile(), 'utf8')).plugins,
    [{ plugin: 'atlassian', marketplace: OFFICIAL }]);

  const second = sync('claude', fx);
  assert.equal(second.failed, 0, second.lines.join('\n'));
  assert.equal(second.changed, 0, second.lines.join('\n'));

  fs.rmSync(path.join(declDir, 'atlassian.json'));
  fs.rmSync(path.join(declDir, 'github.json'));
  const third = sync('claude', fx);
  assert.equal(third.failed, 0, third.lines.join('\n'));
  assert.equal(third.changed, 3, third.lines.join('\n'));
  const state = JSON.parse(fs.readFileSync(path.join(process.env.FAKE_CLAUDE_HOME, 'state.json'), 'utf8'));
  assert.deepEqual(state.marketplaces, []);
  assert.deepEqual(state.plugins, [{ id: 'cc-plugin-verbs@builtin', scope: 'user' }]);
  assert.deepEqual(Object.keys(state.mcp), ['mine']);
});

test('claude adapter: list output that is not a JSON array is an error, never "nothing installed"', (t) => {
  const fake = fakeClaude(t, {
    wrapLists: true,
    marketplaces: [OFFICIAL_ENTRY],
    plugins: [{ id: 'atlassian@claude-plugins-official', scope: 'user' }],
  });

  assert.throws(() => claude.existing(), /not a JSON array/);
  const ref = { id: `atlassian@${OFFICIAL}`, plugin: 'atlassian', marketplace: OFFICIAL };
  const removed = claude.removePlugin(ref);
  assert.equal(removed.ok, false);
  assert.match(removed.message, /not a JSON array/);
  assert.equal(claude.removeMarketplace(OFFICIAL).ok, false);
  assert.equal(claude.installPlugin({ agents: ['claude'], ...ref }).ok, false);
  assert.throws(() => claude.resolvePlugin(ref), /not a JSON array/);
  assert.deepEqual(writes(fake.calls()), []);
});

test('claude adapter: sync with unreadable list output changes and owns nothing', (t) => {
  const fake = fakeClaude(t, {
    wrapLists: true,
    marketplaces: [OFFICIAL_ENTRY],
    plugins: [{ id: 'atlassian@claude-plugins-official', scope: 'user' }],
  });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'duplo-ai-claude-sync-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  withEnv(t, { CLAUDE_CONFIG_DIR: path.join(root, 'claude') });
  const agentOptionsFile = path.join(root, 'claude.json');
  fs.writeFileSync(agentOptionsFile, JSON.stringify({ plugins: ['atlassian@claude-plugins-official'], marketplaces: [OFFICIAL] }));

  const report = sync('claude', { adapter: claude, declDir: path.join(root, 'ai.d'), agentOptionsFile });
  assert.equal(report.failed, 1);
  assert.match(report.lines.join('\n'), /cannot read existing claude config/);
  assert.deepEqual(writes(fake.calls()), []);
  assert.equal(fs.existsSync(claude.stateFile()), false);
});

test('claude adapter: resolvePlugin maps name and source forms to the installed id', (t) => {
  fakeClaude(t, {
    marketplaces: [OFFICIAL_ENTRY],
    plugins: [{ id: 'atlassian@claude-plugins-official', scope: 'user' }],
  });
  const BY_NAME = 'atlassian@claude-plugins-official';
  assert.equal(claude.resolvePlugin({ plugin: 'atlassian', marketplace: OFFICIAL }), BY_NAME);
  assert.equal(claude.resolvePlugin({ plugin: 'atlassian', marketplace: 'claude-plugins-official' }), BY_NAME);
  assert.equal(claude.resolvePlugin({ plugin: 'jira', marketplace: OFFICIAL }), null);
  assert.equal(claude.resolvePlugin({ source: 'https://github.com/atlassian/atlassian-mcp-server' }), null);
});

test('claude adapter: sync keeps a plugin still listed by name when its source-form declaration goes away', (t) => {
  const BY_NAME = 'atlassian@claude-plugins-official';
  const fake = fakeClaude(t);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'duplo-ai-claude-sync-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  withEnv(t, { CLAUDE_CONFIG_DIR: path.join(root, 'claude') });
  const declDir = path.join(root, 'ai.d');
  const agentOptionsFile = path.join(root, 'claude.json');
  fs.mkdirSync(declDir);
  fs.writeFileSync(agentOptionsFile, JSON.stringify({ plugins: [BY_NAME], marketplaces: [OFFICIAL] }));
  fs.writeFileSync(path.join(declDir, 'atlassian.json'), JSON.stringify({
    feature: 'atlassian',
    plugins: [{ agents: ['claude'], plugin: 'atlassian', marketplace: OFFICIAL }],
    mcp: { atlassian: { type: 'http', url: 'https://mcp.atlassian.com/v2/mcp' } },
  }));
  const fx = { adapter: claude, declDir, agentOptionsFile };

  const first = sync('claude', fx);
  assert.equal(first.failed, 0, first.lines.join('\n'));

  // atlassian's `ai` option turned off: its declaration is gone.
  fs.rmSync(path.join(declDir, 'atlassian.json'));
  fake.clearCalls();
  const second = sync('claude', fx);
  assert.equal(second.failed, 0, second.lines.join('\n'));
  assert.ok(second.lines.includes(`claude: kept plugin atlassian@${OFFICIAL} (still desired as ${BY_NAME})`),
    second.lines.join('\n'));
  assert.deepEqual(writes(fake.calls()), []);
  assert.deepEqual(fake.state().plugins, [{ id: BY_NAME, scope: 'user' }]);
  assert.deepEqual(JSON.parse(fs.readFileSync(claude.stateFile(), 'utf8')).plugins,
    [{ plugin: 'atlassian', marketplace: 'claude-plugins-official' }]);
});

test('claude adapter: names and sources starting with "-" are refused without calling claude', (t) => {
  const fake = fakeClaude(t, { marketplaces: [OFFICIAL_ENTRY] });
  const results = [
    claude.addMarketplace('--help'),
    claude.removeMarketplace('-x'),
    claude.installPlugin({ agents: ['claude'], plugin: '-h', marketplace: OFFICIAL }),
    claude.installPlugin({ agents: ['claude'], plugin: 'x', marketplace: '--scope=project' }),
    claude.removePlugin({ id: '-h@x', plugin: '-h', marketplace: 'x' }),
    claude.addMcp('-s', { type: 'http', url: 'https://example.com/mcp' }),
    claude.removeMcp('--all'),
  ];
  for (const result of results) {
    assert.equal(result.ok, false);
    assert.match(result.message, /must not start with "-"/);
  }
  assert.deepEqual(writes(fake.calls()), []);
});

test('claude adapter: removePlugin finds a plugin whose marketplace was removed by its name', (t) => {
  const fake = fakeClaude(t, {
    marketplaces: [{ name: 'acme-tools', source: 'git', url: 'https://git.example.com/acme/tools.git' }],
    plugins: [
      { id: 'atlassian@claude-plugins-official', scope: 'user' },
      { id: 'atlassian@acme-tools', scope: 'user' },
      { id: 'cc-plugin-verbs@builtin', scope: 'user' },
    ],
  });

  const result = claude.removePlugin({ id: `atlassian@${OFFICIAL}`, plugin: 'atlassian', marketplace: OFFICIAL });
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(writes(fake.calls()), [['plugin', 'uninstall', 'atlassian@claude-plugins-official', '--scope', 'user']]);

  fake.clearCalls();
  const builtin = claude.removePlugin({ id: 'cc-plugin-verbs@gone/market', plugin: 'cc-plugin-verbs', marketplace: 'gone/market' });
  assert.equal(builtin.ok, true);
  assert.equal(builtin.message, 'already removed');
  assert.deepEqual(writes(fake.calls()), []);
});
