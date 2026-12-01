'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { desiredFor, diff, pluginId, mcpFingerprint } = require('../lib/plan');

const OFFICIAL = 'anthropics/claude-plugins-official';
const ATLASSIAN_REPO = 'https://github.com/atlassian/atlassian-mcp-server';
const ATLASSIAN_MCP = { type: 'http', url: 'https://mcp.atlassian.com/v2/mcp' };

const atlassian = {
  feature: 'atlassian',
  plugins: [
    { agents: ['claude'], plugin: 'atlassian', marketplace: OFFICIAL },
    { agents: ['antigravity'], source: ATLASSIAN_REPO },
  ],
  mcp: { atlassian: ATLASSIAN_MCP },
};

const NO_OPTIONS = { plugins: [], marketplaces: [] };

function emptyState() {
  return { marketplaces: [], plugins: [], mcp: {} };
}

function emptyOwned() {
  return { marketplaces: [], plugins: [], mcp: [] };
}

function emptyExisting() {
  return { marketplaces: [], plugins: [], mcp: [] };
}

test('desiredFor: plugin listing the agent suppresses that declaration\'s mcp for that agent', () => {
  const desired = desiredFor('claude', [atlassian], NO_OPTIONS);
  assert.deepEqual(desired.mcp, {});
  assert.deepEqual(desired.plugins.map(pluginId), [`atlassian@${OFFICIAL}`]);
  assert.deepEqual(desired.marketplaces, [OFFICIAL]);

  const agy = desiredFor('antigravity', [atlassian], NO_OPTIONS);
  assert.deepEqual(agy.mcp, {});
  assert.deepEqual(agy.plugins.map(pluginId), [ATLASSIAN_REPO]);
  assert.deepEqual(agy.marketplaces, []);
});

test('desiredFor: includesMcp false keeps the declaration\'s mcp for that agent only', () => {
  const decl = {
    ...atlassian,
    plugins: [
      { agents: ['claude'], plugin: 'atlassian', marketplace: OFFICIAL },
      { agents: ['antigravity'], source: ATLASSIAN_REPO, includesMcp: false },
    ],
  };
  const agy = desiredFor('antigravity', [decl], NO_OPTIONS);
  assert.deepEqual(agy.plugins.map(pluginId), [ATLASSIAN_REPO]);
  assert.deepEqual(agy.mcp, { atlassian: ATLASSIAN_MCP });

  const claude = desiredFor('claude', [decl], NO_OPTIONS);
  assert.deepEqual(claude.plugins.map(pluginId), [`atlassian@${OFFICIAL}`]);
  assert.deepEqual(claude.mcp, {}, 'the claude plugin still carries the mcp');

  const codex = desiredFor('codex', [decl], NO_OPTIONS);
  assert.deepEqual(codex.mcp, { atlassian: ATLASSIAN_MCP });
  assert.deepEqual(codex.plugins, []);
});

test('desiredFor: includesMcp true or absent suppresses mcp; any carrying plugin wins over includesMcp false', () => {
  for (const includesMcp of [true, undefined]) {
    const decl = { ...atlassian, plugins: [{ agents: ['antigravity'], source: ATLASSIAN_REPO, includesMcp }] };
    assert.deepEqual(desiredFor('antigravity', [decl], NO_OPTIONS).mcp, {}, String(includesMcp));
  }
  const mixed = {
    ...atlassian,
    plugins: [
      { agents: ['antigravity'], source: ATLASSIAN_REPO, includesMcp: false },
      { agents: ['antigravity'], source: 'https://github.com/acme/carrier' },
    ],
  };
  assert.deepEqual(desiredFor('antigravity', [mixed], NO_OPTIONS).mcp, {});
});

test('desiredFor: includesMcp is not part of the plugin identity or state key', () => {
  const { pluginKey } = require('../lib/plan');
  const ref = { agents: ['antigravity'], source: ATLASSIAN_REPO, includesMcp: false };
  assert.equal(pluginId(ref), ATLASSIAN_REPO);
  assert.deepEqual(pluginKey(ref), { source: ATLASSIAN_REPO });
});

test('desiredFor: agent not listed in plugins gets the mcp servers', () => {
  const desired = desiredFor('codex', [atlassian], NO_OPTIONS);
  assert.deepEqual(desired.mcp, { atlassian: ATLASSIAN_MCP });
  assert.deepEqual(desired.plugins, []);
  assert.deepEqual(desired.marketplaces, []);
});

test('desiredFor: agent options add marketplaces and name@marketplace plugins', () => {
  const options = { plugins: ['review@acme-tools'], marketplaces: ['acme/tools'] };
  const desired = desiredFor('claude', [], options);
  assert.deepEqual(desired.marketplaces, ['acme/tools']);
  assert.deepEqual(desired.plugins.map(pluginId), ['review@acme-tools']);
});

test('desiredFor: duplicates across declarations and options collapse', () => {
  const options = { plugins: [], marketplaces: [OFFICIAL] };
  const again = { ...atlassian, feature: 'atlassian-copy' };
  const desired = desiredFor('claude', [atlassian, again], options);
  assert.deepEqual(desired.marketplaces, [OFFICIAL]);
  assert.equal(desired.plugins.length, 1);
});

test('diff: existing user entry with same name is neither added nor owned', () => {
  const desired = {
    marketplaces: [OFFICIAL],
    plugins: [{ agents: ['claude'], plugin: 'atlassian', marketplace: OFFICIAL }],
    mcp: { github: { type: 'http', url: 'https://api.githubcopilot.com/mcp/' } },
  };
  const existing = { marketplaces: [OFFICIAL], plugins: [`atlassian@${OFFICIAL}`], mcp: ['github'] };
  const { add, remove } = diff(desired, emptyState(), existing);
  assert.deepEqual(add, { marketplaces: [], plugins: [], mcp: {} });
  assert.deepEqual(remove, emptyOwned());
});

test('diff: owned entry no longer desired is removed; unowned never removed', () => {
  const desired = { marketplaces: [], plugins: [], mcp: {} };
  const state = {
    marketplaces: ['old/market'],
    plugins: [{ plugin: 'old', marketplace: 'market' }, { source: 'https://example.com/old.git' }],
    mcp: { old: mcpFingerprint({ type: 'http', url: 'https://old.example' }) },
  };
  const existing = {
    marketplaces: ['old/market', 'user/market'],
    plugins: ['old@market', 'https://example.com/old.git', 'mine@market'],
    mcp: ['old', 'user'],
  };
  const { add, remove } = diff(desired, state, existing);
  assert.deepEqual(add, { marketplaces: [], plugins: [], mcp: {} });
  assert.deepEqual(remove, {
    marketplaces: ['old/market'],
    plugins: [
      { id: 'old@market', plugin: 'old', marketplace: 'market' },
      { id: 'https://example.com/old.git', source: 'https://example.com/old.git' },
    ],
    mcp: ['old'],
  });
});

test('diff: owned entry still desired but gone from the agent is added again', () => {
  const server = { type: 'http', url: 'https://gitlab.com/api/v4/mcp' };
  const desired = { marketplaces: [], plugins: [], mcp: { gitlab: server } };
  const state = { marketplaces: [], plugins: [], mcp: { gitlab: mcpFingerprint(server) } };
  const { add, remove } = diff(desired, state, emptyExisting());
  assert.deepEqual(Object.keys(add.mcp), ['gitlab']);
  assert.deepEqual(remove, emptyOwned());
});

test('diff: owned mcp with changed config is removed and added; unowned same-name entry untouched', () => {
  const before = { type: 'http', url: 'https://a.example/api/v4/mcp' };
  const after = { type: 'http', url: 'https://b.example/api/v4/mcp' };
  const desired = { marketplaces: [], plugins: [], mcp: { gitlab: after, user: after } };
  const state = { marketplaces: [], plugins: [], mcp: { gitlab: mcpFingerprint(before) } };
  const existing = { marketplaces: [], plugins: [], mcp: ['gitlab', 'user'] };
  const { add, remove } = diff(desired, state, existing);
  assert.deepEqual(add.mcp, { gitlab: after });
  assert.deepEqual(remove.mcp, ['gitlab']);

  const same = diff(desired, { ...state, mcp: { gitlab: mcpFingerprint(after) } }, existing);
  assert.deepEqual(same.add.mcp, {});
  assert.deepEqual(same.remove.mcp, []);
});

test('mcpFingerprint: ignores key order, sees args and env changes', () => {
  const a = { type: 'stdio', command: 'srv', args: ['-x'], env: { A: '1', B: '2' } };
  const b = { env: { B: '2', A: '1' }, args: ['-x'], command: 'srv', type: 'stdio' };
  assert.equal(mcpFingerprint(a), mcpFingerprint(b));
  assert.notEqual(mcpFingerprint(a), mcpFingerprint({ ...a, args: ['-y'] }));
  assert.notEqual(mcpFingerprint(a), mcpFingerprint({ ...a, env: { A: '1', B: '3' } }));
  assert.match(mcpFingerprint(a), /^[0-9a-f]{64}$/);
});
