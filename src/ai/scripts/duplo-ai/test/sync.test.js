'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { sync } = require('../lib/sync');
const { main } = require('../bin/duplo-ai');

const BIN = path.join(__dirname, '..', 'bin', 'duplo-ai.js');
const OFFICIAL = 'anthropics/claude-plugins-official';

// In-memory agent. `fail` holds ids ("plugin:<id>", "mcp:<name>", "marketplace:<src>")
// whose operations return ok: false.
function fakeAdapter(root, { name = 'fake', expandsEnv = true, available = true, existing = {}, fail = [] } = {}) {
  const have = {
    marketplaces: new Set(existing.marketplaces || []),
    plugins: new Set(existing.plugins || []),
    mcp: new Map((existing.mcp || []).map((n) => [n, { user: true }])),
  };
  const calls = [];
  function op(key, apply) {
    calls.push(key);
    if (fail.includes(key)) return { ok: false, message: `${key} exploded` };
    apply();
    return { ok: true, message: '' };
  }
  return {
    name,
    expandsEnv,
    calls,
    have,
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
  assert.deepEqual(readState(adapter).plugins.sort(), [`atlassian@${OFFICIAL}`, 'review@acme']);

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
  assert.deepEqual(readState(adapter).mcp, ['atlassian']);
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
  assert.deepEqual(readState(adapter).mcp, ['atlassian']);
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
  assert.deepEqual(readState(adapter).mcp, ['atlassian']);
});

test('sync: corrupt state file warns and owns nothing', (t) => {
  const fx = fixture(t, { declarations: { github: DECLS.github } });
  const adapter = fakeAdapter(fx.root);
  fs.mkdirSync(path.dirname(adapter.stateFile()), { recursive: true });
  fs.writeFileSync(adapter.stateFile(), 'not json');

  const report = sync('fake', { adapter, ...fx });
  assert.equal(report.failed, 0);
  assert.ok(report.lines.some((l) => /state/.test(l)));
  assert.deepEqual(readState(adapter).mcp, ['github']);
});

test('sync: unavailable agent reports each entry as failed', (t) => {
  const fx = fixture(t, { declarations: DECLS });
  const adapter = fakeAdapter(fx.root, { available: false });
  const report = sync('fake', { adapter, ...fx });
  assert.equal(report.failed, 2);
  assert.deepEqual(adapter.calls, []);
  assert.ok(!fs.existsSync(adapter.stateFile()));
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
