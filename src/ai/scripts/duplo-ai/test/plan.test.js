'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { desiredFor, diff, pluginId, parsePluginId } = require('../lib/plan');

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

function empty() {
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
  const { add, remove } = diff(desired, empty(), existing);
  assert.deepEqual(add, { marketplaces: [], plugins: [], mcp: {} });
  assert.deepEqual(remove, empty());
});

test('diff: owned entry no longer desired is removed; unowned never removed', () => {
  const desired = { marketplaces: [], plugins: [], mcp: {} };
  const state = { marketplaces: ['old/market'], plugins: ['old@market'], mcp: ['old'] };
  const existing = {
    marketplaces: ['old/market', 'user/market'],
    plugins: ['old@market', 'mine@market'],
    mcp: ['old', 'user'],
  };
  const { add, remove } = diff(desired, state, existing);
  assert.deepEqual(add, { marketplaces: [], plugins: [], mcp: {} });
  assert.deepEqual(remove, state);
});

test('diff: owned entry still desired but gone from the agent is added again', () => {
  const desired = { marketplaces: [], plugins: [], mcp: { gitlab: { type: 'http', url: 'https://gitlab.com/api/v4/mcp' } } };
  const state = { marketplaces: [], plugins: [], mcp: ['gitlab'] };
  const { add, remove } = diff(desired, state, empty());
  assert.deepEqual(Object.keys(add.mcp), ['gitlab']);
  assert.deepEqual(remove, empty());
});

test('parsePluginId: round-trips marketplace plugins and source urls', () => {
  const cases = [
    { plugin: 'atlassian', marketplace: OFFICIAL },
    { plugin: 'atlassian', marketplace: 'claude-plugins-official' },
    { plugin: 'x', marketplace: 'https://gitlab.com/acme/market.git' },
    { plugin: 'x', marketplace: 'git@github.com:acme/market.git' },
    { source: ATLASSIAN_REPO },
    { source: 'git@github.com:acme/plugin.git' },
  ];
  for (const ref of cases) {
    const id = pluginId(ref);
    assert.deepEqual(parsePluginId(id), { id, ...ref }, id);
  }
});
