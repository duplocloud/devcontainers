#!/usr/bin/env node
'use strict';

const path = require('node:path');

const pkg = require('../package.json');
const { sync } = require('../lib/sync');
const { loadDeclarations } = require('../lib/declarations');
const { pluginId } = require('../lib/plan');

const DEFAULT_ROOT = '/usr/local/share/duplocloud';

const USAGE = `Usage: duplo-ai <command>

Commands:
  sync [agent...]  Install declared plugins and MCP servers into each agent
                   and remove the ones duplo-ai installed that are no longer
                   declared (default: every agent whose CLI is available)
  list             Show declarations and agents

Options:
  -h, --help       Show this help
  -v, --version    Show the version

Environment:
  DUPLO_AI_ROOT    Directory holding ai.d/ and ai-agents/
                   (default ${DEFAULT_ROOT})

Exit status: 0 when nothing failed, 1 when something failed, 2 on usage errors.`;

function isAvailable(adapter) {
  try {
    return adapter.available() === true;
  } catch {
    return false;
  }
}

function usageError(io, message) {
  io.error(`duplo-ai: ${message}`);
  io.error(USAGE);
  return 2;
}

function cmdSync(names, io) {
  const unknownFlag = names.find((n) => n.startsWith('-'));
  if (unknownFlag) return usageError(io, `unknown option: ${unknownFlag}`);

  let adapters;
  if (names.length === 0) {
    adapters = io.registry.list().filter(isAvailable);
    if (adapters.length === 0) {
      io.log('duplo-ai: no agents available; nothing to sync');
      return 0;
    }
  } else {
    adapters = [];
    for (const name of names) {
      const adapter = io.registry.get(name);
      if (!adapter) return usageError(io, `unknown agent: ${name}`);
      if (!adapters.includes(adapter)) adapters.push(adapter);
    }
  }

  let failed = 0;
  for (const adapter of adapters) {
    let report;
    try {
      report = sync(adapter.name, {
        adapter,
        declDir: path.join(io.root, 'ai.d'),
        agentOptionsFile: path.join(io.root, 'ai-agents', `${adapter.name}.json`),
      });
    } catch (err) {
      report = { changed: 0, failed: 1, lines: [`${adapter.name}: sync crashed: ${err.message}`] };
    }
    report.lines.forEach((line) => io.log(line));
    failed += report.failed;
  }
  return failed > 0 ? 1 : 0;
}

function describeRef(ref) {
  return `${pluginId(ref)} [${ref.agents.join(', ')}]`;
}

function cmdList(io) {
  const dir = path.join(io.root, 'ai.d');
  const { declarations, errors } = loadDeclarations(dir);
  io.log(`declarations (${dir}):`);
  if (declarations.length === 0) io.log('  (none)');
  for (const decl of declarations) {
    io.log(`  ${decl.feature}`);
    const plugins = (decl.plugins || []).map(describeRef);
    if (plugins.length) io.log(`    plugins: ${plugins.join(', ')}`);
    const servers = Object.keys(decl.mcp || {});
    if (servers.length) io.log(`    mcp: ${servers.join(', ')}`);
  }
  errors.forEach((e) => io.error(`duplo-ai: invalid ${e}`));

  io.log('agents:');
  const adapters = io.registry.list();
  if (adapters.length === 0) io.log('  (none registered)');
  for (const adapter of adapters) {
    io.log(`  ${adapter.name}: ${isAvailable(adapter) ? 'available' : 'not available'}`);
  }
  return errors.length > 0 ? 1 : 0;
}

// main(argv, io) -> exit code. `io` lets tests inject the adapter registry,
// the root directory and output functions.
function main(argv, io = {}) {
  const ctx = {
    registry: io.registry || require('../lib/adapters'),
    root: io.root || process.env.DUPLO_AI_ROOT || DEFAULT_ROOT,
    log: io.log || ((line) => process.stdout.write(`${line}\n`)),
    error: io.error || ((line) => process.stderr.write(`${line}\n`)),
  };
  const [command, ...rest] = argv;

  if (command === undefined) return usageError(ctx, 'missing command');
  if (['-h', '--help', 'help'].includes(command) || rest.includes('--help') || rest.includes('-h')) {
    ctx.log(USAGE);
    return 0;
  }
  if (['-v', '--version', 'version'].includes(command)) {
    ctx.log(pkg.version);
    return 0;
  }
  if (command === 'sync') return cmdSync(rest, ctx);
  if (command === 'list') {
    if (rest.length) return usageError(ctx, `unexpected argument: ${rest[0]}`);
    return cmdList(ctx);
  }
  return usageError(ctx, `unknown command: ${command}`);
}

module.exports = { main, USAGE, DEFAULT_ROOT };

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
