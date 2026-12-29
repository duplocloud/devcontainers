'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { loadDeclarations, loadAgentOptions } = require('../lib/declarations');

function tmpdir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'duplo-ai-decl-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function write(dir, name, value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  fs.writeFileSync(path.join(dir, name), text);
}

const GOOD = {
  feature: 'atlassian',
  plugins: [{ agents: ['claude'], plugin: 'atlassian', marketplace: 'anthropics/claude-plugins-official' }],
  mcp: { atlassian: { type: 'http', url: 'https://mcp.atlassian.com/v2/mcp' } },
};

test('loadDeclarations: malformed json reported in errors, others still load', (t) => {
  const dir = tmpdir(t);
  write(dir, 'atlassian.json', GOOD);
  write(dir, 'broken.json', '{ "feature": ');
  write(dir, 'gitlab.json', { feature: 'gitlab', mcp: { gitlab: { type: 'http', url: 'https://gitlab.com/api/v4/mcp' } } });
  write(dir, 'README.txt', 'not a declaration');

  const { declarations, errors } = loadDeclarations(dir);
  assert.deepEqual(declarations.map((d) => d.feature), ['atlassian', 'gitlab']);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /broken\.json/);
});

test('loadDeclarations: schema violations reported per file', (t) => {
  const dir = tmpdir(t);
  write(dir, 'a.json', { plugins: [] });
  write(dir, 'b.json', { feature: 'b', plugins: [{ agents: ['claude'], plugin: 'x' }] });
  write(dir, 'c.json', { feature: 'c', plugins: [{ agents: ['nobody'], source: 'https://example.com/p' }] });
  write(dir, 'd.json', { feature: 'd', mcp: { s: { type: 'sse', url: 'https://example.com' } } });
  write(dir, 'e.json', { feature: 'e', mcp: { s: { type: 'stdio', command: 'x', env: { A: 1 } } } });
  write(dir, 'f.json', [1, 2]);
  write(dir, 'ok.json', {
    feature: 'ok',
    mcp: { s: { type: 'stdio', command: 'npx', args: ['-y', 'server'], env: { TOKEN: '${MCP_TOKEN}' } } },
  });

  const { declarations, errors } = loadDeclarations(dir);
  assert.deepEqual(declarations.map((d) => d.feature), ['ok']);
  assert.deepEqual(errors.map((e) => path.basename(e.split(':')[0])), ['a.json', 'b.json', 'c.json', 'd.json', 'e.json', 'f.json']);
});

test('loadDeclarations: missing directory yields nothing and no errors', () => {
  const result = loadDeclarations(path.join(os.tmpdir(), 'duplo-ai-does-not-exist'));
  assert.deepEqual(result, { declarations: [], errors: [] });
});

test('loadAgentOptions: missing file is empty options; bad entries are errors', (t) => {
  const dir = tmpdir(t);
  assert.deepEqual(loadAgentOptions(path.join(dir, 'none.json')), {
    options: { plugins: [], marketplaces: [] },
    errors: [],
  });

  write(dir, 'claude.json', { plugins: ['good@market', 'no-marketplace'], marketplaces: ['acme/tools'] });
  const { options, errors } = loadAgentOptions(path.join(dir, 'claude.json'));
  assert.deepEqual(options, { plugins: ['good@market'], marketplaces: ['acme/tools'] });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /no-marketplace/);
});

test('loadDeclarations: names and sources starting with "-" are rejected', (t) => {
  const dir = tmpdir(t);
  write(dir, 'a.json', { feature: 'a', plugins: [{ agents: ['claude'], plugin: '-h', marketplace: 'acme/tools' }] });
  write(dir, 'b.json', { feature: 'b', plugins: [{ agents: ['claude'], plugin: 'x', marketplace: '--help' }] });
  write(dir, 'c.json', { feature: 'c', plugins: [{ agents: ['claude'], source: '--scope=project' }] });
  write(dir, 'd.json', { feature: 'd', mcp: { '-s': { type: 'http', url: 'https://example.com/mcp' } } });
  write(dir, 'ok.json', GOOD);

  const { declarations, errors } = loadDeclarations(dir);
  assert.deepEqual(declarations.map((d) => d.feature), ['atlassian']);
  assert.deepEqual(errors.map((e) => path.basename(e.split(':')[0])), ['a.json', 'b.json', 'c.json', 'd.json']);
  for (const error of errors) assert.match(error, /must not start with "-"/);
});

test('loadAgentOptions: plugins and marketplaces starting with "-" are errors', (t) => {
  const dir = tmpdir(t);
  write(dir, 'claude.json', {
    plugins: ['-h@x', 'x@-y', 'good@acme/tools'],
    marketplaces: ['--scope', 'acme/tools'],
  });
  const { options, errors } = loadAgentOptions(path.join(dir, 'claude.json'));
  assert.deepEqual(options, { plugins: ['good@acme/tools'], marketplaces: ['acme/tools'] });
  assert.equal(errors.length, 3);
  assert.match(errors.join('\n'), /-h@x/);
  assert.match(errors.join('\n'), /x@-y/);
  assert.match(errors.join('\n'), /--scope/);
});

test('loadDeclarations: includesMcp must be a boolean when present', (t) => {
  const dir = tmpdir(t);
  const ref = (includesMcp) => ({ agents: ['antigravity'], source: 'https://github.com/atlassian/atlassian-mcp-server', includesMcp });
  write(dir, 'a-false.json', { feature: 'a', plugins: [ref(false)] });
  write(dir, 'b-true.json', { feature: 'b', plugins: [ref(true)] });
  write(dir, 'c-string.json', { feature: 'c', plugins: [ref('false')] });
  write(dir, 'd-null.json', { feature: 'd', plugins: [ref(null)] });
  write(dir, 'e-number.json', { feature: 'e', plugins: [{ agents: ['claude'], plugin: 'x', marketplace: 'y', includesMcp: 0 }] });

  const { declarations, errors } = loadDeclarations(dir);
  assert.deepEqual(declarations.map((d) => d.feature), ['a', 'b']);
  assert.equal(errors.length, 3);
  for (const error of errors) assert.match(error, /plugins\[0\]\.includesMcp must be true or false/);
});

test('loadDeclarations: headersHelper must be a non-empty string when present', (t) => {
  const dir = tmpdir(t);
  const http = (headersHelper) => ({ type: 'http', url: 'https://example.com/mcp', headersHelper });
  write(dir, 'a-ok.json', { feature: 'a', mcp: { s: http('/usr/local/bin/gh-token --header') } });
  write(dir, 'b-empty.json', { feature: 'b', mcp: { s: http('') } });
  write(dir, 'c-array.json', { feature: 'c', mcp: { s: http(['gh-token']) } });

  const { declarations, errors } = loadDeclarations(dir);
  assert.deepEqual(declarations.map((d) => d.feature), ['a']);
  assert.equal(errors.length, 2);
  for (const error of errors) assert.match(error, /mcp\.s\.headersHelper must be a non-empty string/);
});
