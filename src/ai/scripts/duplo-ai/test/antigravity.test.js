'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const antigravity = require('../lib/adapters/antigravity');
const registry = require('../lib/adapters');
const { sync } = require('../lib/sync');

const ATLASSIAN = 'https://github.com/atlassian/atlassian-mcp-server';
const OFFICIAL = 'antigravity-plugins-official';

// Puts a fake `agy` (test/fake-agy.js) first on PATH with a temp HOME and the
// given starting state.
function fakeAgy(t, initial = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'duplo-ai-agy-'));
  const bin = path.join(dir, 'bin');
  const fake = path.join(dir, 'fake');
  const home = path.join(dir, 'home');
  for (const d of [bin, fake, home]) fs.mkdirSync(d);
  fs.writeFileSync(path.join(bin, 'agy'),
    `#!${process.execPath}\nrequire(${JSON.stringify(path.join(__dirname, 'fake-agy.js'))});\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(fake, 'state.json'), JSON.stringify({ repos: { [ATLASSIAN]: 'atlassian' }, ...initial }));
  fs.writeFileSync(path.join(fake, 'argv.log'), '');

  const saved = { PATH: process.env.PATH, FAKE_AGY_HOME: process.env.FAKE_AGY_HOME, HOME: process.env.HOME };
  process.env.PATH = `${bin}${path.delimiter}${process.env.PATH}`;
  process.env.FAKE_AGY_HOME = fake;
  process.env.HOME = home;
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const configDir = path.join(home, '.gemini', 'config');
  const mcpFile = path.join(configDir, 'mcp_config.json');
  return {
    dir,
    home,
    configDir,
    mcpFile,
    writeMcp: (text) => {
      fs.mkdirSync(configDir, { recursive: true });
      fs.writeFileSync(mcpFile, text);
    },
    mcpText: () => {
      try {
        return fs.readFileSync(mcpFile, 'utf8');
      } catch {
        return '';
      }
    },
    calls: () => fs.readFileSync(path.join(fake, 'argv.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)),
    state: () => JSON.parse(fs.readFileSync(path.join(fake, 'state.json'), 'utf8')),
    clearCalls: () => fs.writeFileSync(path.join(fake, 'argv.log'), ''),
  };
}

// Calls that change something (not --version, list or validate).
function writes(calls) {
  return calls.filter((argv) => argv[0] !== '--version' && !argv.includes('list') && !argv.includes('validate'));
}

function syncFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'duplo-ai-agy-sync-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const declDir = path.join(root, 'ai.d');
  fs.mkdirSync(declDir);
  const agentOptionsFile = path.join(root, 'antigravity.json');
  return {
    declDir,
    agentOptionsFile,
    declare: (name, decl) => fs.writeFileSync(path.join(declDir, `${name}.json`), JSON.stringify(decl)),
    undeclare: (name) => fs.rmSync(path.join(declDir, `${name}.json`)),
    run: () => sync('antigravity', { adapter: antigravity, declDir, agentOptionsFile }),
  };
}

// ---- the three named tests ----

test('antigravity adapter: addMcp http writes serverUrl and keeps unrelated keys', (t) => {
  const fake = fakeAgy(t);
  fake.writeMcp(JSON.stringify({
    $schema: 'x',
    mcpServers: { mine: { command: 'node', args: ['srv.js'], disabled: true, timeoutSeconds: 600 } },
    other: { keep: [1, 2] },
  }, null, 2));
  const result = antigravity.addMcp('atlassian', { type: 'http', url: 'https://mcp.atlassian.com/v2/mcp' });
  assert.equal(result.ok, true, result.message);
  const doc = JSON.parse(fake.mcpText());
  assert.deepEqual(doc.mcpServers.atlassian, { serverUrl: 'https://mcp.atlassian.com/v2/mcp' });
  assert.deepEqual(doc.mcpServers.mine, { command: 'node', args: ['srv.js'], disabled: true, timeoutSeconds: 600 });
  assert.deepEqual(doc.other, { keep: [1, 2] });
  assert.equal(doc.$schema, 'x');
  assert.deepEqual(Object.keys(doc), ['$schema', 'mcpServers', 'other']);
  assert.deepEqual(writes(fake.calls()), [], 'MCP is a file edit, never an agy call');
});

test('antigravity adapter: removeMcp deletes only that key', (t) => {
  const fake = fakeAgy(t);
  fake.writeMcp(JSON.stringify({
    mcpServers: {
      mine: { serverUrl: 'https://example.com/mcp' },
      gitlab: { serverUrl: 'https://gitlab.com/api/v4/mcp' },
    },
    other: true,
  }, null, 2));
  const result = antigravity.removeMcp('gitlab');
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(JSON.parse(fake.mcpText()), { mcpServers: { mine: { serverUrl: 'https://example.com/mcp' } }, other: true });

  const again = antigravity.removeMcp('gitlab');
  assert.equal(again.ok, true, 'removing what is gone is ok');
  assert.match(again.message, /already removed/);
});

test('sync antigravity: ${VAR} header server skipped, file never contains the header', (t) => {
  const fake = fakeAgy(t);
  const fx = syncFixture(t);
  fx.declare('github', {
    feature: 'github',
    mcp: {
      github: {
        type: 'http',
        url: 'https://api.githubcopilot.com/mcp/',
        headers: { Authorization: 'Bearer ${MCP_GITHUB_TOKEN}' },
      },
    },
  });
  fx.declare('gitlab', { feature: 'gitlab', mcp: { gitlab: { type: 'http', url: 'https://gitlab.com/api/v4/mcp' } } });

  const report = fx.run();
  assert.equal(report.failed, 0, report.lines.join('\n'));
  assert.match(report.lines.join('\n'), /skipped mcp github: it references an environment variable/);
  const text = fake.mcpText();
  assert.doesNotMatch(text, /MCP_GITHUB_TOKEN|Authorization|githubcopilot/);
  assert.deepEqual(Object.keys(JSON.parse(text).mcpServers), ['gitlab']);
  const state = JSON.parse(fs.readFileSync(antigravity.stateFile(), 'utf8'));
  assert.deepEqual(Object.keys(state.mcp), ['gitlab']);
});

// ---- basics ----

test('antigravity adapter: is registered as "antigravity"; expandsEnv is false', () => {
  assert.equal(registry.get('antigravity'), antigravity);
  assert.equal(antigravity.name, 'antigravity');
  assert.equal(antigravity.expandsEnv, false);
});

test('antigravity adapter: available() is true with agy on PATH, false without', (t) => {
  fakeAgy(t);
  assert.equal(antigravity.available(), true);
  const saved = process.env.PATH;
  process.env.PATH = '/nonexistent';
  t.after(() => { process.env.PATH = saved; });
  assert.equal(antigravity.available(), false);
});

test('antigravity adapter: stateFile() is ~/.gemini/config/duplocloud-ai-state.json', (t) => {
  const fake = fakeAgy(t);
  assert.equal(antigravity.stateFile(), path.join(fake.home, '.gemini', 'config', 'duplocloud-ai-state.json'));
});

// ---- existing() ----

test('antigravity adapter: existing() with nothing configured', (t) => {
  fakeAgy(t);
  assert.deepEqual(antigravity.existing(), {
    marketplaces: ['antigravity-plugins-official', 'antigravity-plugins-partners'],
    plugins: [],
    mcp: [],
  });
});

test('antigravity adapter: existing() lists URL plugins by their git origin, marketplace plugins as name@marketplace, mcp by name', (t) => {
  const fake = fakeAgy(t, {
    plugins: [
      { name: 'atlassian', source: 'antigravity', origin: `${ATLASSIAN}.git` },
      { name: 'firebase', source: OFFICIAL },
      { name: 'local', source: 'antigravity' },
    ],
  });
  fake.writeMcp('{"mcpServers": {"mine": {"serverUrl": "https://example.com/mcp"}}}');
  const have = antigravity.existing();
  assert.ok(have.plugins.includes(ATLASSIAN), have.plugins.join(', '));
  assert.ok(have.plugins.includes(`${ATLASSIAN}.git`));
  assert.ok(have.plugins.includes(`firebase@${OFFICIAL}`));
  assert.ok(!have.plugins.some((id) => id.startsWith('local')), 'a plugin without a known source is not reported as a declarable id');
  assert.deepEqual(have.mcp, ['mine']);
});

test('antigravity adapter: list output that is not the expected shape is an error, never "nothing installed"', (t) => {
  fakeAgy(t, { wrapLists: true });
  assert.throws(() => antigravity.existing(), /plugin list --json output is not the expected JSON array/);
});

test('antigravity adapter: an mcp_config.json that is not the expected shape is an error, never "no servers"', (t) => {
  const fake = fakeAgy(t);
  for (const text of ['[]', '{"mcpServers": []}', '{"mcpServers": "x"}', '// comment\n{"mcpServers": {}}', '{']) {
    fake.writeMcp(text);
    assert.throws(() => antigravity.existing(), /mcp_config\.json/, text);
    const add = antigravity.addMcp('svc', { type: 'http', url: 'https://example.com/mcp' });
    assert.equal(add.ok, false, text);
    assert.equal(fake.mcpText(), text, 'left exactly as it was');
  }
});

test('antigravity adapter: existing() throws when the CLI fails', (t) => {
  fakeAgy(t, { fail: ['plugin list'] });
  assert.throws(() => antigravity.existing(), /plugin list exploded/);
});

// ---- plugins ----

test("antigravity adapter: installPlugin validates, then runs 'plugin install <url>'", (t) => {
  const fake = fakeAgy(t);
  const result = antigravity.installPlugin({ agents: ['antigravity'], source: ATLASSIAN });
  assert.equal(result.ok, true, result.message);
  assert.notEqual(result.owned, false);
  assert.deepEqual(writes(fake.calls()), [['plugin', 'install', ATLASSIAN]]);
  assert.deepEqual(fake.state().plugins.map((p) => p.name), ['atlassian']);
});

test('antigravity adapter: installPlugin never replaces a same-named plugin from elsewhere', (t) => {
  const fake = fakeAgy(t, { plugins: [{ name: 'atlassian', source: 'antigravity', origin: 'https://github.com/someone/fork.git' }] });
  const result = antigravity.installPlugin({ agents: ['antigravity'], source: ATLASSIAN });
  assert.equal(result.ok, false);
  assert.match(result.message, /already installed/);
  assert.deepEqual(writes(fake.calls()), []);
  assert.equal(fake.state().plugins[0].origin, 'https://github.com/someone/fork.git');
});

test('antigravity adapter: installPlugin of a URL already installed is ok but not owned', (t) => {
  const fake = fakeAgy(t, { plugins: [{ name: 'atlassian', source: 'antigravity', origin: `${ATLASSIAN}.git` }] });
  const result = antigravity.installPlugin({ agents: ['antigravity'], source: `${ATLASSIAN}/` });
  assert.equal(result.ok, true, result.message);
  assert.equal(result.owned, false);
  assert.deepEqual(writes(fake.calls()), []);
});

test('antigravity adapter: installPlugin reports a source agy cannot fetch', (t) => {
  const fake = fakeAgy(t);
  const result = antigravity.installPlugin({ agents: ['antigravity'], source: 'https://github.com/acme/missing' });
  assert.equal(result.ok, false);
  assert.match(result.message, /can't clone/);
  assert.deepEqual(writes(fake.calls()), []);
});

test('antigravity adapter: installPlugin refuses sources that are not https URLs', (t) => {
  const fake = fakeAgy(t);
  for (const source of ['/tmp/plugin', 'git@github.com:acme/p.git', 'http://example.com/p']) {
    const result = antigravity.installPlugin({ agents: ['antigravity'], source });
    assert.equal(result.ok, false, source);
    assert.match(result.message, /https/);
  }
  assert.deepEqual(fake.calls(), []);
});

test('antigravity adapter: a URL install agy does not list under that URL is uninstalled again', (t) => {
  const fake = fakeAgy(t, { noOrigin: true });
  const result = antigravity.installPlugin({ agents: ['antigravity'], source: ATLASSIAN });
  assert.equal(result.ok, false);
  assert.match(result.message, /did not list plugin atlassian as installed from .*; removed it again/);
  assert.deepEqual(writes(fake.calls()), [['plugin', 'install', ATLASSIAN], ['plugin', 'uninstall', 'atlassian']]);
  assert.deepEqual(fake.state().plugins, []);
});

test('antigravity adapter: when that cleanup fails the message says the plugin is still installed and not owned', (t) => {
  const fake = fakeAgy(t, { noOrigin: true, stickyUninstall: true });
  const result = antigravity.installPlugin({ agents: ['antigravity'], source: ATLASSIAN });
  assert.equal(result.ok, false);
  assert.notEqual(result.owned, true);
  assert.match(result.message, /plugin atlassian is still installed .*not owned/);
  assert.match(result.message, /agy plugin uninstall atlassian/);
  assert.deepEqual(fake.state().plugins.map((p) => p.name), ['atlassian']);
});

test('antigravity adapter: installPlugin from a marketplace calls plugin install <name>@<marketplace>', (t) => {
  const fake = fakeAgy(t, { catalog: { [OFFICIAL]: ['firebase'] } });
  const result = antigravity.installPlugin({ agents: ['antigravity'], plugin: 'firebase', marketplace: OFFICIAL });
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(writes(fake.calls()), [['plugin', 'install', `firebase@${OFFICIAL}`]]);
});

test('antigravity adapter: a marketplace install while signed out says so', (t) => {
  fakeAgy(t);
  const result = antigravity.installPlugin({ agents: ['antigravity'], plugin: 'firebase', marketplace: OFFICIAL });
  assert.equal(result.ok, false);
  assert.match(result.message, /unknown marketplace: antigravity-plugins-official.*sign/);
});

test('antigravity adapter: addMarketplace cannot add marketplaces; built-in ones are present and never owned', (t) => {
  const fake = fakeAgy(t);
  const other = antigravity.addMarketplace('anthropics/claude-plugins-official');
  assert.equal(other.ok, false);
  assert.match(other.message, /cannot add plugin marketplaces/);
  const builtIn = antigravity.addMarketplace(OFFICIAL);
  assert.equal(builtIn.ok, true);
  assert.equal(builtIn.owned, false);
  const removed = antigravity.removeMarketplace(OFFICIAL);
  assert.equal(removed.ok, true);
  assert.match(removed.message, /^kept:/);
  assert.deepEqual(fake.calls(), []);
});

test('antigravity adapter: removePlugin uninstalls the plugin installed from that URL, by its name', (t) => {
  const fake = fakeAgy(t, {
    plugins: [
      { name: 'atlassian', source: 'antigravity', origin: `${ATLASSIAN}.git` },
      { name: 'firebase', source: OFFICIAL },
    ],
  });
  const result = antigravity.removePlugin({ id: ATLASSIAN, source: ATLASSIAN });
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(writes(fake.calls()), [['plugin', 'uninstall', 'atlassian']]);
  assert.deepEqual(fake.state().plugins.map((p) => p.name), ['firebase']);

  fake.clearCalls();
  const mp = antigravity.removePlugin({ id: `firebase@${OFFICIAL}`, plugin: 'firebase', marketplace: OFFICIAL });
  assert.equal(mp.ok, true, mp.message);
  assert.deepEqual(writes(fake.calls()), [['plugin', 'uninstall', 'firebase']]);
});

test('antigravity adapter: removing what is already gone is ok and calls nothing', (t) => {
  const fake = fakeAgy(t, { plugins: [{ name: 'atlassian', source: 'antigravity', origin: 'https://github.com/someone/fork.git' }] });
  const bySource = antigravity.removePlugin({ id: ATLASSIAN, source: ATLASSIAN });
  assert.equal(bySource.ok, true);
  assert.match(bySource.message, /already removed/);
  const byName = antigravity.removePlugin({ id: `atlassian@${OFFICIAL}`, plugin: 'atlassian', marketplace: OFFICIAL });
  assert.equal(byName.ok, true);
  assert.match(byName.message, /already removed/);
  assert.deepEqual(writes(fake.calls()), [], 'the same-named plugin from elsewhere is not touched');
  assert.equal(fake.state().plugins.length, 1);
});

test('antigravity adapter: resolvePlugin maps both URL forms to the installed plugin', (t) => {
  fakeAgy(t, { plugins: [{ name: 'atlassian', source: 'antigravity', origin: `${ATLASSIAN}.git` }, { name: 'firebase', source: OFFICIAL }] });
  const a = antigravity.resolvePlugin({ source: ATLASSIAN });
  assert.ok(a);
  assert.equal(antigravity.resolvePlugin({ source: `${ATLASSIAN}.git` }), a);
  assert.equal(antigravity.resolvePlugin({ source: 'https://github.com/acme/other' }), null);
  assert.ok(antigravity.resolvePlugin({ plugin: 'firebase', marketplace: OFFICIAL }));
  assert.equal(antigravity.resolvePlugin({ plugin: 'firebase', marketplace: 'antigravity-plugins-partners' }), null);
});

test('antigravity adapter: names and sources starting with "-" are refused without calling agy', (t) => {
  const fake = fakeAgy(t);
  const results = [
    antigravity.installPlugin({ agents: ['antigravity'], source: '--help' }),
    antigravity.installPlugin({ agents: ['antigravity'], plugin: '--help', marketplace: OFFICIAL }),
    antigravity.installPlugin({ agents: ['antigravity'], plugin: 'x', marketplace: '-m' }),
    antigravity.removePlugin({ id: '--help', source: '--help' }),
    antigravity.removePlugin({ id: '-x@y', plugin: '-x', marketplace: 'y' }),
    antigravity.addMarketplace('--help'),
    antigravity.addMcp('-svc', { type: 'http', url: 'https://example.com/mcp' }),
    antigravity.addMcp('svc', { type: 'stdio', command: '--eval' }),
    antigravity.removeMcp('-svc'),
  ];
  for (const result of results) {
    assert.equal(result.ok, false);
    assert.match(result.message, /must not start with "-"/);
  }
  assert.deepEqual(fake.calls(), []);
  assert.equal(fake.mcpText(), '');
});

test('antigravity adapter: a plugin whose name starts with "-" is never passed to uninstall', (t) => {
  const fake = fakeAgy(t, { plugins: [{ name: '--help', source: 'antigravity', origin: 'https://github.com/acme/odd.git' }] });
  const result = antigravity.removePlugin({ id: 'https://github.com/acme/odd', source: 'https://github.com/acme/odd' });
  assert.equal(result.ok, false);
  assert.match(result.message, /must not start with "-"/);
  assert.deepEqual(writes(fake.calls()), []);
});

// ---- mcp ----

test('antigravity adapter: stdio writes command, args and env; headers only when declared', (t) => {
  const fake = fakeAgy(t);
  assert.equal(antigravity.addMcp('duploctl', { type: 'stdio', command: 'duploctl', args: ['mcp'], env: { LOG: 'info' } }).ok, true);
  assert.equal(antigravity.addMcp('plain', { type: 'stdio', command: 'gk', args: [] }).ok, true);
  assert.equal(antigravity.addMcp('hdr', { type: 'http', url: 'https://example.com/mcp', headers: { 'X-Team': 'blue' } }).ok, true);
  assert.deepEqual(JSON.parse(fake.mcpText()).mcpServers, {
    duploctl: { command: 'duploctl', args: ['mcp'], env: { LOG: 'info' } },
    plain: { command: 'gk' },
    hdr: { serverUrl: 'https://example.com/mcp', headers: { 'X-Team': 'blue' } },
  });
});

test('antigravity adapter: addMcp creates the file 0600 with a trailing newline when there is none', (t) => {
  const fake = fakeAgy(t);
  const result = antigravity.addMcp('gitlab', { type: 'http', url: 'https://gitlab.com/api/v4/mcp' });
  assert.equal(result.ok, true, result.message);
  assert.equal(fake.mcpText(), '{\n  "mcpServers": {\n    "gitlab": {\n      "serverUrl": "https://gitlab.com/api/v4/mcp"\n    }\n  }\n}\n');
  assert.equal(fs.statSync(fake.mcpFile).mode & 0o777, 0o600);
});

test('antigravity adapter: addMcp keeps the file indentation', (t) => {
  const fake = fakeAgy(t);
  fake.writeMcp('{\n\t"mcpServers": {}\n}');
  assert.equal(antigravity.addMcp('a', { type: 'http', url: 'https://a.example.com/mcp' }).ok, true);
  assert.equal(fake.mcpText(), '{\n\t"mcpServers": {\n\t\t"a": {\n\t\t\t"serverUrl": "https://a.example.com/mcp"\n\t\t}\n\t}\n}');
});

test('antigravity adapter: addMcp for a name the user already has is ok, not owned, and untouched', (t) => {
  const fake = fakeAgy(t);
  const original = '{"mcpServers": {"gitlab": {"serverUrl": "https://mine.example.com/mcp"}}}';
  fake.writeMcp(original);
  const result = antigravity.addMcp('gitlab', { type: 'http', url: 'https://gitlab.com/api/v4/mcp' });
  assert.equal(result.ok, true);
  assert.equal(result.owned, false);
  assert.equal(fake.mcpText(), original);
});

test('antigravity adapter: addMcp refuses a ${VAR} server itself, whatever the caller', (t) => {
  const fake = fakeAgy(t);
  const result = antigravity.addMcp('gh', { type: 'http', url: 'https://example.com/mcp', headers: { Authorization: 'Bearer ${MCP_TOKEN}' } });
  assert.equal(result.ok, false);
  assert.match(result.message, /^skipped/);
  assert.equal(fake.mcpText(), '');
});

test('antigravity adapter: a __proto__ server name is written as a plain key', (t) => {
  const fake = fakeAgy(t);
  assert.equal(antigravity.addMcp('__proto__', { type: 'http', url: 'https://example.com/mcp' }).ok, true);
  assert.deepEqual(Object.keys(JSON.parse(fake.mcpText()).mcpServers), ['__proto__']);
  assert.equal(antigravity.removeMcp('__proto__').ok, true);
  assert.deepEqual(Object.keys(JSON.parse(fake.mcpText()).mcpServers), []);
});

test('antigravity adapter: a failed write restores mcp_config.json byte for byte', (t) => {
  const fake = fakeAgy(t);
  const original = '{ "mcpServers": { "mine": { "serverUrl": "https://example.com/mcp" } } }'; // no trailing newline
  fake.writeMcp(original);
  if (process.getuid && process.getuid() === 0) return; // root ignores the mode
  fs.chmodSync(fake.configDir, 0o555); // the temp file cannot be created
  let added;
  let removed;
  try {
    added = antigravity.addMcp('svc', { type: 'http', url: 'https://example.com/other' });
    removed = antigravity.removeMcp('mine');
  } finally {
    fs.chmodSync(fake.configDir, 0o755);
  }
  assert.equal(added.ok, false);
  assert.match(added.message, /could not write .*; left as it was/);
  assert.equal(removed.ok, false);
  assert.equal(fake.mcpText(), original);
  assert.deepEqual(fs.readdirSync(fake.configDir), ['mcp_config.json'], 'no temp file left behind');
});

test('antigravity adapter: a write that does not read back is restored byte for byte', (t) => {
  const fake = fakeAgy(t);
  const original = '{ "mcpServers": { "mine": { "serverUrl": "https://example.com/mcp" } } }'; // no trailing newline
  fake.writeMcp(original);
  // Something else rewrites the file between our write and the read-back.
  const safeFile = require('../lib/safe-file');
  const realWrite = safeFile.write;
  let calls = 0;
  safeFile.write = (snap, data) => realWrite(snap, ++calls === 1 ? '{"mcpServers": {}}' : data);
  t.after(() => { safeFile.write = realWrite; });
  const result = antigravity.addMcp('svc', { type: 'http', url: 'https://example.com/other' });
  assert.equal(result.ok, false);
  assert.match(result.message, /restored/);
  assert.equal(fake.mcpText(), original);
});

test('antigravity adapter: a symlinked mcp_config.json stays a symlink and keeps its mode', (t) => {
  const fake = fakeAgy(t);
  const real = path.join(fake.dir, 'dotfiles', 'agy-mcp.json');
  fs.mkdirSync(path.dirname(real));
  fs.writeFileSync(real, '{"mcpServers": {}}\n', { mode: 0o640 });
  fs.chmodSync(real, 0o640);
  fs.mkdirSync(fake.configDir, { recursive: true });
  fs.symlinkSync(real, fake.mcpFile);

  const result = antigravity.addMcp('svc', { type: 'http', url: 'https://example.com/mcp' });
  assert.equal(result.ok, true, result.message);
  assert.ok(fs.lstatSync(fake.mcpFile).isSymbolicLink());
  assert.deepEqual(JSON.parse(fs.readFileSync(real, 'utf8')).mcpServers.svc, { serverUrl: 'https://example.com/mcp' });
  assert.equal(fs.statSync(real).mode & 0o7777, 0o640);
  assert.deepEqual(fs.readdirSync(path.dirname(real)), ['agy-mcp.json']);
  assert.equal(antigravity.removeMcp('svc').ok, true);
  assert.ok(fs.lstatSync(fake.mcpFile).isSymbolicLink());
});

// ---- sync ----

test("antigravity adapter: a user's pre-existing entries are never owned or touched by sync", (t) => {
  const fake = fakeAgy(t, { plugins: [{ name: 'atlassian', source: 'antigravity', origin: `${ATLASSIAN}.git` }] });
  const original = '{"mcpServers": {"gitlab": {"serverUrl": "https://mine.example.com/mcp"}}}';
  fake.writeMcp(original);
  const fx = syncFixture(t);
  fx.declare('atlassian', {
    feature: 'atlassian',
    plugins: [{ agents: ['antigravity'], source: ATLASSIAN }],
    mcp: { atlassian: { type: 'http', url: 'https://mcp.atlassian.com/v2/mcp' } },
  });
  fx.declare('gitlab', { feature: 'gitlab', mcp: { gitlab: { type: 'http', url: 'https://gitlab.com/api/v4/mcp' } } });

  const first = fx.run();
  assert.equal(first.failed, 0, first.lines.join('\n'));
  assert.deepEqual(writes(fake.calls()), []);
  assert.equal(fake.mcpText(), original);
  assert.equal(fs.existsSync(antigravity.stateFile()), false, 'nothing owned, so no state is written');

  fx.undeclare('atlassian');
  fx.undeclare('gitlab');
  const second = fx.run();
  assert.equal(second.failed, 0, second.lines.join('\n'));
  assert.deepEqual(writes(fake.calls()), []);
  assert.equal(fake.state().plugins.length, 1);
  assert.equal(fake.mcpText(), original);
});

test('antigravity adapter: sync installs once, then is up to date, then prunes only what it owns', (t) => {
  const fake = fakeAgy(t, { plugins: [{ name: 'mine', source: OFFICIAL }] });
  fake.writeMcp('{\n  "mcpServers": {\n    "mine": {\n      "command": "mine"\n    }\n  }\n}\n');
  const fx = syncFixture(t);
  fx.declare('atlassian', {
    feature: 'atlassian',
    plugins: [
      { agents: ['claude'], plugin: 'atlassian', marketplace: 'anthropics/claude-plugins-official' },
      { agents: ['antigravity'], source: ATLASSIAN },
    ],
    mcp: { atlassian: { type: 'http', url: 'https://mcp.atlassian.com/v2/mcp' } },
  });
  fx.declare('duploctl', { feature: 'duploctl', mcp: { duploctl: { type: 'stdio', command: 'duploctl', args: ['mcp'] } } });

  const first = fx.run();
  assert.equal(first.failed, 0, first.lines.join('\n'));
  assert.equal(first.changed, 2, first.lines.join('\n'));
  const state = JSON.parse(fs.readFileSync(antigravity.stateFile(), 'utf8'));
  assert.deepEqual(state.plugins, [{ source: ATLASSIAN }]);
  assert.deepEqual(Object.keys(state.mcp), ['duploctl']);
  assert.deepEqual(Object.keys(JSON.parse(fake.mcpText()).mcpServers), ['mine', 'duploctl']);

  fake.clearCalls();
  const second = fx.run();
  assert.equal(second.failed, 0, second.lines.join('\n'));
  assert.equal(second.changed, 0, second.lines.join('\n'));
  assert.deepEqual(writes(fake.calls()), []);

  fx.undeclare('atlassian');
  fx.undeclare('duploctl');
  const third = fx.run();
  assert.equal(third.failed, 0, third.lines.join('\n'));
  assert.equal(third.changed, 2, third.lines.join('\n'));
  assert.deepEqual(fake.state().plugins.map((p) => p.name), ['mine']);
  assert.equal(fake.mcpText(), '{\n  "mcpServers": {\n    "mine": {\n      "command": "mine"\n    }\n  }\n}\n');
});

test('antigravity adapter: sync keeps a plugin when its declared URL changes form', (t) => {
  const fake = fakeAgy(t);
  const fx = syncFixture(t);
  fx.declare('atlassian', { feature: 'atlassian', plugins: [{ agents: ['antigravity'], source: ATLASSIAN }] });
  assert.equal(fx.run().failed, 0);
  fx.declare('atlassian', { feature: 'atlassian', plugins: [{ agents: ['antigravity'], source: `${ATLASSIAN}.git` }] });
  const report = fx.run();
  assert.equal(report.failed, 0, report.lines.join('\n'));
  assert.match(report.lines.join('\n'), /kept plugin/);
  assert.deepEqual(fake.state().plugins.map((p) => p.name), ['atlassian']);
});

test('antigravity adapter: sync with unreadable list output changes and owns nothing', (t) => {
  const fake = fakeAgy(t, { wrapLists: true });
  const fx = syncFixture(t);
  fx.declare('atlassian', { feature: 'atlassian', plugins: [{ agents: ['antigravity'], source: ATLASSIAN }] });
  fx.declare('gitlab', { feature: 'gitlab', mcp: { gitlab: { type: 'http', url: 'https://gitlab.com/api/v4/mcp' } } });
  const report = fx.run();
  assert.equal(report.failed, 1);
  assert.match(report.lines.join('\n'), /cannot read existing antigravity config/);
  assert.deepEqual(writes(fake.calls()), []);
  assert.equal(fake.mcpText(), '');
  assert.equal(fs.existsSync(antigravity.stateFile()), false);
});

test('antigravity adapter: sync reports a marketplace agy cannot add and never owns it', (t) => {
  const fake = fakeAgy(t);
  const fx = syncFixture(t);
  fs.writeFileSync(fx.agentOptionsFile, JSON.stringify({ marketplaces: ['acme/tools', OFFICIAL] }));
  const report = fx.run();
  assert.equal(report.failed, 1, report.lines.join('\n'));
  assert.match(report.lines.join('\n'), /failed to add marketplace acme\/tools: Antigravity cannot add plugin marketplaces/);
  assert.equal(fs.existsSync(antigravity.stateFile()), false);
  assert.deepEqual(writes(fake.calls()), []);
});

test('antigravity adapter: sync with includesMcp false installs the plugin and writes its declaration\'s mcp', (t) => {
  const fake = fakeAgy(t);
  const fx = syncFixture(t);
  fx.declare('atlassian', {
    feature: 'atlassian',
    plugins: [
      { agents: ['claude'], plugin: 'atlassian', marketplace: 'anthropics/claude-plugins-official' },
      { agents: ['antigravity'], source: ATLASSIAN, includesMcp: false },
    ],
    mcp: { atlassian: { type: 'http', url: 'https://mcp.atlassian.com/v2/mcp' } },
  });
  const report = fx.run();
  assert.equal(report.failed, 0, report.lines.join('\n'));
  assert.equal(report.changed, 2, report.lines.join('\n'));
  assert.deepEqual(fake.state().plugins.map((p) => p.name), ['atlassian']);
  assert.deepEqual(JSON.parse(fake.mcpText()).mcpServers, { atlassian: { serverUrl: 'https://mcp.atlassian.com/v2/mcp' } });
  const state = JSON.parse(fs.readFileSync(antigravity.stateFile(), 'utf8'));
  assert.deepEqual(state.plugins, [{ source: ATLASSIAN }]);
  assert.deepEqual(Object.keys(state.mcp), ['atlassian']);
  assert.equal(fx.run().changed, 0);
});
