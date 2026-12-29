'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const codex = require('../lib/adapters/codex');
const registry = require('../lib/adapters');
const { sync } = require('../lib/sync');

const OFFICIAL = 'anthropics/claude-plugins-official';
const OFFICIAL_ENTRY = {
  name: 'claude-plugins-official',
  sourceType: 'git',
  source: 'https://github.com/anthropics/claude-plugins-official.git',
};

// Puts a fake `codex` (test/fake-codex.js) first on PATH with a temp
// CODEX_HOME and the given starting state.
function fakeCodex(t, initial = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'duplo-ai-codex-'));
  const bin = path.join(dir, 'bin');
  const home = path.join(dir, 'fake');
  const codexHome = path.join(dir, 'codex-home');
  for (const d of [bin, home, codexHome]) fs.mkdirSync(d);
  fs.writeFileSync(path.join(bin, 'codex'),
    `#!${process.execPath}\nrequire(${JSON.stringify(path.join(__dirname, 'fake-codex.js'))});\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(home, 'state.json'), JSON.stringify(initial));
  fs.writeFileSync(path.join(home, 'argv.log'), '');

  const saved = { PATH: process.env.PATH, FAKE_CODEX_HOME: process.env.FAKE_CODEX_HOME, CODEX_HOME: process.env.CODEX_HOME };
  process.env.PATH = `${bin}${path.delimiter}${process.env.PATH}`;
  process.env.FAKE_CODEX_HOME = home;
  process.env.CODEX_HOME = codexHome;
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });

  return {
    dir,
    codexHome,
    config: () => {
      try {
        return fs.readFileSync(path.join(codexHome, 'config.toml'), 'utf8');
      } catch {
        return '';
      }
    },
    calls: () => fs.readFileSync(path.join(home, 'argv.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)),
    state: () => JSON.parse(fs.readFileSync(path.join(home, 'state.json'), 'utf8')),
    clearCalls: () => fs.writeFileSync(path.join(home, 'argv.log'), ''),
  };
}

// Calls that change something (not --version, list or get).
function writes(calls) {
  return calls.filter((argv) => argv[0] !== '--version' && !argv.includes('list') && !argv.includes('get'));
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

test('codex adapter: is registered as "codex"; expandsEnv is true because addMcp maps env headers itself', () => {
  assert.equal(registry.get('codex'), codex);
  assert.equal(codex.name, 'codex');
  assert.equal(codex.expandsEnv, true);
});

test('codex adapter: available() is true with codex on PATH, false without', (t) => {
  const fake = fakeCodex(t);
  assert.equal(codex.available(), true);
  assert.deepEqual(fake.calls(), [['--version']]);
  withEnv(t, { PATH: fs.mkdtempSync(path.join(fake.dir, 'empty-')) });
  assert.equal(codex.available(), false);
});

test('codex adapter: stateFile() honours CODEX_HOME, else ~/.codex', (t) => {
  withEnv(t, { CODEX_HOME: '/cfg/codex' });
  assert.equal(codex.stateFile(), '/cfg/codex/duplocloud-ai-state.json');
  process.env.CODEX_HOME = '';
  assert.equal(codex.stateFile(), path.join(os.homedir(), '.codex', 'duplocloud-ai-state.json'));
  delete process.env.CODEX_HOME;
  assert.equal(codex.stateFile(), path.join(os.homedir(), '.codex', 'duplocloud-ai-state.json'));
});

test("codex adapter: installPlugin calls 'plugin add <name>@<marketplace>'", (t) => {
  const fake = fakeCodex(t, { marketplaces: [OFFICIAL_ENTRY] });

  const bySource = codex.installPlugin({ agents: ['codex'], plugin: 'atlassian', marketplace: OFFICIAL });
  assert.equal(bySource.ok, true, bySource.message);
  const byName = codex.installPlugin({ agents: ['codex'], plugin: 'review', marketplace: 'claude-plugins-official' });
  assert.equal(byName.ok, true, byName.message);

  assert.deepEqual(writes(fake.calls()), [
    ['plugin', 'add', 'atlassian@claude-plugins-official', '--json'],
    ['plugin', 'add', 'review@claude-plugins-official', '--json'],
  ]);
});

test('codex adapter: installPlugin reports the CLI error and does not install source plugins', (t) => {
  const fake = fakeCodex(t, { marketplaces: [OFFICIAL_ENTRY] });
  const missing = codex.installPlugin({ agents: ['codex'], plugin: 'x', marketplace: 'acme-tools' });
  assert.equal(missing.ok, false);
  assert.match(missing.message, /not found in marketplace `acme-tools`/);
  const source = codex.installPlugin({ agents: ['codex'], source: 'https://github.com/atlassian/atlassian-mcp-server' });
  assert.equal(source.ok, false);
  assert.match(source.message, /marketplace/);
  assert.deepEqual(writes(fake.calls()), [['plugin', 'add', 'x@acme-tools', '--json']]);
});

test('codex adapter: bearer header maps to bearer_token_env_var', (t) => {
  const fake = fakeCodex(t);
  withEnv(t, { MCP_GITHUB_TOKEN: 'secret-value' });
  const result = codex.addMcp('github', {
    type: 'http',
    url: 'https://api.githubcopilot.com/mcp/',
    headers: { Authorization: 'Bearer ${MCP_GITHUB_TOKEN}' },
  });
  assert.equal(result.ok, true, result.message);

  assert.deepEqual(writes(fake.calls()), [[
    'mcp', 'add', 'github', '--url', 'https://api.githubcopilot.com/mcp/', '--bearer-token-env-var', 'MCP_GITHUB_TOKEN',
  ]]);
  assert.match(fake.config(), /bearer_token_env_var = "MCP_GITHUB_TOKEN"/);
  assert.doesNotMatch(fake.config() + JSON.stringify(fake.calls()), /secret-value/);
});

test('codex adapter: headersHelper is left out and the bearer header still maps', (t) => {
  const fake = fakeCodex(t);
  const result = codex.addMcp('github', {
    type: 'http',
    url: 'https://api.githubcopilot.com/mcp/',
    headers: { Authorization: 'Bearer ${MCP_GITHUB_TOKEN}' },
    headersHelper: '/usr/local/bin/gh-token --header',
  });
  assert.equal(result.ok, true, result.message);
  assert.match(fake.config(), /bearer_token_env_var = "MCP_GITHUB_TOKEN"/);
  assert.doesNotMatch(fake.config() + JSON.stringify(fake.calls()), /gh-token/);
});

test('codex adapter: other ${VAR} headers become env_http_headers, literals http_headers', (t) => {
  const fake = fakeCodex(t);
  const result = codex.addMcp('svc', {
    type: 'http',
    url: 'https://example.com/mcp',
    headers: { Authorization: 'Bearer ${MCP_A}', 'X-Api-Key': '${MCP_KEY}', 'X-Team': 'platform' },
  });
  assert.equal(result.ok, true, result.message);
  const [info] = JSON.parse(JSON.stringify([fake.config()]));
  assert.match(info, /\[mcp_servers\."svc"\.env_http_headers\]\n"X-Api-Key" = "MCP_KEY"/);
  assert.match(info, /\[mcp_servers\."svc"\.http_headers\]\n"X-Team" = "platform"/);
  assert.deepEqual(codex.existing().mcp, ['svc']);
});

test('codex adapter: Authorization ${VAR} without Bearer maps to env_http_headers', (t) => {
  const fake = fakeCodex(t);
  const result = codex.addMcp('svc', { type: 'http', url: 'https://example.com/mcp', headers: { Authorization: '${MCP_AUTH}' } });
  assert.equal(result.ok, true, result.message);
  assert.match(fake.config(), /env_http_headers\]\n"Authorization" = "MCP_AUTH"/);
  assert.doesNotMatch(fake.config(), /bearer_token_env_var/);
});

test('codex adapter: unmappable ${VAR} header is skipped with message', (t) => {
  const fake = fakeCodex(t);
  const cases = [
    { Authorization: 'Basic ${MCP_USER}' },
    { 'X-Key': 'prefix-${MCP_KEY}' },
    { 'X-Key': '${MCP_A}${MCP_B}' },
    { 'X-Key': '${MCP_KEY:-fallback}' },
    { Authorization: 'Bearer ${MCP_A}', authorization: 'Bearer ${MCP_B}' },
  ];
  for (const headers of cases) {
    const result = codex.addMcp('svc', { type: 'http', url: 'https://example.com/mcp', headers });
    assert.equal(result.ok, false, JSON.stringify(headers));
    assert.match(result.message, /^skipped mcp svc for codex/);
  }
  const url = codex.addMcp('svc', { type: 'http', url: 'https://${HOST}/mcp' });
  assert.equal(url.ok, false);
  assert.match(url.message, /^skipped/);
  assert.deepEqual(writes(fake.calls()), []);
  assert.equal(fake.config(), '');
});

test('codex adapter: stdio passes command, args and literal env; ${VAR} in them is skipped', (t) => {
  const fake = fakeCodex(t);
  assert.equal(codex.addMcp('gitkraken', { type: 'stdio', command: 'gk', args: ['mcp', '--x'], env: { A: 'b' } }).ok, true);
  assert.deepEqual(writes(fake.calls()), [['mcp', 'add', 'gitkraken', '--env', 'A=b', '--', 'gk', 'mcp', '--x']]);

  fake.clearCalls();
  assert.match(codex.addMcp('e', { type: 'stdio', command: 'gk', env: { A: '${HOME}/x' } }).message, /^skipped/);
  assert.match(codex.addMcp('a', { type: 'stdio', command: 'gk', args: ['${HOME}'] }).message, /^skipped/);
  assert.deepEqual(writes(fake.calls()), []);
});

test('codex adapter: an OAuth wait that times out still counts when the server was added', (t) => {
  const fake = fakeCodex(t, { oauthHang: true });
  const started = Date.now();
  const result = codex.addMcp('atlassian', { type: 'http', url: 'https://mcp.atlassian.com/v2/mcp' }, { timeout: 1500 });
  assert.ok(Date.now() - started < 10000);
  assert.equal(result.ok, true, result.message);
  assert.match(result.message, /codex mcp login atlassian/);
  assert.deepEqual(codex.existing().mcp, ['atlassian']);
  assert.ok(fake.config().includes('https://mcp.atlassian.com/v2/mcp'));
});

test('codex adapter: a failed add that left nothing behind is a failure', (t) => {
  fakeCodex(t);
  const result = codex.addMcp('bad name', { type: 'http', url: 'https://example.com/mcp' });
  assert.equal(result.ok, false);
  assert.match(result.message, /invalid server name/);
});

test('codex adapter: headers Codex does not read back restore the config', (t) => {
  const fake = fakeCodex(t, { hideHeaders: true });
  const result = codex.addMcp('svc', { type: 'http', url: 'https://example.com/mcp', headers: { 'X-Key': '${MCP_KEY}' } });
  assert.equal(result.ok, false);
  assert.match(result.message, /restored config.toml/);
  assert.deepEqual(codex.existing().mcp, []);
  assert.deepEqual(writes(fake.calls()).map((argv) => argv.slice(0, 3)), [['mcp', 'add', 'svc']]);
});

test('codex adapter: existing() with nothing configured', (t) => {
  fakeCodex(t);
  assert.deepEqual(codex.existing(), { marketplaces: [], plugins: [], mcp: [] });
});

test('codex adapter: existing() lists marketplaces and plugins by name and by source; mcp servers by name', (t) => {
  const fake = fakeCodex(t, {
    marketplaces: [OFFICIAL_ENTRY, { name: 'acme-tools', sourceType: 'git', source: 'git@git.example.com:acme/tools.git' }],
    plugins: [
      { pluginId: 'atlassian@claude-plugins-official', name: 'atlassian', marketplaceName: 'claude-plugins-official' },
      { pluginId: 'review@acme-tools', name: 'review', marketplaceName: 'acme-tools' },
    ],
  });
  fs.writeFileSync(path.join(fake.codexHome, 'config.toml'),
    '[mcp_servers.mine]\nurl = "https://example.com/mcp"\n\n[mcp_servers.loc]\ncommand = "npx"\nargs = ["-y", "foo"]\n');

  const have = codex.existing();
  for (const id of ['claude-plugins-official', OFFICIAL, 'https://github.com/anthropics/claude-plugins-official',
    'https://github.com/anthropics/claude-plugins-official.git', 'acme-tools', 'git@git.example.com:acme/tools.git']) {
    assert.ok(have.marketplaces.includes(id), `marketplaces should include ${id}: ${have.marketplaces}`);
  }
  for (const id of ['atlassian@claude-plugins-official', `atlassian@${OFFICIAL}`, 'review@acme-tools']) {
    assert.ok(have.plugins.includes(id), `plugins should include ${id}: ${have.plugins}`);
  }
  assert.deepEqual(have.mcp.sort(), ['loc', 'mine']);
});

test('codex adapter: list output that is not the expected shape is an error, never "nothing installed"', (t) => {
  const fake = fakeCodex(t, {
    wrapLists: true,
    marketplaces: [OFFICIAL_ENTRY],
    plugins: [{ pluginId: 'atlassian@claude-plugins-official', name: 'atlassian', marketplaceName: 'claude-plugins-official' }],
  });
  assert.throws(() => codex.existing(), /not the expected/);
  const ref = { id: `atlassian@${OFFICIAL}`, plugin: 'atlassian', marketplace: OFFICIAL };
  const removed = codex.removePlugin(ref);
  assert.equal(removed.ok, false);
  assert.match(removed.message, /not the expected/);
  assert.equal(codex.removeMarketplace(OFFICIAL).ok, false);
  assert.equal(codex.installPlugin({ agents: ['codex'], ...ref }).ok, false);
  assert.throws(() => codex.resolvePlugin(ref), /not the expected/);
  assert.deepEqual(writes(fake.calls()), []);
});

test('codex adapter: mcp list that is not an array is an error', (t) => {
  fakeCodex(t, { wrapLists: true });
  assert.throws(() => codex.existing(), /not the expected/);
});

test('codex adapter: existing() throws when the CLI fails', (t) => {
  fakeCodex(t, { fail: ['plugin list'] });
  assert.throws(() => codex.existing(), /plugin list/);
});

test('codex adapter: addMarketplace calls plugin marketplace add <src> --json', (t) => {
  const fake = fakeCodex(t);
  assert.equal(codex.addMarketplace(OFFICIAL).ok, true);
  assert.deepEqual(writes(fake.calls()), [['plugin', 'marketplace', 'add', OFFICIAL, '--json']]);
  assert.equal(fake.state().marketplaces[0].name, 'claude-plugins-official');
});

test('codex adapter: a failing command returns ok false with its error', (t) => {
  fakeCodex(t, { fail: ['plugin marketplace add'] });
  const result = codex.addMarketplace(OFFICIAL);
  assert.equal(result.ok, false);
  assert.match(result.message, /exploded/);
  assert.doesNotMatch(result.message, /^Error:/);
});

test('codex adapter: removePlugin removes by marketplace name', (t) => {
  const fake = fakeCodex(t, {
    marketplaces: [OFFICIAL_ENTRY],
    plugins: [{ pluginId: 'atlassian@claude-plugins-official', name: 'atlassian', marketplaceName: 'claude-plugins-official' }],
  });
  const result = codex.removePlugin({ id: `atlassian@${OFFICIAL}`, plugin: 'atlassian', marketplace: OFFICIAL });
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(writes(fake.calls()), [['plugin', 'remove', 'atlassian@claude-plugins-official', '--json']]);
  assert.deepEqual(fake.state().plugins, []);
});

test('codex adapter: removing what is already gone is ok', (t) => {
  fakeCodex(t, { marketplaces: [OFFICIAL_ENTRY] });
  assert.equal(codex.removePlugin({ id: `atlassian@${OFFICIAL}`, plugin: 'atlassian', marketplace: OFFICIAL }).ok, true);
  assert.equal(codex.removePlugin({ id: 'x@gone/market', plugin: 'x', marketplace: 'gone/market' }).ok, true);
  assert.equal(codex.removePlugin({ id: 'https://example.com/p', source: 'https://example.com/p' }).ok, true);
  assert.equal(codex.removeMcp('github').ok, true);
  assert.equal(codex.removeMarketplace('acme/tools').ok, true);
});

test('codex adapter: removeMcp calls mcp remove <name>, including its header tables', (t) => {
  const fake = fakeCodex(t);
  codex.addMcp('svc', { type: 'http', url: 'https://example.com/mcp', headers: { 'X-Key': '${MCP_KEY}' } });
  codex.addMcp('mine', { type: 'http', url: 'https://example.com/other', headers: { Authorization: 'Bearer ${MCP_T}' } });
  fake.clearCalls();
  assert.equal(codex.removeMcp('svc').ok, true);
  assert.deepEqual(writes(fake.calls()), [['mcp', 'remove', 'svc']]);
  assert.deepEqual(codex.existing().mcp, ['mine']);
  assert.doesNotMatch(fake.config(), /svc/);
});

test('codex adapter: removeMarketplace removes it by name, keeps one a plugin still uses', (t) => {
  const fake = fakeCodex(t, { marketplaces: [OFFICIAL_ENTRY] });
  const result = codex.removeMarketplace(OFFICIAL);
  assert.equal(result.ok, true, result.message);
  assert.doesNotMatch(result.message, /^kept/);
  assert.deepEqual(writes(fake.calls()), [['plugin', 'marketplace', 'remove', 'claude-plugins-official', '--json']]);

  const kept = fakeCodex(t, {
    marketplaces: [OFFICIAL_ENTRY],
    plugins: [{ pluginId: 'mine@claude-plugins-official', name: 'mine', marketplaceName: 'claude-plugins-official' }],
  });
  const keptResult = codex.removeMarketplace(OFFICIAL);
  assert.equal(keptResult.message, 'kept: still used by mine@claude-plugins-official');
  assert.deepEqual(writes(kept.calls()), []);
});

test('codex adapter: resolvePlugin maps name and source forms to the installed id', (t) => {
  fakeCodex(t, {
    marketplaces: [OFFICIAL_ENTRY],
    plugins: [{ pluginId: 'atlassian@claude-plugins-official', name: 'atlassian', marketplaceName: 'claude-plugins-official' }],
  });
  const BY_NAME = 'atlassian@claude-plugins-official';
  assert.equal(codex.resolvePlugin({ plugin: 'atlassian', marketplace: OFFICIAL }), BY_NAME);
  assert.equal(codex.resolvePlugin({ plugin: 'atlassian', marketplace: 'claude-plugins-official' }), BY_NAME);
  assert.equal(codex.resolvePlugin({ plugin: 'jira', marketplace: OFFICIAL }), null);
  assert.equal(codex.resolvePlugin({ source: 'https://github.com/atlassian/atlassian-mcp-server' }), null);
});

test('codex adapter: names and sources starting with "-" are refused without calling codex', (t) => {
  const fake = fakeCodex(t, { marketplaces: [OFFICIAL_ENTRY] });
  const results = [
    codex.addMarketplace('--help'),
    codex.removeMarketplace('-x'),
    codex.installPlugin({ agents: ['codex'], plugin: '-h', marketplace: OFFICIAL }),
    codex.installPlugin({ agents: ['codex'], plugin: 'x', marketplace: '--json' }),
    codex.removePlugin({ id: '-h@x', plugin: '-h', marketplace: 'x' }),
    codex.addMcp('-s', { type: 'http', url: 'https://example.com/mcp' }),
    codex.addMcp('s', { type: 'http', url: '--oauth-resource' }),
    codex.addMcp('s', { type: 'stdio', command: '-rf' }),
    codex.removeMcp('--all'),
  ];
  for (const result of results) {
    assert.equal(result.ok, false);
    assert.match(result.message, /must not start with "-"/);
  }
  assert.deepEqual(writes(fake.calls()), []);
});

test("codex adapter: a user's pre-existing entries are never owned or touched by sync", (t) => {
  const fake = fakeCodex(t, {
    marketplaces: [OFFICIAL_ENTRY],
    plugins: [{ pluginId: 'atlassian@claude-plugins-official', name: 'atlassian', marketplaceName: 'claude-plugins-official' }],
  });
  fs.writeFileSync(path.join(fake.codexHome, 'config.toml'), '[mcp_servers.github]\nurl = "https://mine.example.com/mcp"\n');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'duplo-ai-codex-sync-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const declDir = path.join(root, 'ai.d');
  fs.mkdirSync(declDir);
  fs.writeFileSync(path.join(declDir, 'x.json'), JSON.stringify({
    feature: 'x',
    plugins: [{ agents: ['codex'], plugin: 'atlassian', marketplace: OFFICIAL }],
  }));
  fs.writeFileSync(path.join(declDir, 'github.json'), JSON.stringify({
    feature: 'github',
    mcp: { github: { type: 'http', url: 'https://api.githubcopilot.com/mcp/' } },
  }));
  const fx = { adapter: codex, declDir, agentOptionsFile: path.join(root, 'codex.json') };

  const first = sync('codex', fx);
  assert.equal(first.failed, 0, first.lines.join('\n'));
  assert.deepEqual(writes(fake.calls()), []);
  assert.equal(fs.existsSync(codex.stateFile()), false, 'nothing owned, so no state is written');

  fs.rmSync(declDir, { recursive: true });
  fs.mkdirSync(declDir);
  const second = sync('codex', fx);
  assert.equal(second.failed, 0, second.lines.join('\n'));
  assert.deepEqual(writes(fake.calls()), []);
  assert.equal(fake.state().plugins.length, 1);
  assert.match(fake.config(), /mine\.example\.com/);
});

test('codex adapter: sync with unreadable list output changes and owns nothing', (t) => {
  const fake = fakeCodex(t, { wrapLists: true, marketplaces: [OFFICIAL_ENTRY] });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'duplo-ai-codex-sync-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const agentOptionsFile = path.join(root, 'codex.json');
  fs.writeFileSync(agentOptionsFile, JSON.stringify({ plugins: ['atlassian@claude-plugins-official'], marketplaces: [OFFICIAL] }));
  const report = sync('codex', { adapter: codex, declDir: path.join(root, 'ai.d'), agentOptionsFile });
  assert.equal(report.failed, 1);
  assert.match(report.lines.join('\n'), /cannot read existing codex config/);
  assert.deepEqual(writes(fake.calls()), []);
  assert.equal(fs.existsSync(codex.stateFile()), false);
});

test('codex adapter: sync installs once, then is up to date, then prunes only what it owns', (t) => {
  const fake = fakeCodex(t, { catalog: { 'claude-plugins-official': ['atlassian'] } });
  fs.writeFileSync(path.join(fake.codexHome, 'config.toml'), '[mcp_servers.mine]\nurl = "https://example.com/mcp"\n');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'duplo-ai-codex-sync-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const declDir = path.join(root, 'ai.d');
  fs.mkdirSync(declDir);
  fs.writeFileSync(path.join(declDir, 'atlassian.json'), JSON.stringify({
    feature: 'atlassian',
    plugins: [{ agents: ['codex'], plugin: 'atlassian', marketplace: OFFICIAL }],
    mcp: { atlassian: { type: 'http', url: 'https://mcp.atlassian.com/v2/mcp' } },
  }));
  fs.writeFileSync(path.join(declDir, 'github.json'), JSON.stringify({
    feature: 'github',
    mcp: {
      github: {
        type: 'http',
        url: 'https://api.githubcopilot.com/mcp/',
        headers: { Authorization: 'Bearer ${MCP_GITHUB_TOKEN}', 'X-Key': '${MCP_KEY}' },
      },
    },
  }));
  const fx = { adapter: codex, declDir, agentOptionsFile: path.join(root, 'codex.json') };

  const first = sync('codex', fx);
  assert.equal(first.failed, 0, first.lines.join('\n'));
  assert.equal(first.changed, 3, first.lines.join('\n'));
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(codex.stateFile(), 'utf8')).mcp), ['github']);

  const second = sync('codex', fx);
  assert.equal(second.failed, 0, second.lines.join('\n'));
  assert.equal(second.changed, 0, second.lines.join('\n'));

  fs.rmSync(path.join(declDir, 'atlassian.json'));
  fs.rmSync(path.join(declDir, 'github.json'));
  const third = sync('codex', fx);
  assert.equal(third.failed, 0, third.lines.join('\n'));
  assert.equal(third.changed, 3, third.lines.join('\n'));
  assert.deepEqual(fake.state().marketplaces, []);
  assert.deepEqual(fake.state().plugins, []);
  assert.deepEqual(codex.existing().mcp, ['mine']);
});

test('codex adapter: a verification failure restores config.toml byte for byte', (t) => {
  const fake = fakeCodex(t, { hideHeaders: true });
  const original = '# mine\n[mcp_servers.mine]\nurl = "https://example.com/mcp"'; // no trailing newline
  fs.writeFileSync(path.join(fake.codexHome, 'config.toml'), original);
  const result = codex.addMcp('svc', { type: 'http', url: 'https://example.com/other', headers: { 'X-Key': '${MCP_KEY}' } });
  assert.equal(result.ok, false);
  assert.equal(fake.config(), original);
});

test('codex adapter: a symlinked config.toml stays a symlink and keeps its mode', (t) => {
  const fake = fakeCodex(t);
  const real = path.join(fake.dir, 'dotfiles', 'codex.toml');
  fs.mkdirSync(path.dirname(real));
  fs.writeFileSync(real, '[mcp_servers.mine]\nurl = "https://example.com/mcp"\n', { mode: 0o640 });
  fs.chmodSync(real, 0o640);
  const link = path.join(fake.codexHome, 'config.toml');
  fs.symlinkSync(real, link);

  const result = codex.addMcp('svc', { type: 'http', url: 'https://example.com/other', headers: { 'X-Key': '${MCP_KEY}' } });
  assert.equal(result.ok, true, result.message);
  assert.ok(fs.lstatSync(link).isSymbolicLink());
  assert.match(fs.readFileSync(real, 'utf8'), /env_http_headers\]\n"X-Key" = "MCP_KEY"/);
  assert.equal(fs.statSync(real).mode & 0o7777, 0o640);
  assert.deepEqual(fs.readdirSync(path.dirname(real)), ['codex.toml']);
});

test('codex adapter: lone surrogates in a literal header are skipped', (t) => {
  const fake = fakeCodex(t);
  const result = codex.addMcp('svc', { type: 'http', url: 'https://example.com/mcp', headers: { 'X-A': 'bad\ud800' } });
  assert.equal(result.ok, false);
  assert.match(result.message, /^skipped/);
  assert.deepEqual(writes(fake.calls()), []);
  assert.equal(codex.addMcp('svc', { type: 'http', url: 'https://example.com/mcp', headers: { 'X-A': 'ok😀' } }).ok, true);
});

test('codex adapter: addMarketplace for a marketplace Codex already had is ok but not owned', (t) => {
  fakeCodex(t, { marketplaces: [OFFICIAL_ENTRY] });
  const had = codex.addMarketplace(OFFICIAL);
  assert.equal(had.ok, true);
  assert.equal(had.owned, false);
  const fresh = codex.addMarketplace('acme/tools');
  assert.equal(fresh.ok, true);
  assert.notEqual(fresh.owned, false);
});

test('codex adapter: sync does not own a marketplace Codex already had', (t) => {
  fakeCodex(t, { marketplaces: [OFFICIAL_ENTRY] });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'duplo-ai-codex-sync-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const agentOptionsFile = path.join(root, 'codex.json');
  // `@ref` is not echoed by Codex's list, so existing() cannot match it.
  fs.writeFileSync(agentOptionsFile, JSON.stringify({ marketplaces: [`${OFFICIAL}@main`] }));
  const report = sync('codex', { adapter: codex, declDir: path.join(root, 'ai.d'), agentOptionsFile });
  assert.equal(report.failed, 0, report.lines.join('\n'));
  assert.match(report.lines.join('\n'), /already present; not taking ownership/);
  assert.equal(report.changed, 0);
  assert.equal(fs.existsSync(codex.stateFile()), false);
});
