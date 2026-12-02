'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { sync } = require('../lib/sync');
const { pluginId, mcpFingerprint } = require('../lib/plan');
const { main } = require('../bin/duplo-ai');

const BIN = path.join(__dirname, '..', 'bin', 'duplo-ai.js');
const OFFICIAL = 'anthropics/claude-plugins-official';

// In-memory agent. `fail` holds operation keys ("plugin:<id>", "mcp:<name>",
// "marketplace:<src>", and "-..." for removals) that return ok: false. Tests
// may push to adapter.fail between runs.
// `resolve` (optional) maps plugin ids to the canonical id resolvePlugin
// returns; with it the adapter has resolvePlugin, without it it has none.
function fakeAdapter(root, { name = 'fake', expandsEnv = true, available = true, existing = {}, fail = [], resolve } = {}) {
  const have = {
    marketplaces: new Set(existing.marketplaces || []),
    plugins: new Set(existing.plugins || []),
    mcp: new Map((existing.mcp || []).map((n) => [n, { user: true }])),
  };
  const calls = [];
  const failing = [...fail];
  function op(key, apply) {
    calls.push(key);
    if (failing.includes(key)) return { ok: false, message: `${key} exploded` };
    apply();
    return { ok: true, message: '' };
  }
  return {
    name,
    expandsEnv,
    calls,
    have,
    fail: failing,
    available: () => available,
    stateFile: () => path.join(root, 'agent-home', 'duplocloud-ai-state.json'),
    existing: () => ({
      marketplaces: [...have.marketplaces],
      plugins: [...have.plugins],
      mcp: [...have.mcp.keys()],
    }),
    addMarketplace: (src) => op(`marketplace:${src}`, () => have.marketplaces.add(src)),
    installPlugin: (ref) => {
      const id = ref.source || `${ref.plugin}@${ref.marketplace}`;
      return op(`plugin:${id}`, () => have.plugins.add(id));
    },
    removePlugin: (ref) => op(`-plugin:${ref.id}`, () => have.plugins.delete(ref.id)),
    addMcp: (n, server) => op(`mcp:${n}`, () => have.mcp.set(n, server)),
    removeMcp: (n) => op(`-mcp:${n}`, () => have.mcp.delete(n)),
    removeMarketplace: (src) => op(`-marketplace:${src}`, () => have.marketplaces.delete(src)),
    ...(resolve ? {
      resolvePlugin: (ref) => {
        const id = ref.source || `${ref.plugin}@${ref.marketplace}`;
        if (resolve[id] instanceof Error) throw resolve[id];
        return resolve[id] || null;
      },
    } : {}),
  };
}

function fixture(t, { declarations = {}, options = null } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'duplo-ai-sync-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const declDir = path.join(root, 'ai.d');
  const agentsDir = path.join(root, 'ai-agents');
  fs.mkdirSync(declDir);
  fs.mkdirSync(agentsDir);
  for (const [feature, decl] of Object.entries(declarations)) {
    fs.writeFileSync(path.join(declDir, `${feature}.json`), JSON.stringify({ feature, ...decl }));
  }
  const agentOptionsFile = path.join(agentsDir, 'fake.json');
  if (options) fs.writeFileSync(agentOptionsFile, JSON.stringify(options));
  return { root, declDir, agentOptionsFile };
}

function readState(adapter) {
  return JSON.parse(fs.readFileSync(adapter.stateFile(), 'utf8'));
}

function ownedMcp(adapter) {
  return Object.keys(readState(adapter).mcp);
}

function writeOptions(fx, options) {
  fs.writeFileSync(fx.agentOptionsFile, typeof options === 'string' ? options : JSON.stringify(options));
}

const DECLS = {
  atlassian: {
    plugins: [{ agents: ['claude'], plugin: 'atlassian', marketplace: OFFICIAL }],
    mcp: { atlassian: { type: 'http', url: 'https://mcp.atlassian.com/v2/mcp' } },
  },
  github: {
    mcp: {
      github: {
        type: 'http',
        url: 'https://api.githubcopilot.com/mcp/',
        headers: { Authorization: 'Bearer ${MCP_GITHUB_TOKEN}' },
      },
    },
  },
};

test('sync: second run reports changed === 0', (t) => {
  const fx = fixture(t, { declarations: DECLS, options: { plugins: ['review@acme'], marketplaces: ['acme/tools'] } });
  const adapter = fakeAdapter(fx.root, { name: 'claude' });

  const first = sync('claude', { adapter, ...fx });
  assert.equal(first.failed, 0, first.lines.join('\n'));
  assert.equal(first.changed, 5);
  assert.deepEqual(readState(adapter).plugins.map(pluginId), [`atlassian@${OFFICIAL}`, 'review@acme']);

  const second = sync('claude', { adapter, ...fx });
  assert.equal(second.changed, 0, second.lines.join('\n'));
  assert.equal(second.failed, 0);
  assert.equal(adapter.calls.length, 5);
});

test('sync: header ${VAR} skipped when adapter.expandsEnv is false; message names the server', (t) => {
  const fx = fixture(t, { declarations: DECLS });
  const adapter = fakeAdapter(fx.root, { expandsEnv: false });

  const report = sync('fake', { adapter, ...fx });
  assert.equal(report.failed, 0);
  assert.ok(!adapter.calls.includes('mcp:github'));
  assert.ok(adapter.calls.includes('mcp:atlassian'));
  const line = report.lines.find((l) => l.includes('github'));
  assert.ok(line, report.lines.join('\n'));
  assert.match(line, /skip/);
  assert.deepEqual(ownedMcp(adapter), ['atlassian']);
  assert.doesNotMatch(fs.readFileSync(adapter.stateFile(), 'utf8'), /MCP_GITHUB_TOKEN/);
});

test('sync: stdio env ${VAR} skipped when adapter.expandsEnv is false', (t) => {
  const fx = fixture(t, {
    declarations: { local: { mcp: { local: { type: 'stdio', command: 'srv', env: { TOKEN: '${MCP_TOKEN}' } } } } },
  });
  const adapter = fakeAdapter(fx.root, { expandsEnv: false });
  const report = sync('fake', { adapter, ...fx });
  assert.deepEqual(adapter.calls, []);
  assert.equal(report.changed, 0);
  assert.ok(report.lines.some((l) => /skip/.test(l) && l.includes('local')));
});

test('sync: adapter failure counts failed and is not recorded in state', (t) => {
  const fx = fixture(t, { declarations: DECLS });
  const adapter = fakeAdapter(fx.root, { fail: ['mcp:github'] });

  const report = sync('fake', { adapter, ...fx });
  assert.equal(report.failed, 1);
  assert.equal(report.changed, 1);
  assert.ok(report.lines.some((l) => l.includes('github') && l.includes('exploded')));
  assert.deepEqual(ownedMcp(adapter), ['atlassian']);
});

test('sync: existing user entry is left alone and never pruned', (t) => {
  const fx = fixture(t, { declarations: { github: DECLS.github } });
  const adapter = fakeAdapter(fx.root, { existing: { mcp: ['github'] } });

  const first = sync('fake', { adapter, ...fx });
  assert.equal(first.changed, 0);
  fs.rmSync(path.join(fx.declDir, 'github.json'));
  const second = sync('fake', { adapter, ...fx });
  assert.equal(second.changed, 0);
  assert.deepEqual(adapter.calls, []);
  assert.ok(adapter.have.mcp.has('github'));
});

test('sync: removed declaration prunes what duplo-ai installed', (t) => {
  const fx = fixture(t, { declarations: DECLS });
  const adapter = fakeAdapter(fx.root);
  sync('fake', { adapter, ...fx });
  fs.rmSync(path.join(fx.declDir, 'github.json'));

  const report = sync('fake', { adapter, ...fx });
  assert.equal(report.changed, 1);
  assert.ok(adapter.calls.includes('-mcp:github'));
  assert.deepEqual(ownedMcp(adapter), ['atlassian']);
});

test('sync: corrupt state file warns and owns nothing', (t) => {
  const fx = fixture(t, { declarations: { github: DECLS.github } });
  const adapter = fakeAdapter(fx.root);
  fs.mkdirSync(path.dirname(adapter.stateFile()), { recursive: true });
  fs.writeFileSync(adapter.stateFile(), 'not json');

  const report = sync('fake', { adapter, ...fx });
  assert.equal(report.failed, 0);
  assert.ok(report.lines.some((l) => /state/.test(l)));
  assert.deepEqual(ownedMcp(adapter), ['github']);
});

test('sync: unavailable agent reports each entry as failed', (t) => {
  const fx = fixture(t, { declarations: DECLS });
  const adapter = fakeAdapter(fx.root, { available: false });
  const report = sync('fake', { adapter, ...fx });
  assert.equal(report.failed, 2);
  assert.deepEqual(adapter.calls, []);
  assert.ok(!fs.existsSync(adapter.stateFile()));
});

test('sync: ${VAR} in a url or stdio arg is skipped when adapter.expandsEnv is false', (t) => {
  const fx = fixture(t, {
    declarations: {
      remote: { mcp: { remote: { type: 'http', url: 'https://${MCP_HOST}/mcp' } } },
      local: { mcp: { local: { type: 'stdio', command: 'srv', args: ['--token', '${MCP_TOKEN}'] } } },
    },
  });
  const adapter = fakeAdapter(fx.root, { expandsEnv: false });
  const report = sync('fake', { adapter, ...fx });
  assert.deepEqual(adapter.calls, []);
  assert.ok(report.lines.some((l) => /skipped mcp remote/.test(l)));
  assert.ok(report.lines.some((l) => /skipped mcp local/.test(l)));
});

test('sync: owned mcp with changed url is re-applied; unowned same-name entry untouched', (t) => {
  const server = (host) => ({ type: 'http', url: `https://${host}/api/v4/mcp` });
  const fx = fixture(t, { declarations: { gitlab: { mcp: { gitlab: server('a.example'), user: server('a.example') } } } });
  const adapter = fakeAdapter(fx.root, { existing: { mcp: ['user'] } });
  sync('fake', { adapter, ...fx });
  assert.deepEqual(adapter.have.mcp.get('gitlab'), server('a.example'));

  fs.writeFileSync(path.join(fx.declDir, 'gitlab.json'), JSON.stringify({
    feature: 'gitlab',
    mcp: { gitlab: server('b.example'), user: server('b.example') },
  }));
  adapter.calls.length = 0;
  const report = sync('fake', { adapter, ...fx });
  assert.equal(report.failed, 0, report.lines.join('\n'));
  assert.deepEqual(adapter.calls, ['-mcp:gitlab', 'mcp:gitlab']);
  assert.deepEqual(adapter.have.mcp.get('gitlab'), server('b.example'));
  assert.deepEqual(adapter.have.mcp.get('user'), { user: true });
  assert.deepEqual(readState(adapter).mcp, { gitlab: mcpFingerprint(server('b.example')) });

  adapter.calls.length = 0;
  assert.equal(sync('fake', { adapter, ...fx }).changed, 0);
  assert.deepEqual(adapter.calls, []);
});

test('sync: changed mcp whose removal fails keeps the old fingerprint and is retried', (t) => {
  const fx = fixture(t, { declarations: { s: { mcp: { s: { type: 'http', url: 'https://a.example' } } } } });
  const adapter = fakeAdapter(fx.root);
  sync('fake', { adapter, ...fx });
  const before = readState(adapter).mcp.s;
  fs.writeFileSync(path.join(fx.declDir, 's.json'), JSON.stringify({ feature: 's', mcp: { s: { type: 'http', url: 'https://b.example' } } }));
  adapter.fail.push('-mcp:s');
  adapter.calls.length = 0;

  const report = sync('fake', { adapter, ...fx });
  assert.equal(report.failed, 1);
  assert.deepEqual(adapter.calls, ['-mcp:s']);
  assert.equal(readState(adapter).mcp.s, before);
});

test('sync: invalid declaration file prevents pruning but adds still happen', (t) => {
  const fx = fixture(t, { declarations: DECLS });
  const adapter = fakeAdapter(fx.root);
  sync('fake', { adapter, ...fx });
  fs.writeFileSync(path.join(fx.declDir, 'github.json'), '{ broken');
  fs.writeFileSync(path.join(fx.declDir, 'extra.json'), JSON.stringify({ feature: 'extra', mcp: { extra: { type: 'http', url: 'https://x.example' } } }));
  adapter.calls.length = 0;

  const report = sync('fake', { adapter, ...fx });
  assert.equal(report.failed, 1);
  assert.deepEqual(adapter.calls, ['mcp:extra']);
  assert.ok(report.lines.some((l) => /not pruning: invalid input/.test(l)), report.lines.join('\n'));
  assert.deepEqual(ownedMcp(adapter), ['atlassian', 'extra', 'github']);
});

test('sync: invalid agent-options file prevents pruning', (t) => {
  const fx = fixture(t, { options: { plugins: ['review@acme'], marketplaces: ['acme/tools'] } });
  const adapter = fakeAdapter(fx.root);
  sync('fake', { adapter, ...fx });
  writeOptions(fx, 'not json');
  adapter.calls.length = 0;

  const report = sync('fake', { adapter, ...fx });
  assert.equal(report.failed, 1);
  assert.deepEqual(adapter.calls, []);
  assert.ok(report.lines.some((l) => /not pruning: invalid input/.test(l)));
  const state = readState(adapter);
  assert.deepEqual(state.plugins, [{ plugin: 'review', marketplace: 'acme' }]);
  assert.deepEqual(state.marketplaces, ['acme/tools']);
});

test('sync: unreadable declarations dir prevents pruning', (t) => {
  const fx = fixture(t, { declarations: DECLS });
  const adapter = fakeAdapter(fx.root);
  sync('fake', { adapter, ...fx });
  adapter.calls.length = 0;
  const notADir = path.join(fx.root, 'ai.d.file');
  fs.writeFileSync(notADir, '');

  const report = sync('fake', { adapter, ...fx, declDir: notADir });
  assert.equal(report.failed, 1);
  assert.deepEqual(adapter.calls, []);
  assert.deepEqual(ownedMcp(adapter), ['atlassian', 'github']);
});

test('sync: owned marketplace no longer desired is removed', (t) => {
  const fx = fixture(t, { options: { plugins: [], marketplaces: ['acme/tools', 'acme/other'] } });
  const adapter = fakeAdapter(fx.root, { existing: { marketplaces: ['user/market'] } });
  sync('fake', { adapter, ...fx });
  writeOptions(fx, { plugins: [], marketplaces: ['acme/other'] });
  adapter.calls.length = 0;

  const report = sync('fake', { adapter, ...fx });
  assert.equal(report.changed, 1);
  assert.deepEqual(adapter.calls, ['-marketplace:acme/tools']);
  assert.deepEqual(readState(adapter).marketplaces, ['acme/other']);
  assert.ok(adapter.have.marketplaces.has('user/market'));
});

test('sync: a marketplace the adapter keeps is reported as kept and released', (t) => {
  const fx = fixture(t, { options: { plugins: [], marketplaces: ['acme/tools'] } });
  const adapter = fakeAdapter(fx.root);
  adapter.removeMarketplace = () => ({ ok: true, message: 'kept: still used by review@acme' });
  sync('fake', { adapter, ...fx });
  writeOptions(fx, { plugins: [], marketplaces: [] });

  const report = sync('fake', { adapter, ...fx });
  assert.equal(report.failed, 0);
  assert.equal(report.changed, 0);
  assert.deepEqual(report.lines, ['fake: kept marketplace acme/tools (still used by review@acme); released ownership']);
  assert.deepEqual(readState(adapter).marketplaces, []);
  assert.ok(adapter.have.marketplaces.has('acme/tools'));
});

test('sync: adapter without removeMarketplace keeps the stale marketplace owned', (t) => {
  const fx = fixture(t, { options: { plugins: [], marketplaces: ['acme/tools'] } });
  const adapter = fakeAdapter(fx.root);
  delete adapter.removeMarketplace;
  sync('fake', { adapter, ...fx });
  writeOptions(fx, { plugins: [], marketplaces: [] });

  const report = sync('fake', { adapter, ...fx });
  assert.equal(report.changed, 0);
  assert.equal(report.failed, 0);
  assert.deepEqual(readState(adapter).marketplaces, ['acme/tools']);
});

test('sync: failed removals keep ownership in state', (t) => {
  const fx = fixture(t, {
    declarations: { github: DECLS.github },
    options: { plugins: ['review@acme'], marketplaces: ['acme/tools'] },
  });
  const adapter = fakeAdapter(fx.root);
  sync('fake', { adapter, ...fx });
  fs.rmSync(path.join(fx.declDir, 'github.json'));
  writeOptions(fx, { plugins: [], marketplaces: [] });
  adapter.fail.push('-mcp:github', '-plugin:review@acme', '-marketplace:acme/tools');

  const report = sync('fake', { adapter, ...fx });
  // The marketplace is not tried while a plugin removal failed (see below).
  assert.equal(report.failed, 2);
  assert.equal(report.changed, 0);
  const state = readState(adapter);
  assert.deepEqual(Object.keys(state.mcp), ['github']);
  assert.deepEqual(state.plugins.map(pluginId), ['review@acme']);
  assert.deepEqual(state.marketplaces, ['acme/tools']);
});

test('sync: state file holds identifiers and fingerprints only', (t) => {
  const fx = fixture(t, { declarations: DECLS, options: { plugins: ['review@acme'], marketplaces: [] } });
  const adapter = fakeAdapter(fx.root, { name: 'claude' });
  sync('claude', { adapter, ...fx });
  assert.deepEqual(readState(adapter), {
    version: 1,
    marketplaces: [OFFICIAL],
    plugins: [{ plugin: 'atlassian', marketplace: OFFICIAL }, { plugin: 'review', marketplace: 'acme' }],
    mcp: { github: mcpFingerprint(DECLS.github.mcp.github) },
  });
});

function registryOf(...adapters) {
  return {
    get: (n) => adapters.find((a) => a.name === n),
    list: () => adapters,
  };
}

function capture() {
  const out = [];
  const err = [];
  return { out, err, log: (l) => out.push(l), error: (l) => err.push(l) };
}

test('cli: exits 1 when report.failed > 0', (t) => {
  const fx = fixture(t, { declarations: DECLS });
  const adapter = fakeAdapter(fx.root, { fail: ['mcp:github'] });
  const io = capture();
  const code = main(['sync', 'fake'], { registry: registryOf(adapter), root: fx.root, ...io });
  assert.equal(code, 1);
  assert.ok(io.out.some((l) => l.includes('exploded')));
});

test('cli: exits 0 when nothing failed', (t) => {
  const fx = fixture(t, { declarations: DECLS });
  const adapter = fakeAdapter(fx.root);
  const code = main(['sync'], { registry: registryOf(adapter), root: fx.root, ...capture() });
  assert.equal(code, 0);
});

test('cli: sync with no available agents says so and exits 0', (t) => {
  const fx = fixture(t);
  const io = capture();
  const unavailable = fakeAdapter(fx.root, { available: false });
  assert.equal(main(['sync'], { registry: registryOf(), root: fx.root, ...io }), 0);
  assert.equal(main(['sync'], { registry: registryOf(unavailable), root: fx.root, ...io }), 0);
  assert.match(io.out.join('\n'), /no agents available/);
});

test('cli: unknown agent or command exits 2 with usage', (t) => {
  const fx = fixture(t);
  const io = capture();
  assert.equal(main(['sync', 'nope'], { registry: registryOf(), root: fx.root, ...io }), 2);
  assert.equal(main(['frobnicate'], { registry: registryOf(), root: fx.root, ...io }), 2);
  assert.match(io.err.join('\n'), /unknown agent: nope/);
  assert.match(io.err.join('\n'), /Usage: duplo-ai/);
});

test('cli: list shows declarations, errors and agents', (t) => {
  const fx = fixture(t, { declarations: DECLS });
  fs.writeFileSync(path.join(fx.declDir, 'bad.json'), '{');
  const io = capture();
  const code = main(['list'], { registry: registryOf(fakeAdapter(fx.root)), root: fx.root, ...io });
  assert.equal(code, 1);
  const out = io.out.join('\n');
  assert.match(out, /atlassian/);
  assert.match(out, /github/);
  assert.match(out, /fake: available/);
  assert.match(io.err.join('\n'), /bad\.json/);
});

test('cli: --version and --help via the executable', () => {
  const pkg = require('../package.json');
  const version = spawnSync(process.execPath, [BIN, '--version'], { encoding: 'utf8' });
  assert.equal(version.status, 0);
  assert.equal(version.stdout.trim(), pkg.version);

  const help = spawnSync(process.execPath, [BIN, '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage: duplo-ai/);
});

test('sync: failed marketplace removal keeps ownership', (t) => {
  const fx = fixture(t, { options: { plugins: [], marketplaces: ['acme/tools'] } });
  const adapter = fakeAdapter(fx.root);
  sync('fake', { adapter, ...fx });
  writeOptions(fx, { plugins: [], marketplaces: [] });
  adapter.fail.push('-marketplace:acme/tools');

  const report = sync('fake', { adapter, ...fx });
  assert.equal(report.failed, 1);
  assert.deepEqual(readState(adapter).marketplaces, ['acme/tools']);
});

test('sync: no marketplace is removed while a plugin removal failed; both stay owned', (t) => {
  const fx = fixture(t, { options: { plugins: ['review@acme/tools'], marketplaces: ['acme/tools'] } });
  const adapter = fakeAdapter(fx.root);
  sync('fake', { adapter, ...fx });
  writeOptions(fx, { plugins: [], marketplaces: [] });
  adapter.fail.push('-plugin:review@acme/tools');
  adapter.calls.length = 0;

  const report = sync('fake', { adapter, ...fx });
  assert.equal(report.failed, 1);
  assert.deepEqual(adapter.calls, ['-plugin:review@acme/tools']);
  assert.ok(report.lines.includes('fake: not removing marketplace acme/tools: a plugin removal failed; retrying next sync'),
    report.lines.join('\n'));
  const state = readState(adapter);
  assert.deepEqual(state.marketplaces, ['acme/tools']);
  assert.deepEqual(state.plugins.map(pluginId), ['review@acme/tools']);

  adapter.fail.length = 0;
  const retry = sync('fake', { adapter, ...fx });
  assert.equal(retry.failed, 0, retry.lines.join('\n'));
  assert.deepEqual(readState(adapter).marketplaces, []);
});

test('sync: a removal that resolvePlugin maps to a still-desired plugin is kept and released', (t) => {
  const BY_NAME = 'atlassian@claude-plugins-official';
  const fx = fixture(t, {
    declarations: { atlassian: DECLS.atlassian },
    options: { plugins: [BY_NAME], marketplaces: [] },
  });
  const adapter = fakeAdapter(fx.root, {
    name: 'claude',
    resolve: { [BY_NAME]: BY_NAME, [`atlassian@${OFFICIAL}`]: BY_NAME, 'other@x': 'other@x' },
  });
  sync('claude', { adapter, ...fx });
  assert.deepEqual(readState(adapter).plugins.map(pluginId), [`atlassian@${OFFICIAL}`, BY_NAME]);
  fs.rmSync(path.join(fx.declDir, 'atlassian.json'));
  adapter.calls.length = 0;

  const report = sync('claude', { adapter, ...fx });
  assert.equal(report.failed, 0, report.lines.join('\n'));
  assert.ok(!adapter.calls.some((c) => c.startsWith('-plugin:')), adapter.calls.join(','));
  assert.ok(report.lines.includes(`claude: kept plugin atlassian@${OFFICIAL} (still desired as ${BY_NAME})`),
    report.lines.join('\n'));
  assert.deepEqual(readState(adapter).plugins.map(pluginId), [BY_NAME]);
});

test('sync: a kept plugin moves ownership to the still-desired identifier and is pruned once that goes too', (t) => {
  const BY_NAME = 'atlassian@claude-plugins-official';
  const fx = fixture(t, { declarations: { atlassian: DECLS.atlassian } });
  const adapter = fakeAdapter(fx.root, {
    name: 'claude',
    resolve: { [BY_NAME]: BY_NAME, [`atlassian@${OFFICIAL}`]: BY_NAME },
  });
  const first = sync('claude', { adapter, ...fx });
  assert.equal(first.failed, 0, first.lines.join('\n'));
  assert.deepEqual(readState(adapter).plugins.map(pluginId), [`atlassian@${OFFICIAL}`]);

  // The agent lists the installed plugin under both identifiers, so asking
  // for it by name installs nothing and owns nothing new.
  adapter.have.plugins.add(BY_NAME);
  writeOptions(fx, { plugins: [BY_NAME], marketplaces: [] });
  fs.rmSync(path.join(fx.declDir, 'atlassian.json'));
  adapter.calls.length = 0;
  const second = sync('claude', { adapter, ...fx });
  assert.equal(second.failed, 0, second.lines.join('\n'));
  assert.ok(!adapter.calls.some((c) => c.includes('plugin:')), adapter.calls.join(','));
  assert.ok(second.lines.includes(`claude: kept plugin atlassian@${OFFICIAL} (still desired as ${BY_NAME})`),
    second.lines.join('\n'));
  assert.deepEqual(readState(adapter).plugins, [{ plugin: 'atlassian', marketplace: 'claude-plugins-official' }]);

  writeOptions(fx, { plugins: [], marketplaces: [] });
  adapter.calls.length = 0;
  const third = sync('claude', { adapter, ...fx });
  assert.equal(third.failed, 0, third.lines.join('\n'));
  assert.deepEqual(adapter.calls.filter((c) => c.includes('plugin:')), [`-plugin:${BY_NAME}`]);
  assert.deepEqual(readState(adapter).plugins, []);
});

test('sync: a removal resolvePlugin maps elsewhere (or to null) is removed', (t) => {
  const fx = fixture(t, { options: { plugins: ['a@m', 'b@m'], marketplaces: [] } });
  const adapter = fakeAdapter(fx.root, { resolve: { 'a@m': 'a@m', 'b@m': null } });
  sync('fake', { adapter, ...fx });
  writeOptions(fx, { plugins: ['a@m'], marketplaces: [] });
  adapter.calls.length = 0;

  const report = sync('fake', { adapter, ...fx });
  assert.equal(report.failed, 0);
  assert.deepEqual(adapter.calls, ['-plugin:b@m']);
});

test('sync: resolvePlugin throwing fails that removal and keeps ownership', (t) => {
  const fx = fixture(t, { options: { plugins: ['a@m', 'b@m'], marketplaces: [] } });
  const adapter = fakeAdapter(fx.root, { resolve: { 'a@m': 'a@m', 'b@m': new Error('list exploded') } });
  sync('fake', { adapter, ...fx });
  writeOptions(fx, { plugins: ['a@m'], marketplaces: [] });
  adapter.calls.length = 0;

  const report = sync('fake', { adapter, ...fx });
  assert.equal(report.failed, 1);
  assert.deepEqual(adapter.calls, []);
  assert.ok(report.lines.includes('fake: failed to remove plugin b@m: cannot resolve it: list exploded'), report.lines.join('\n'));
  assert.deepEqual(readState(adapter).plugins.map(pluginId), ['a@m', 'b@m']);
});

test('sync: an add result with owned: false succeeds without taking ownership', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'duplo-ai-sync-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const adapter = fakeAdapter(root);
  adapter.addMarketplace = (src) => {
    adapter.calls.push(`marketplace:${src}`);
    return { ok: true, owned: false, message: 'already added' };
  };
  const agentOptionsFile = path.join(root, 'fake.json');
  fs.writeFileSync(agentOptionsFile, JSON.stringify({ marketplaces: ['acme/tools'] }));
  const report = sync('fake', { adapter, declDir: path.join(root, 'ai.d'), agentOptionsFile });
  assert.equal(report.failed, 0);
  assert.equal(report.changed, 0);
  assert.match(report.lines.join('\n'), /marketplace acme\/tools already present; not taking ownership/);
  assert.equal(fs.existsSync(adapter.stateFile()), false);
});
